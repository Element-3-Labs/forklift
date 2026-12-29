import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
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

test("two branches land one after the other, each checked with what came before", async (t) => {
  const p = setup(t);
  const [a, b] = ["a", "b"].map((n) => {
    const dir = ok(p.w(p.root, "take", n));
    p.commit(dir, `${n}.txt`, n);
    return dir;
  });
  p.env.SLOW = "0.4";
  const r = await Promise.all([p.start(a, "land"), p.start(b, "land")]);
  assert.deepEqual(r.map((x) => x.status), [0, 0], r.map((x) => x.out).join());
  assert.equal(p.runs().match(/run/g).length, 2, "no check was run twice");
  assert.match(p.runs(), /a\.txt b\.txt/);
  assert.ok(existsSync(join(p.root, "a.txt")) && existsSync(join(p.root, "b.txt")));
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
