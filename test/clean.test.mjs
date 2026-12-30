import assert from "node:assert/strict";
import { existsSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { ok, setup } from "./helpers.mjs";

test("clean only empties what git ignores, in worktrees that nobody has", (t) => {
  const p = setup(t, { warm: ["build", "src.txt"] });
  const [a, b] = [ok(p.w(p.root, "take", "a")), ok(p.w(p.root, "take", "b"))];
  for (const d of [a, b]) mkdirSync(join(d, "build"));
  ok(p.w(a, "give"));
  ok(p.w(p.root, "clean"));
  assert.ok(existsSync(join(a, "build")), "enough room");
  ok(p.w(p.root, "clean", "--now"));
  assert.deepEqual([a, b].map((d) => existsSync(join(d, "build"))), [false, true]);
  assert.ok(existsSync(join(a, "src.txt")));
});

test("clean --all removes the worktrees that nobody uses, and only those", (t) => {
  const p = setup(t);
  const a = p.w(p.root, "take", "a").stdout.trim();
  const b = p.w(p.root, "take", "b").stdout.trim();
  ok(p.w(p.root, "full"));
  ok(p.w(b, "give"));
  const r = p.w(p.root, "clean", "--all");
  assert.match(r.stdout, /Removed: lane-2, full\.[\s\S]*Kept lane-1: a is in progress there/);
  assert.deepEqual([existsSync(a), existsSync(b)], [true, false]);
  assert.match(p.w(p.root, "status").stdout, /full +passed on/);
  writeFileSync(join(a, "work.txt"), "x");
  p.commit(a, "work.txt", "x");
  ok(p.w(a, "give", "--keep"));
  writeFileSync(join(a, "left.txt"), "x");
  assert.match(p.w(p.root, "clean", "--all").stdout, /Kept lane-1: it has uncommitted work/);
  rmSync(join(a, "left.txt"));
  assert.match(p.w(p.root, "clean", "--all").stdout, /Removed: lane-1/);
  assert.equal(p.git(p.root, "rev-list", "--count", "main..a"), "1", "the branch keeps its work");
  ok(p.w(p.root, "take", "a"));
});
