import assert from "node:assert/strict";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { ok, refused, setup } from "./helpers.mjs";

const flow = (t, more) => setup(t, { flow: true, ...more });
const at = (p, b) => p.git(p.root, "rev-parse", b);
const names = (p) => p.git(p.root, "for-each-ref", "--format=%(refname:short)", "refs/heads").split("\n");

test("only the names and starting points of the flow are accepted", (t) => {
  const p = flow(t);
  for (const b of ["search", "bugfix/x", "release/1.0.0", "env/production", "feature/"]) refused(p.w(p.root, "take", b), /use feature\/<name> or fix\/<name>|can't be the name/);
  refused(p.w(p.root, "take", "feature/a"), /No release is open[\s\S]*Ask the person[\s\S]*0\.0\.1, 0\.1\.0, 1\.0\.0/);
  p.git(p.root, "branch", "old");
  refused(p.w(p.root, "take", "old"), /git branch -m old feature\/old/);
  ok(p.w(p.root, "release", "new", "1.0.0"));
  ok(p.w(p.root, "release", "new", "2.0.0"));
  refused(p.w(p.root, "take", "feature/a"), /Several releases are open/);
  refused(p.w(p.root, "take", "feature/a", "--from=main"), /can't start from main/);
  p.commit(p.root, "two.txt", "2"); // the main checkout is on 2.0.0
  const one = ok(p.w(p.root, "take", "feature/a", "--from=release/1.0.0"));
  assert.equal(existsSync(join(one, "two.txt")), false);
  assert.ok(existsSync(join(ok(p.w(p.root, "take", "fix/a", "--from=release/2.0.0")), "two.txt")));
});

test("nothing is merged without a target, or into one that isn't allowed", (t) => {
  const p = flow(t);
  ok(p.w(p.root, "release", "new", "1.0.0"));
  const before = [at(p, "main"), at(p, "release/1.0.0")];
  const dir = ok(p.w(p.root, "take", "feature/a"));
  p.commit(dir, "a.txt", "a");
  refused(p.w(dir, "land"), /before the person has tried it[\s\S]*--to=<release\/1\.0\.0>/);
  refused(p.w(dir, "land", "--to=main"), /main only receives releases and fixes/);
  for (const b of ["env/production", "release/9.0.0", "fix/x"]) refused(p.w(dir, "land", `--to=${b}`), /can't be merged into/);
  p.git(dir, "branch", "-m", "wrong");
  refused(p.w(dir, "land", "--to=release/1.0.0"), /not a name for a branch/);
  p.git(dir, "branch", "-m", "feature/a");
  assert.deepEqual([at(p, "main"), at(p, "release/1.0.0")], before);
  assert.match(ok(p.w(dir, "land", "--to=release/1.0.0")), /release\/1\.0\.0 is at/);
  assert.ok(existsSync(join(p.root, "a.txt")), "the main checkout shows the release");
  assert.equal(at(p, "main"), before[0]);
  ok(p.w(dir, "give"));
  assert.deepEqual(names(p), ["main", "release/1.0.0"]);
});

test("another branch can't come in through a merge", (t) => {
  const p = flow(t);
  ok(p.w(p.root, "release", "new", "1.0.0"));
  const dir = ok(p.w(p.root, "take", "feature/b"));
  p.commit(dir, "b.txt", "b");
  p.git(dir, "switch", "-q", "-c", "feature/side", "main");
  p.commit(dir, "side.txt", "s");
  p.git(dir, "switch", "-q", "feature/b");
  p.git(dir, "merge", "-q", "--no-edit", "feature/side");
  refused(p.w(dir, "land", "--to=release/1.0.0"), /holds merge commits/);
});

test("a refusal that comes from an edit of the settings names it", (t) => {
  const p = setup(t);
  const dir = ok(p.w(p.root, "take", "a"));
  p.commit(dir, "a.txt", "a");
  const file = join(p.root, "forklift.json");
  const own = JSON.parse(readFileSync(file, "utf8"));
  const edit = /"flow" is true in .*forklift\.json, and false in its last commit: that edit is not committed/;
  writeFileSync(file, JSON.stringify({ ...own, flow: true }));
  refused(p.w(dir, "land"), edit);
  refused(p.w(p.root, "take", "b"), edit);
  p.git(p.root, "commit", "-qam", "flow");
  const r = p.w(dir, "land");
  refused(r, /not a name for a branch here/);
  assert.doesNotMatch(r.stderr, /not committed/, "committed, it is the rule");
  writeFileSync(file, JSON.stringify({ ...own, flow: true, places: 1 }));
  assert.doesNotMatch(p.w(dir, "land").stderr, /not committed/, "another setting is not the reason");
});
