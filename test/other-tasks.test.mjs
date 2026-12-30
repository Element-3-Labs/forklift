import assert from "node:assert/strict";
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { ok, setup } from "./helpers.mjs";

test("take names the other open tasks and what they change", (t) => {
  const p = setup(t, { worktrees: 3 });
  const first = p.w(p.root, "take", "search");
  const a = ok(first);
  assert.doesNotMatch(first.stderr, /Other tasks/, "there is none");
  p.commit(a, "find.txt", "x");
  p.git(a, "commit", "-q", "--amend", "-m", "feat: find a product");
  writeFileSync(join(a, "index.txt"), "x");

  const second = p.w(p.root, "take", "lookup");
  assert.equal(ok(second), p.lane("lane-2"), "its folder is still all that programs read");
  assert.match(second.stderr, /Other tasks are open[\s\S]*ask the person/);
  assert.match(second.stderr, / {2}search \(lane-1, for 0 min\): feat: find a product\n {4}changes index\.txt, find\.txt/);
  assert.doesNotMatch(second.stderr, / {2}lookup \(/, "not itself");
});

test("one set aside is named too, a merged one isn't, and long lists are cut", (t) => {
  const p = setup(t);
  const dir = ok(p.w(p.root, "take", "aside"));
  for (let i = 0; i < 8; i++) writeFileSync(join(dir, `f${i}.txt`), "x");
  p.commit(dir, "last.txt", "x");
  ok(p.w(dir, "give", "--keep"));
  ok(p.w(p.root, "take", "merged"));
  p.commit(dir, "m.txt", "m");
  ok(p.w(dir, "land"));
  ok(p.w(dir, "give"));
  const r = p.w(p.root, "take", "new");
  assert.match(r.stderr, /aside \(in no worktree\): last\.txt\n {4}changes (f\d\.txt, ){5}f5\.txt and 3 more/);
  assert.doesNotMatch(r.stderr, /merged/);
});
