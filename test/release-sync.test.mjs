import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { ok, refused, setup } from "./helpers.mjs";

const flow = (t, more) => setup(t, { flow: true, ...more });
const at = (p, b) => p.git(p.root, "rev-parse", b);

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
});
