import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { closest, plan } from "../scripts/related.mjs";
import { parse } from "../src/report.mjs";
import { ok, setup } from "./helpers.mjs";

test("a changed test, one with the name of a changed file and one that failed always run; then the shortest that fit", () => {
  const times = new Map([["queue", 200], ["radio", 40], ["search", 10], ["player", 90], ["player-keys", 20], ["old", 70]]);
  const changed = ["test/queue.test.mjs", "src/player.mjs"];
  const tests = ["radio", "search", "queue", "player", "player-keys", "old", "new"];
  const first = new Set(tests.filter((x) => x === "old" || closest(x, changed)));
  assert.deepEqual([...first], ["queue", "player", "player-keys", "old"]);
  const at = (limit, atOnce) => plan(tests, { first, times, limit, atOnce });
  assert.deepEqual(at(0, 3), { now: ["queue", "player", "old", "player-keys"], later: ["search", "radio", "new"] }, "longer than the limit, and they run");
  assert.deepEqual(at(200, 3).later, ["new"], "two others fit beside the longest; one never measured counts as the slowest");
  assert.deepEqual(at(Infinity, 1).later, [], "no limit, everything");
  assert.deepEqual(plan(tests, { first, times: new Map(), limit: 60, atOnce: 3 }).later, ["radio", "search", "new"], "nothing is known yet");
});

test("the report is read whatever its order, and forklift gives back how long tests usually take", (t) => {
  const r = parse("run\ta\tx.ts\tz.ts\nlater\tb\tx.ts\nlater\tc\npassed\ta\t2.5\npassed\tc\nfailed\td\nwhat\te\n\nrun\n");
  assert.deepEqual([...r.run], [["a", ["x.ts", "z.ts"]]]);
  assert.deepEqual([...r.later.keys()], ["b"], "c ran after all");
  assert.deepEqual([...r.passed], [["a", 2.5], ["c", null]]);
  const p = setup(t, { tasks: { pick: { run: 'cat "$FORKLIFT_TIMES" > times.txt; printf \'passed\\tmy test\\t4\\n\' >> "$FORKLIFT_REPORT"' } }, check: ["pick"] });
  ok(p.w(p.root, "check"));
  assert.equal(readFileSync(join(p.root, "times.txt"), "utf8"), "");
  ok(p.w(p.root, "check"));
  assert.equal(readFileSync(join(p.root, "times.txt"), "utf8"), "my test\t4\n");
  assert.ok(!existsSync(join(p.root, ".git/forklift/left")));
});
