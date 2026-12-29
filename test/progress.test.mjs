import assert from "node:assert/strict";
import { test } from "node:test";
import { counter, estimate, line, overallLine } from "../src/progress.mjs";

const count = (text, own) => {
  const c = counter(own);
  // In pieces that cut lines anywhere, as a pipe gives them.
  for (let i = 0; i < text.length; i += 7) c.read(text.slice(i, i + 7));
  return c.seen;
};

test("tests are counted in what the usual programs print", () => {
  const e = "\x1b[";
  assert.deepEqual(count(`Running 45 tests using 2 workers\n\n  ${e}32m✓${e}39m   1 [desktop] › tests/a.spec.ts:4:1 › adds (1s)\n  ✘   2 [desktop] › tests/a.spec.ts:9:1 › fails\n  -   3 [mobile] › tests/b.spec.ts:1:1 › skipped\n`), { total: 45, done: 3, percent: null });
  assert.deepEqual(count("running 2 tests\ntest a::b ... ok\ntest c ... FAILED\n\ntest result: FAILED.\nrunning 1 test\ntest d ... ignored\n"), { total: 3, done: 3, percent: null });
  assert.equal(count(" ✓ src/a.test.ts (12 tests) 5ms\npackages/x test:  ✓ b.test.ts (3 tests | 1 skipped) 1ms\n      Tests  15 passed (15)\n").done, 15);
  assert.equal(count("tests/test_a.py ....   [ 33%]\ntests/test_b.py ..  [ 66%]\n").percent, 66);
  assert.deepEqual(count("go: 4 to do\ndone x\ndone y\n", { total: "^go: (\\d+)", done: "^done " }), { total: 4, done: 2, percent: null });
  assert.deepEqual(count("✓ built in 3s\nnothing here: 50%\n"), { total: 0, done: 0, percent: null });
});

test("how far something is comes from its tests, or else from the time it took before", () => {
  const at = (r, s) => estimate({ startedAt: 0, ...r }, s * 1000);
  assert.deepEqual(at({ total: 200, done: 50, firstAt: 20_000 }, 80), { percent: 25, said: "50 of 200 tests", left: "about 3 min" });
  assert.equal(at({ total: 200, done: 2, firstAt: 0 }, 60).left, null, "too early for a pace");
  assert.equal(at({ total: 10, done: 10 }, 60).percent, 99, "never 100 while it runs");
  assert.equal(at({ total: 10, done: 10, before: 40 }, 60).percent, 25, "more programs follow, as last time");
  assert.deepEqual(at({ expected: 600 }, 150), { percent: 25, said: null, left: "about 8 min" });
  assert.deepEqual(at({ expected: 60 }, 90), { percent: 99, said: "longer than last time", left: null });
  assert.deepEqual(at({}, 40), { percent: null, said: "for 40 s", left: null }, "nothing is invented");
  assert.deepEqual(at({ waiting: true, expected: 60 }, 40), { percent: 0, said: "waiting for its turn", left: null });
  assert.equal(line({ name: "browser", of: "2 of 3", startedAt: 0, total: 200, done: 50, firstAt: 0 }, 60_000), "**PROGRESS 25%** - browser (2 of 3): 50 of 200 tests - __about 3 min left__");
  assert.equal(overallLine({ steps: ["Read", "Server", "App", "Land"], at: 1, part: 40 }), "**OVERALL 35%** - step 2 of 4: Server");
});
