import assert from "node:assert/strict";
import { spawn, spawnSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, statSync, utimesSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { BIN, ok, refused, setup } from "./helpers.mjs";

test("two agents get different worktrees, a third is told who has them", async (t) => {
  const p = setup(t);
  const [a, b] = await Promise.all([p.start(p.root, "take", "a"), p.start(p.root, "take", "b")]);
  assert.deepEqual([a.status, b.status], [0, 0], a.out + b.out);
  assert.notEqual(a.out, b.out);
  refused(p.w(p.root, "take", "c"), /No free worktree[\s\S]*lane-1 {2}[ab], for/);
  refused(p.w(p.root, "take", "main"), /can't be the name/);
});

test("a worktree is only given back when nothing is lost", (t) => {
  const p = setup(t);
  const dir = ok(p.w(p.root, "take", "a"));
  writeFileSync(join(dir, "new.txt"), "x");
  refused(p.w(dir, "give"), /uncommitted work[\s\S]*new\.txt/);
  p.commit(dir, "new.txt", "x");
  refused(p.w(dir, "give"), /not in main/);
  assert.match(ok(p.w(dir, "give", "--keep")), /a keeps its commits/);
  assert.equal(p.git(p.root, "show", "a:new.txt"), "x");
  assert.equal(ok(p.w(p.root, "take", "a")), dir, "the same folder, with the branch");
  assert.equal(readFileSync(join(dir, "new.txt"), "utf8"), "x");
});

test("a worktree with a program running in it, or with someone's work, is left alone", async (t) => {
  const p = setup(t);
  const dir = ok(p.w(p.root, "take", "a"));
  const child = spawn("sleep", ["30"], { cwd: dir, detached: true }); // as a server started by an earlier command
  t.after(() => child.kill());
  await new Promise((r) => child.on("spawn", r));
  refused(p.w(dir, "give"), /Still running in lane-1: sleep/);
  child.kill();
  await new Promise((r) => child.on("exit", r));
  // The command that it is a part of doesn't count.
  const piped = spawnSync("sh", ["-c", `"${process.execPath}" "${BIN}" give | cat`], { cwd: dir, env: p.env, encoding: "utf8" });
  assert.match(piped.stdout, /lane-1 is free/, piped.stderr);
  writeFileSync(join(dir, "mine.txt"), "x"); // without taking it
  assert.equal(ok(p.w(p.root, "take", "b")), p.lane("lane-2"));
  refused(p.w(p.root, "take", "c"), /lane-1: has uncommitted work/);
  assert.ok(existsSync(join(dir, "mine.txt")));
});

test("builds stay in the worktree, and what differs between two branches is dated now", (t) => {
  const p = setup(t);
  p.commit(p.root, "same.txt", "s");
  const dir = ok(p.w(p.root, "take", "a"));
  mkdirSync(join(dir, "build"));
  writeFileSync(join(dir, "build", "cache"), "warm");
  const old = new Date(1e12);
  p.commit(dir, "src.txt", "two");
  ok(p.w(dir, "land"));
  ok(p.w(dir, "give"));
  p.commit(p.root, "src.txt", "three");
  utimesSync(join(dir, "src.txt"), old, old);
  utimesSync(join(dir, "same.txt"), old, old);
  assert.equal(ok(p.w(p.root, "take", "b")), dir);
  assert.equal(readFileSync(join(dir, "build", "cache"), "utf8"), "warm");
  assert.equal(readFileSync(join(dir, "src.txt"), "utf8"), "three");
  assert.ok(Date.now() - statSync(join(dir, "src.txt")).mtimeMs < 60_000, "a build tool sees that it changed");
  assert.equal(statSync(join(dir, "same.txt")).mtimeMs, 1e12, "and that this one didn't");
});
