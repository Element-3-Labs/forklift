import assert from "node:assert/strict";
import { test } from "node:test";
import { ahead, parse } from "../src/report.mjs";
import { counter, drawn, estimate, listed, overallLine } from "../src/progress.mjs";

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
  assert.deepEqual(at({ total: 12, done: 3, firstAt: 60_000 }, 80), { percent: 25, said: "3 of 12 tests, time left not known", left: null }, "the first ones started together");
  assert.equal(at({ total: 10, done: 39, before: 40 }, 60).percent, 90, "how many there are is a guess");
  assert.equal(at({ total: 10, done: 10 }, 60).percent, 99, "never 100 while it runs");
  assert.equal(at({ total: 10, done: 10, before: 40 }, 60).percent, 25, "more programs follow, as last time");
  assert.deepEqual(at({ expected: 600 }, 150), { percent: 25, said: null, left: "about 8 min" });
  assert.deepEqual(at({ expected: 60 }, 90), { percent: null, said: "1 min 30 s so far, longer than last time (1 min), time left not known", left: null });
  assert.equal(at({ expected: 100 }, 99).percent, 90, "never more on a time alone");
  assert.deepEqual(at({ varies: true }, 40), { percent: null, said: "for 40 s, time left not known", left: null }, "its last run had other tests");
  assert.deepEqual(at({}, 40), { percent: null, said: "for 40 s, time left not known: first run", left: null }, "nothing is invented");
  assert.deepEqual(at({ waiting: true, expected: 60 }, 40), { percent: 0, said: "waiting for its turn for 40 s", left: null });
  assert.match(drawn({ name: "site", startedAt: 0, expected: 120, then: 240 }, { now: 60_000 }), /\nabout 1 min left, then about 4 min for what follows$/);
  const browser = { name: "browser", of: "2 of 3", startedAt: 0, total: 200, done: 50, firstAt: 0 };
  assert.equal(drawn(browser, { now: 60_000 }), "🦺 █████░░░░░░░░░░░░░░░  25%  browser 2/3  \n50 of 200 tests · about 3 min left");
  assert.equal(listed({ name: "slow", startedAt: 0, total: 4, done: 4 }, "lane-1"), "████████████████████  99%  slow (lane-1) · 4 of 4 tests");
  assert.equal(drawn({ ...browser, waiting: true }, { now: 60_000, branch: "fix/a" }), "🦺 browser 2/3 (fix/a): waiting for its turn for 1 min");
  assert.equal(overallLine({ steps: ["Read", "Server", "App", "Land"], at: 1, part: 40 }, "a"), "🦺 ███████░░░░░░░░░░░░░  35%  OVERALL (a)  \nstep 2 of 4: Server");
});

test("the time left comes from the tests that run now: how long each takes, and how many at once", () => {
  const usual = new Map([["a", 120], ["b", 60], ["c", 60], ["d", 60]]);
  const plan = (...more) => ahead(parse(["run\ta", "run\tb", "run\tc", "run\td", "at-once\t2", ...more].join("\n")), usual);
  assert.deepEqual(plan(), { total: 4, done: 0, part: 0, all: 180, rest: 180 });
  const at = (tests, s) => estimate({ startedAt: 0, expected: 12, tests: { ...tests, since: 30_000 } }, s * 1000);
  assert.deepEqual(at(plan(), 90), { percent: 0, said: "0 of 4 tests", left: "about 2 min" }, "from when they were named, not from the 12 s of the last run");
  assert.deepEqual(at(plan("passed\ta\t100", "failed\tb"), 130), { percent: 60, said: "2 of 4 tests", left: "about 1 min" }, "by how long they take, not how many");
  assert.deepEqual(at(plan("passed\ta", "passed\tb", "passed\tc"), 300), { percent: 80, said: "3 of 4 tests, time left not known", left: null }, "it has passed its estimate");
  assert.deepEqual(at(ahead(parse("run\ta\nrun\tnew\npassed\ta"), usual), 40), { percent: 50, said: "1 of 2 tests, time left not known", left: null }, "one was never measured");
  assert.equal(ahead(parse("later\ta"), usual), null);
  assert.match(drawn({ name: "lint", startedAt: 0, expected: 120, unknown: ["related"] }, { now: 60_000 }), /about 1 min left, then related, time not known$/);
});
