import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { existsSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { withPresets } from "../src/presets.mjs";
import { BIN, ok, refused, setup, until } from "./helpers.mjs";

test("land: checked on top of main, main's checkout keeps its own changes", (t) => {
  const p = setup(t);
  const dir = ok(p.w(p.root, "take", "a"));
  p.commit(dir, "a.txt", "a");
  p.commit(p.root, "b.txt", "b"); // main moved since
  writeFileSync(join(p.root, "src.txt"), "being edited");
  ok(p.w(dir, "land"));
  assert.match(p.runs(), /run\na\.txt b\.txt/, "checked with both");
  assert.equal(readFileSync(join(p.root, "a.txt"), "utf8"), "a");
  assert.equal(readFileSync(join(p.root, "src.txt"), "utf8"), "being edited");
  assert.equal(p.git(dir, "rev-parse", "HEAD"), p.git(p.root, "rev-parse", "main"));
  ok(p.w(dir, "give"));
  assert.equal(p.git(p.root, "branch", "--list", "a"), "");
});

test("a failed check, a conflict and uncommitted work leave main as it was", (t) => {
  const p = setup(t);
  const dir = ok(p.w(p.root, "take", "a"));
  const before = p.git(p.root, "rev-parse", "main");
  writeFileSync(join(dir, "x"), "");
  refused(p.w(dir, "land"), /Commit your work first/);
  p.commit(dir, "bad", "");
  refused(p.w(dir, "land"), /"check" fails once it is on top of main/);
  assert.equal(p.git(p.root, "rev-parse", "main"), before);
  p.git(dir, "rm", "-q", "bad");
  p.commit(dir, "src.txt", "mine");
  p.commit(p.root, "src.txt", "theirs");
  const moved = p.git(p.root, "rev-parse", "main");
  refused(p.w(dir, "land"), /Conflicts with main[\s\S]*src\.txt/);
  assert.equal(p.git(p.root, "rev-parse", "main"), moved);
  assert.equal(readFileSync(join(dir, "src.txt"), "utf8"), "mine");
});

test("landing on a main that moved touches no other branch, and drops what main already has", (t) => {
  const p = setup(t);
  const dir = ok(p.w(p.root, "take", "a"));
  p.git(dir, "config", "rebase.updateRefs", "true");
  p.commit(dir, "a.txt", "a");
  p.git(dir, "branch", "bookmark");
  const at = p.git(dir, "rev-parse", "bookmark");
  p.commit(dir, "same.txt", "same");
  p.commit(p.root, "same.txt", "same");
  ok(p.w(dir, "land"));
  assert.equal(p.git(p.root, "rev-parse", "bookmark"), at);
  assert.equal(p.git(p.root, "log", "--format=%s", "-3", "main"), "a.txt\nsame.txt\nsrc.txt");
});

const HELD = { worktrees: 3, tasks: { check: { run: 'echo run >> "$LOG"; ls | tr "\\n" " " >> "$LOG"; while test -e "$(dirname "$LOG")/hold"; do sleep 0.05; done; test ! -e bad' } } };

/** Three branches, landed while the turn is taken: they are all waiting when it is given. */
async function landing(p, files) {
  const dirs = files.map(([branch, file]) => {
    const dir = ok(p.w(p.root, "take", branch));
    p.commit(dir, file, branch);
    return dir;
  });
  writeFileSync(join(p.base, "hold"), "");
  const first = p.start(dirs[0], "land");
  await until(() => p.runs().includes("run"));
  const others = dirs.slice(1).map((d) => p.start(d, "land"));
  await until(() => new RegExp(`, ${others.length} waiting`).test(p.w(p.root, "status").stdout.match(/^landing.*/m)[0]));
  rmSync(join(p.base, "hold"));
  return { dirs, all: await Promise.all([first, ...others]) };
}

test("branches that wait land together, checked once", async (t) => {
  const p = setup(t, HELD);
  const { dirs, all } = await landing(p, [["a", "a.txt"], ["b", "b.txt"], ["c", "c.txt"]]);
  assert.deepEqual(all.map((r) => r.status), [0, 0, 0], all.map((r) => r.out).join());
  assert.equal(p.runs().match(/run/g).length, 2, "one for the first, one for the two that waited");
  assert.match(p.runs(), /a\.txt b\.txt c\.txt/);
  assert.equal(p.git(p.root, "rev-list", "--count", "main"), "4");
  for (const d of dirs) ok(p.w(d, "give"));
  assert.match(p.w(p.root, "stats").stdout, /Landed: 3 \(2 together with others\), refused: 0/);
});

test("when one of those that land together fails, only that one is refused", async (t) => {
  const p = setup(t, HELD);
  const { all } = await landing(p, [["a", "a.txt"], ["b", "bad"], ["c", "c.txt"]]);
  assert.deepEqual(all.map((r) => r.status), [0, 1, 0], all.map((r) => r.out).join());
  assert.match(all[1].out, /b was not landed/);
  assert.deepEqual([existsSync(join(p.root, "c.txt")), existsSync(join(p.root, "bad"))], [true, false]);
});

test("a landing killed halfway changes nothing and blocks nobody; main moved by hand is checked again", async (t) => {
  const p = setup(t);
  const dir = ok(p.w(p.root, "take", "a"));
  p.commit(dir, "a.txt", "a");
  const before = p.git(p.root, "rev-parse", "main");
  const started = async (n) => {
    while ((p.runs().match(/run/g) ?? []).length < n) await new Promise((r) => setTimeout(r, 20));
  };
  const c = spawn(process.execPath, [BIN, "land"], { cwd: dir, env: { ...p.env, SLOW: "2" } });
  await started(1);
  c.kill("SIGKILL");
  await new Promise((r) => c.on("exit", r));
  assert.equal(p.git(p.root, "rev-parse", "main"), before);
  p.env.SLOW = "0.6";
  const second = p.start(dir, "land");
  await started(2);
  p.commit(p.root, "by-hand.txt", "x");
  const r = await second;
  assert.equal(r.status, 0, r.out);
  assert.match(r.out, /main moved meanwhile/);
  assert.match(p.runs(), /a\.txt by-hand\.txt/);
});

test("while the full checks fail, only a repair lands", (t) => {
  const p = setup(t);
  p.commit(p.root, "bad", "");
  refused({ ...p.w(p.root, "full"), stderr: "FAILED" }, /FAILED/);
  const dir = ok(p.w(p.root, "take", "a"));
  p.git(dir, "rm", "-q", "bad");
  p.git(dir, "commit", "-qm", "repair");
  refused(p.w(dir, "land"), /full checks fail on main/);
  ok(p.w(dir, "land", "--fix"));
  ok(p.w(p.root, "full"));
  p.commit(dir, "c.txt", "c");
  ok(p.w(dir, "land"));
});

test("only landing and the full run get the variables of checkEnv, and the project's own win", (t) => {
  const seen = 'echo "$FORKLIFT_LANE=$CARGO_INCREMENTAL,$MINE" >> "$LOG"';
  const p = setup(t, { presets: ["cargo"], checkEnv: { MINE: "1" }, tasks: { check: { run: seen } }, check: ["check"] });
  delete p.env.CARGO_INCREMENTAL;
  const dir = ok(p.w(p.root, "take", "a"));
  p.commit(dir, "a.txt", "a");
  ok(p.w(dir, "check"));
  ok(p.w(dir, "land"));
  ok(p.w(p.root, "full"));
  assert.deepEqual(p.runs().trim().split("\n"), ["lane-1=,", "landing=0,1", "full=0,1"]);
  // A project that names its build but not the preset, and wants the cache back.
  const named = (more) => withPresets({ presets: [], install: [], warm: [], cores: [], builds: [{ kind: "cargo", at: "server" }], ...more }).checkEnv;
  assert.deepEqual(named({}), { CARGO_INCREMENTAL: "0" });
  assert.deepEqual(named({ checkEnv: { CARGO_INCREMENTAL: "1" } }), { CARGO_INCREMENTAL: "1" });
});
