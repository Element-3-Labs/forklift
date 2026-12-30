import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { readFileSync, rmSync, utimesSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { withPresets } from "../src/presets.mjs";
import { BIN, ok, refused, setup } from "./helpers.mjs";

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

test("changes in the way in main's checkout are named before the checks, not after them", (t) => {
  const p = setup(t);
  const dir = ok(p.w(p.root, "take", "a"));
  p.commit(dir, "src.txt", "mine");
  p.commit(dir, "new.txt", "mine");
  const before = p.git(p.root, "rev-parse", "main");
  writeFileSync(join(p.root, "src.txt"), "being edited");
  refused(p.w(dir, "land"), /Not checked yet: [\s\S]*src\.txt/);
  p.git(p.root, "checkout", "-q", "src.txt");
  writeFileSync(join(p.root, "new.txt"), "never added");
  refused(p.w(dir, "land"), /Not checked yet: [\s\S]*new\.txt/);
  assert.equal(p.runs(), "", "no check ran");
  assert.equal(readFileSync(join(p.root, "new.txt"), "utf8"), "never added");
  assert.equal(p.git(p.root, "rev-parse", "main"), before);
  rmSync(join(p.root, "new.txt"));
  utimesSync(join(p.root, "src.txt"), new Date(), new Date()); // touched, not changed
  ok(p.w(dir, "land"));
});
