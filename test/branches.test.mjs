import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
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

test("a fix started from a release goes to main alone, and main comes back into the release", (t) => {
  const p = flow(t);
  ok(p.w(p.root, "release", "new", "1.0.0"));
  p.commit(p.root, "new.txt", "only in the release");
  const dir = ok(p.w(p.root, "take", "fix/a", "--from=release/1.0.0"));
  p.commit(dir, "fixed.txt", "x");
  p.commit(dir, "fixed-too.txt", "x");
  assert.match(p.w(dir, "done").stderr, /main and then release\/1\.0\.0 when the fault is in main too[\s\S]*or only release\/1\.0\.0/);
  assert.match(ok(p.w(dir, "land", "--to=main")), /Landed 2 commits[\s\S]*release\/1\.0\.0 does not have it yet.*forklift release sync 1\.0\.0/);
  assert.equal(p.git(p.root, "ls-tree", "--name-only", "main"), ".gitignore\nfixed-too.txt\nfixed.txt\nforklift.json\nsrc.txt");
  ok(p.w(dir, "give"));
  assert.match(p.w(p.root, "status").stdout, /release\/1\.0\.0: 1 commits more than main, 2 behind it/);
  const next = ok(p.w(p.root, "take", "feature/b"));
  p.commit(next, "b.txt", "b");
  assert.match(ok(p.w(next, "land", "--to=release/1.0.0")), /Landed 1 commits/);
  assert.match(p.runs(), /b\.txt fixed-too\.txt fixed\.txt forklift\.json new\.txt/, "checked with main");
  for (const f of ["fixed.txt", "new.txt", "b.txt"]) assert.ok(existsSync(join(p.root, f)), f);
  assert.match(ok(p.w(p.root, "release", "sync")), /already/);
});

test("when main and a release conflict nothing changes, and a fix solves it", (t) => {
  const p = flow(t);
  ok(p.w(p.root, "release", "new", "1.0.0"));
  p.commit(p.root, "src.txt", "release");
  const fix = ok(p.w(p.root, "take", "fix/a"));
  p.commit(fix, "src.txt", "main");
  ok(p.w(fix, "land", "--to=main"));
  ok(p.w(fix, "give"));
  const before = at(p, "release/1.0.0");
  refused(p.w(p.root, "release", "sync"), /src\.txt[\s\S]*forklift take fix\/main-into-1\.0\.0 --from=release\/1\.0\.0/);
  assert.equal(at(p, "release/1.0.0"), before);
  const dir = ok(p.w(p.root, "take", "fix/main-into-1.0.0", "--from=release/1.0.0"));
  assert.equal(p.run(dir, "git", "merge", "main").status, 1);
  p.commit(dir, "src.txt", "both");
  ok(p.w(dir, "land", "--to=release/1.0.0"));
  assert.equal(readFileSync(join(p.root, "src.txt"), "utf8"), "both");
  assert.match(ok(p.w(p.root, "release", "sync")), /already/);
  // Another branch can't come in through a merge.
  ok(p.w(dir, "give"));
  const odd = ok(p.w(p.root, "take", "feature/b"));
  p.commit(odd, "b.txt", "b");
  p.git(p.root, "branch", "side", "main~1");
  p.git(odd, "branch", "feature/side", "side");
  p.git(odd, "switch", "-q", "feature/side");
  p.commit(odd, "side.txt", "s");
  p.git(odd, "switch", "-q", "feature/b");
  p.git(odd, "merge", "-q", "--no-edit", "feature/side");
  refused(p.w(odd, "land", "--to=release/1.0.0"), /holds merge commits/);
});
