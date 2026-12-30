import assert from "node:assert/strict";
import { test } from "node:test";
import { median, unstable } from "../src/events.mjs";
import { counter } from "../src/progress.mjs";
import { ok, setup } from "./helpers.mjs";

test("unstable, failed and slow tests are known by name", (t) => {
  const c = counter();
  c.read("  ✘   1 [desktop] › a.spec.ts:4:1 › adds (2.0s)\n  ✓   2 [desktop] › a.spec.ts:4:1 › adds (retry #1) (1.0s)\n  ✓   3 [desktop] › b.spec.ts:1:1 › slow one (1.5m)\n  x   4 [desktop] › c.spec.ts:1:1 › breaks (3ms)\n");
  const n = c.named();
  assert.deepEqual(n.failed, ["[desktop] › a.spec.ts:4:1 › adds", "[desktop] › c.spec.ts:1:1 › breaks"]);
  assert.deepEqual(n.retried, ["[desktop] › a.spec.ts:4:1 › adds"]);
  assert.deepEqual(n.slow[0], ["[desktop] › b.spec.ts:1:1 › slow one", 90]);
  const run = (tree, ok, failed) => ({ kind: "task", name: "t", tree, ok, failed });
  assert.deepEqual([...unstable([run("x", false, ["one"]), run("x", true), run("y", false, ["two"]), run("z", true)])], [["one", 1]]);

  const p = setup(t, { tasks: { odd: { run: 'echo "running 1 test"; if test -e ../seen; then echo "test luck ... ok"; else touch ../seen; echo "test luck ... FAILED"; exit 1; fi' } }, check: ["odd"] });
  assert.equal(p.w(p.root, "check").status, 1);
  ok(p.w(p.root, "check"));
  assert.match(ok(p.w(p.root, "stats")), /odd +2 +0 +1[\s\S]*Unstable tests[\s\S]*1 times {2}luck/);
});

test("the usual time is in the middle, also of two", () => {
  assert.deepEqual([[], [3], [42, 0], [9, 1, 5]].map(median), [0, 3, 21, 5]);
});
