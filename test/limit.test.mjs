import assert from "node:assert/strict";
import { test } from "node:test";
import { ok, refused, setup } from "./helpers.mjs";
import { base, later, open, PICK } from "./limits.mjs";

test("a merge into a release leaves what doesn't fit, says it, and the status lists it", (t) => {
  const { p, land } = open(t);
  const said = ok(land());
  assert.match(said, /^3 tests picked, 1 run, 2 left for the release: slow-a, slow-b$/m);
  assert.equal(p.runs(), "own limit=60 failed=\n");
  assert.match(later(p), /2 tests of release\/1\.0\.0 .*: slow-a, slow-b$/);
});

test("without the setting nothing changes: no limit is given, and nothing is said", (t) => {
  const { p, land } = open(t, { landLimit: undefined });
  assert.doesNotMatch(ok(land()), /picked|left|landLimit/);
  assert.equal(p.runs(), "own limit= failed=\nslow-a limit= failed=\nslow-b limit= failed=\n");
  assert.equal(later(p), undefined);
});

test("a command that reports nothing runs and lands as before, with the limit too", (t) => {
  const { p, land } = open(t, { tasks: { pick: { run: 'echo quiet >> "$LOG"' }, all: { run: "true" } } });
  assert.doesNotMatch(ok(land()), /picked/);
  assert.equal(p.runs(), "quiet\n");
});

test("what other checks took, and what still follows, is taken off the limit", (t) => {
  const { p, land } = open(t, { landLimit: 10, tasks: { slow: { run: "sleep 2", heavy: true }, pick: { run: "sh ./pick.sh" }, all: { run: "true" } }, check: ["slow", "pick"] });
  ok(land());
  assert.match(p.runs(), /^own limit=[78] /);
});

test("into main nothing is left out, with releases or without", (t) => {
  for (const flow of [true, false]) {
    const p = setup(t, { ...base, flow });
    p.commit(p.root, "pick.sh", PICK);
    const dir = ok(p.w(p.root, "take", "fix/a"));
    p.commit(dir, "a.txt", "a");
    assert.match(ok(p.w(dir, "land", ...(flow ? ["--to=main"] : []))), /"landLimit" is only for merges into a release/);
    assert.equal(p.runs().split("\n").length, 4, "all three ran");
  }
});

test("a command that leaves tests without a limit fails", (t) => {
  const p = setup(t, { flow: false, tasks: { pick: { run: `printf 'later\\tslow\\n' >> "$FORKLIFT_REPORT"` } }, check: ["pick"] });
  refused(p.w(p.root, "check"), /pick left 1 test for later \(slow\), without a limit/);
});

test("the setting is a number of seconds", (t) => {
  for (const landLimit of [0, -1, "2 min", true]) {
    const p = setup(t, { landLimit });
    refused(p.w(p.root, "check"), /"landLimit" is how many seconds/);
  }
});
