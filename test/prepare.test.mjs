import assert from "node:assert/strict";
import { test } from "node:test";
import { ok, setup, until } from "./helpers.mjs";

test("a worktree given back is prepared on the main branch, and handed over at once when needed", async (t) => {
  const tasks = { check: { run: "true" }, prepare: { run: 'ls | tr "\\n" " " >> "$LOG"; sleep ${SLOW:-0} && echo ready >> "$LOG"' } };
  const p = setup(t, { worktrees: 1, tasks, check: ["check"], prepare: ["prepare"] });
  const dir = ok(p.w(p.root, "take", "a"));
  p.commit(p.root, "later.txt", "x");
  ok(p.w(dir, "give"));
  await until(() => /later\.txt .*ready/.test(p.runs()));
  await until(() => p.w(p.root, "progress").stdout.includes("Nothing"));
  p.env.SLOW = "30";
  ok(p.w(p.root, "take", "b"));
  ok(p.w(dir, "give"));
  await until(() => p.runs().match(/later/g).length === 2);
  const start = Date.now();
  ok(p.w(p.root, "take", "c"));
  assert.ok(Date.now() - start < 10_000, "doesn't wait for the preparation");
  assert.equal(p.runs().match(/ready/g).length, 1, "which was stopped");
  assert.equal(p.git(dir, "branch", "--show-current"), "c");
});

test("each worktree has ports and a database name of its own, and its tasks know them", (t) => {
  const p = setup(t, { ports: 4000, tasks: { show: { run: 'echo "$FORKLIFT_LANE $FORKLIFT_PORT $FORKLIFT_DB" >> "$LOG"' } }, check: ["show"] });
  const a = ok(p.w(p.root, "take", "a"));
  for (const d of [a, p.root]) ok(p.w(d, "check"));
  assert.equal(p.runs(), "lane-1 4020 project_lane_1\nmain 4000 project_main\n");
  assert.match(ok(p.w(a, "env")), /^export FORKLIFT_LANE=lane-1\nexport FORKLIFT_PORT=4020\n/);
});
