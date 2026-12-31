import assert from "node:assert/strict";
import { test } from "node:test";
import { ok, refused } from "./helpers.mjs";
import { later, open } from "./limits.mjs";

test("what was left runs by name before the release is published, on its exact commit", (t) => {
  const { p, land } = open(t);
  ok(land());
  ok(p.w(p.root, "release", "publish"));
  assert.match(p.runs(), /slow-a limit= failed=slow-a slow-b\nslow-b limit= failed=slow-a slow-b\n$/);
  assert.equal(later(p), undefined);
});

test("a full run that reports them as passed doesn't run them twice", (t) => {
  const { p, land } = open(t, { full: ["pick"] });
  ok(land());
  ok(p.w(p.root, "full"));
  assert.equal(p.runs(), "own limit=60 failed=\nown limit= failed=\nslow-a limit= failed=\nslow-b limit= failed=\n", "the merge isn't remembered as a pass of all three");
  assert.equal(later(p), undefined);
});

test("what was left and fails blocks the release until it is repaired", (t) => {
  const { p, dir, land } = open(t);
  p.commit(dir, "broken-slow-b", "x");
  ok(land());
  const main = p.git(p.root, "rev-parse", "main");
  refused(p.w(p.root, "release", "publish"), /was not published: the full checks fail \(pick\)/);
  assert.equal(p.git(p.root, "rev-parse", "main"), main);
  assert.match(later(p), /slow-a, slow-b/);
  p.git(dir, "rm", "-q", "broken-slow-b");
  p.git(dir, "commit", "-qm", "repair");
  ok(land("--fix"));
  assert.match(p.runs(), /slow-b limit=60 failed=slow-b\n$/, "it is among those that failed, so it runs in the merge");
  ok(p.w(p.root, "release", "publish"));
  assert.equal(later(p), undefined);
});

test("nothing is published when nothing shows that they passed, also after a full run that did pass", (t) => {
  const { p, land } = open(t, {}, { mute: "" });
  ok(land());
  refused(p.w(p.root, "release", "publish"), /nothing shows that they passed on [0-9a-f]{8}: slow-a \(pick\), slow-b \(pick\)/);
  refused(p.w(p.root, "full"), /nothing shows that they passed/);
  assert.match(later(p), /slow-a, slow-b/);
});

test("what waits in main by hand is not deployed before it passed", (t) => {
  const { p, land } = open(t);
  p.server();
  ok(land());
  p.git(p.root, "switch", "-q", "main");
  p.git(p.root, "merge", "-q", "release/1.0.0");
  p.git(p.root, "push", "-q", "origin", "main");
  refused(p.w(p.root, "deploy", "production"), /2 tests that a merge left for later did not run yet on what main holds: slow-a, slow-b/);
  p.git(p.root, "branch", "-q", "-D", "release/1.0.0");
  ok(p.w(p.root, "full"));
  assert.match(ok(p.w(p.root, "deploy", "production")), /env\/production is at/);
});
