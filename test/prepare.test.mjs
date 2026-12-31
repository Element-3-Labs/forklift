import assert from "node:assert/strict";
import { test } from "node:test";
import { ok, setup, until } from "./helpers.mjs";

const ready = 'ls | tr "\\n" " " >> "$LOG"; echo start >> "$LOG"; sleep ${SLOW:-0} && echo ready >> "$LOG"';
const lane = (p, n) => p.w(p.root, "status").stdout.match(new RegExp(`^lane-${n} .*`, "m"))[0];

test("the next worktree is updated after a merge, and once more when main moves meanwhile", async (t) => {
  const p = setup(t, { tasks: { check: { run: "true" }, prepare: { run: ready } }, check: ["check"], prepare: ["prepare"] });
  p.env.FORKLIFT_REFRESH = "";
  const [a, b] = ["a", "b"].map((n) => ok(p.w(p.root, "take", n)));
  p.env.SLOW = "2";
  assert.match(ok(p.w(b, "give")), /lane-2 is being updated to main in the background/);
  await until(() => p.runs().includes("start"));
  assert.match(lane(p, 2), /free, being updated to main/);
  p.commit(a, "later.txt", "x");
  ok(p.w(a, "land"));
  await until(() => /ready for the next task/.test(lane(p, 2)));
  assert.match(p.runs(), /later\.txt .*start\nready\n$/);
  assert.equal(p.runs().match(/ready/g).length, 2);
  const c = p.w(p.root, "take", "c");
  assert.match(c.stderr, /lane-2 is ready, for c, from main/);
});

test("a task waits for the worktree being updated, but not for a build that has no place yet", async (t) => {
  const p = setup(t, { worktrees: 1, places: 1, tasks: { check: { run: "true" }, prepare: { run: ready, heavy: true } }, check: ["check"], prepare: ["prepare"] });
  p.env.FORKLIFT_REFRESH = "";
  const dir = ok(p.w(p.root, "take", "a"));
  p.env.SLOW = "2";
  ok(p.w(dir, "give"));
  await until(() => p.runs().includes("start"));
  const b = p.w(p.root, "take", "b");
  assert.match(b.stderr, /lane-1 is being updated for the next task: waiting[\s\S]*lane-1 is ready, for b/);
  assert.match(p.runs(), /ready\n$/);
  p.commit(p.root, "more.txt", "x");
  const held = p.start(p.root, "queue", "--", "sh", "-c", "until test -e go; do sleep 0.05; done");
  await until(() => /1 of 1 places/.test(p.w(p.root, "status").stdout));
  ok(p.w(dir, "give"));
  await until(() => /prepare \(\S+\): waiting/.test(p.w(p.root, "progress").stdout));
  ok(p.w(p.root, "take", "c"));
  assert.equal(p.runs().match(/start/g).length, 1, "its build was stopped before it began");
  p.run(p.root, "touch", "go");
  assert.equal((await held).status, 0);
});

test("the status says when a preparation fails, and how far a task is behind", async (t) => {
  const p = setup(t, { tasks: { check: { run: "true" }, prepare: { run: "false" } }, check: ["check"], prepare: ["prepare"] });
  p.env.FORKLIFT_REFRESH = "";
  const [a, b] = ["a", "b"].map((n) => ok(p.w(p.root, "take", n)));
  p.commit(p.root, "new.txt", "x");
  assert.match(lane(p, 1), /1 behind main/);
  ok(p.w(b, "give"));
  await until(() => /preparation failed on main/.test(lane(p, 2)));
  assert.equal(p.git(a, "branch", "--show-current"), "a");
});

test("each worktree has ports and a database name of its own, and its tasks know them", (t) => {
  const p = setup(t, { ports: 4000, tasks: { show: { run: 'echo "$FORKLIFT_LANE $FORKLIFT_PORT $FORKLIFT_DB" >> "$LOG"' } }, check: ["show"] });
  const a = ok(p.w(p.root, "take", "a"));
  for (const d of [a, p.root]) ok(p.w(d, "check"));
  assert.equal(p.runs(), "lane-1 4020 project_lane_1\nmain 4000 project_main\n");
  assert.match(ok(p.w(a, "env")), /^export FORKLIFT_LANE=lane-1\nexport FORKLIFT_PORT=4020\n/);
});
