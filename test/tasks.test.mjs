import assert from "node:assert/strict";
import { chmodSync, readFileSync, rmSync, utimesSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { stepsOf } from "../src/results.mjs";
import { ok, refused, setup } from "./helpers.mjs";

test("a result is made once for every worktree, and again when its files change", (t) => {
  const p = setup(t);
  const [a, b] = [ok(p.w(p.root, "take", "a")), ok(p.w(p.root, "take", "b"))];
  const made = () => p.runs().match(/make/g).length;
  ok(p.w(a, "run", "make"));
  assert.match(ok(p.w(b, "run", "make")), /already passed/);
  assert.equal(readFileSync(join(b, "out", "made"), "utf8"), "one");
  assert.equal(made(), 1);
  writeFileSync(join(b, "src.txt"), "two");
  utimesSync(join(b, "src.txt"), new Date(0), new Date(0)); // an old date doesn't fool it
  ok(p.w(b, "run", "make"));
  assert.equal(readFileSync(join(b, "out", "made"), "utf8"), "two");
  assert.equal(readFileSync(join(a, "out", "made"), "utf8"), "one");
  assert.equal(made(), 2);
});

test("install commands run when their files change", (t) => {
  const p = setup(t, { install: [{ when: ["lock"], run: 'echo install >> "$LOG"' }] });
  const n = () => (p.runs().match(/install/g) ?? []).length;
  const dir = ok(p.w(p.root, "take", "a"));
  assert.equal(n(), 1);
  ok(p.w(dir, "give"));
  ok(p.w(p.root, "take", "b"));
  assert.equal(n(), 1);
  ok(p.w(dir, "give"));
  p.commit(p.root, "lock", "2");
  ok(p.w(p.root, "take", "c"));
  assert.equal(n(), 2);
});

test("settings that are wrong are named", (t) => {
  const p = setup(t, { check: ["nothing"] });
  refused(p.w(p.root, "status"), /the task "nothing"/);
  chmodSync(p.root, 0o755);
  refused(p.w(p.base, "status"), /not in a git repository/);
});

test("a worktree checks with the tasks of its own forklift.json, in the queue of the project", (t) => {
  const p = setup(t, { full: ["check"] });
  const dir = ok(p.w(p.root, "take", "a"));
  const file = join(dir, "forklift.json");
  const before = JSON.parse(readFileSync(file, "utf8"));
  const tasks = { ...before.tasks, own: { run: 'echo "own $FORKLIFT_PORT" >> "$LOG"' }, whole: { run: "echo whole" } };
  const port = ok(p.w(dir, "env")).match(/FORKLIFT_PORT=\W?(\d+)/)[1];
  writeFileSync(file, JSON.stringify({ ...before, ports: 4000, places: 7, tasks, check: ["check", "own"], full: ["whole"] }));
  ok(p.w(dir, "check"));
  assert.match(p.runs(), new RegExp(`own ${port}\n`), "its own task, with the port that the project gives");
  ok(p.w(dir, "run", "own"));
  refused(p.w(dir, "run", "whole"), /only for the full run/);
  refused(p.w(dir, "queue", "--", "echo whole"), /only for the full run/);
  refused(p.w(p.root, "run", "own"), /No task "own"/);
  assert.match(ok(p.w(dir, "status")), /of 2 places/);
  // A branch from before the project had its settings.
  rmSync(file);
  ok(p.w(dir, "check"));
});

test("light tasks run together, and only what failed is shown", (t) => {
  const tasks = { lint: {}, types: {}, unit: { after: ["types"] }, build: { heavy: true }, e2e: { queued: true }, last: {} };
  assert.deepEqual(stepsOf(Object.keys(tasks), tasks), [["lint", "types"], ["unit"], ["build"], ["e2e"], ["last"]]);
  // Each waits for the others to have started: one after the other, the first would give up.
  const met = (name) => `touch ../${name}.on; n=0; until test -e ../a.on -a -e ../b.on -a -e ../c.on; do n=$((n+1)); test $n -lt 600 || exit 9; sleep 0.05; done; echo met >> "$LOG"`;
  const p = setup(t, {
    tasks: { a: { run: `${met("a")}; echo fine-a` }, b: { run: `${met("b")}; echo wrong-b; exit 3` }, c: { run: met("c") }, d: { run: "echo never", after: ["b"] } },
    check: ["a", "b", "c", "d"],
  });
  const r = p.w(p.root, "check");
  assert.equal(r.status, 1);
  assert.equal(p.runs(), "met\nmet\nmet\n", "at the same time");
  assert.match(r.stderr, /── b\nwrong-b[\s\S]*✗ b failed/);
  assert.doesNotMatch(r.stdout + r.stderr, /fine-a|never/);
});

test("a run that had no test left to do doesn't say how long the next takes", (t) => {
  const p = setup(t, { tasks: { some: { run: 'test -e none || echo "test one ... ok"' } }, check: ["some"] });
  const known = () => JSON.parse(readFileSync(join(p.root, ".git/forklift/times/some.json"), "utf8"));
  ok(p.w(p.root, "check"));
  const first = known();
  assert.equal(first.tests, 1);
  writeFileSync(join(p.root, "none"), "");
  ok(p.w(p.root, "check"));
  assert.deepEqual(known(), first);
});
