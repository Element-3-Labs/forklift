import assert from "node:assert/strict";
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { ok, refused, setup } from "./helpers.mjs";

test("the steps of a task are kept until the next one", (t) => {
  const p = setup(t);
  const dir = p.w(p.root, "take", "a").stdout.trim();
  refused(p.w(dir, "step"), /forklift steps/);
  assert.equal(p.w(dir, "steps", "Read", "Write").stdout, `🦺 ${"░".repeat(20)}   0%  OVERALL (a)  \nstep 1 of 2: Read\n`);
  assert.equal(p.w(dir, "step", "50%").stdout, `🦺 █████${"░".repeat(15)}  25%  OVERALL (a)  \nstep 1 of 2: Read\n`);
  refused(p.w(dir, "step", "lots"), /not a percentage/);
  assert.equal(p.w(dir, "step").stdout, `🦺 ${"█".repeat(10)}${"░".repeat(10)}  50%  OVERALL (a)  \nstep 2 of 2: Write\n`);
  refused(p.w(dir, "step"), /last step.*forklift done/);
  assert.match(p.w(p.root, "status").stdout, /lane-1 +a, .*50%, step 2 of 2: Write/);
  ok(p.w(dir, "give"));
  assert.equal(p.w(p.root, "take", "b").stdout.trim(), dir);
  refused(p.w(dir, "step"), /No steps here yet/);
});

test("a task is only done when nothing would be lost", (t) => {
  const p = setup(t);
  const dir = p.w(p.root, "take", "a").stdout.trim();
  const said = () => p.w(dir, "done");
  ok(p.w(dir, "steps", "Write", "Land"));
  writeFileSync(join(dir, "new.txt"), "x");
  assert.match(said().stdout, /not committed:\n\?\? new\.txt/);
  assert.doesNotMatch(said().stdout, /TASK COMPLETED|WAITING/);
  p.commit(dir, "new.txt", "x");
  assert.match(said().stdout, /1 commits of a are not in main[\s\S]*🙋 \*\*WAITING FOR MERGE\*\*/);
  ok(p.w(dir, "land"));
  assert.match(said().stdout, /a still has its worktree: forklift give/);
  ok(p.w(dir, "give"));
  assert.match(said().stdout, /steps not done: Write, Land/);
  ok(p.w(dir, "step"));
  const end = said();
  ok(end);
  assert.equal(end.stdout, "**MERGED SUCCESSFULLY**\n**TASK COMPLETED**\n");

  const b = p.w(p.root, "take", "b").stdout.trim();
  p.commit(b, "b.txt", "x");
  ok(p.w(b, "give", "--keep"));
  assert.match(p.w(b, "done").stdout, /b was given back without being merged[\s\S]*WAITING/);
  // Others may work in the main checkout: their files are shown, not held against anyone.
  writeFileSync(join(p.root, "theirs.txt"), "x");
  const main = p.w(p.root, "done");
  ok(main);
  assert.match(main.stdout, /yours:\n\?\? theirs\.txt\n\n\*\*TASK COMPLETED\*\*/);
});
