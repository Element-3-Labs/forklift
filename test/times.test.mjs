import assert from "node:assert/strict";
import { test } from "node:test";
import { lasted, taskTimes } from "../src/events.mjs";
import { ok, setup } from "./helpers.mjs";

test("durations are written as a person says them", () => {
  assert.deepEqual([0.4, 59.6, 200, 600, 3900].map(lasted), ["0 s", "1 min", "3 min 20 s", "10 min", "1 h 05 min"]);
});

test("a task that ends says how long it took, and in what", (t) => {
  const p = setup(t);
  const dir = ok(p.w(p.root, "take", "a"));
  const other = ok(p.w(p.root, "take", "b"));
  ok(p.w(other, "check"));
  ok(p.w(dir, "steps", "Write", "Land"));
  assert.match(p.w(dir, "step").stderr, /"Write" took \d+ s\./);
  p.commit(dir, "bad", "");
  assert.equal(p.w(dir, "land").status, 1);
  p.git(dir, "rm", "-q", "bad");
  p.commit(dir, "good.txt", "x");
  ok(p.w(dir, "run", "make"));
  ok(p.w(dir, "run", "make"));
  ok(p.w(dir, "land"));
  ok(p.w(dir, "give"));
  const end = p.w(dir, "done");
  assert.match(end.stderr, /⏱ Duration: .* since the task started\. Commands: .* for 3 runs, of which .* in 1 that failed/, "merges count, the other task doesn't");
  assert.match(end.stderr, /\| make \| 1 \| 0 \| 1 \|/);
  assert.match(end.stderr, /\| check \| 2 \| 1 \| 0 \|/);
  assert.match(end.stderr, /Merges refused:\n- a was not landed: "check" fails/);
  assert.equal(end.stdout, "**MERGED SUCCESSFULLY**\n**TASK COMPLETED**\n");
  assert.doesNotMatch(taskTimes({ state: "/none" }, "a", 0, 1000), /Commands/, "nothing ran");
});
