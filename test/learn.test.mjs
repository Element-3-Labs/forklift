import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { appendFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { BIN, ok, refused, setup } from "./helpers.mjs";

/** Lands and gives back a task in which `during` happened. Returns what `done` said. */
function task(p, during = () => {}) {
  const taken = p.w(p.root, "take", "a");
  const dir = ok(taken);
  during(dir);
  p.commit(dir, `${Date.now()}.txt`, "x");
  ok(p.w(dir, "land"));
  ok(p.w(dir, "give"));
  const done = p.w(dir, "done");
  assert.equal(ok(done), "**MERGED SUCCESSFULLY**\n**TASK COMPLETED**");
  return { take: taken.stderr, done: done.stderr };
}
const hook = (p, dir, input) => spawnSync(process.execPath, [BIN, "hook"], { cwd: dir, env: p.env, encoding: "utf8", input: JSON.stringify({ cwd: dir, ...input }) });
const errors = (p, dir) => {
  refused(p.w(dir, "run", "nothing"), /No task/);
  refused(p.w(dir, "run", "nothing"), /No task/);
  const denied = hook(p, dir, { hook_event_name: "PreToolUse", tool_name: "Bash", tool_input: { command: "forklift land" } });
  assert.match(denied.stdout, /"deny"/);
  ok(p.w(dir, "trouble", "the server kept the port"));
};

/** Without how long the task took: times.test looks at that. */
const untimed = (done) => done.replace(/Show the person, above[\s\S]*(?=\nOnly if)/, "");

test("nothing is proposed without the development mode, or when nothing went wrong", (t) => {
  const p = setup(t);
  assert.match(ok(p.w(p.base, "dev")), /is off/);
  const off = task(p, (dir) => errors(p, dir));
  assert.doesNotMatch(off.take, /forklift trouble/);
  assert.doesNotMatch(off.done, /Ideas/);
  assert.match(ok(p.w(p.base, "dev", "on")), /is on/);
  const on = task(p);
  assert.match(on.take, /forklift trouble/);
  assert.equal(untimed(on.done), untimed(off.done), "and not what happened in the task before");
  refused(p.w(p.base, "dev", "maybe"), /dev \[on\|off\]/);
});

test("at the end of a task the agent hears what went wrong in it, and what to do with it", (t) => {
  const p = setup(t);
  ok(p.w(p.base, "dev", "on"));
  ok(p.w(p.root, "ideas", "add", "Say which port", "--seen=a port was taken"));
  const { done } = task(p, (dir) => {
    errors(p, dir);
    // The project's own work: a test that fails before it is repaired.
    writeFileSync(join(dir, "bad"), "");
    assert.equal(p.w(dir, "check").status, 1);
    p.run(dir, "rm", "bad");
  });
  assert.match(done, /- refused, run: No task "nothing": .* \(2 times\)\n/);
  assert.match(done, /- denied by the hook: This can take minutes.*forklift land/);
  assert.match(done, /- noted by the agent: the server kept the port\n/);
  assert.match(done, /1 {2}proposed seen 1 times {2}Say which port/);
  assert.match(done, /at most 3[\s\S]*keep, build or drop/);
  assert.doesNotMatch(untimed(done), /failed/);
});

test("a crash of forklift is noted with its place", (t) => {
  const p = setup(t);
  ok(p.w(p.base, "dev", "on"));
  const { done } = task(p, (dir) => {
    p.run(dir, "mv", join(p.root, ".git/forklift/lanes"), join(p.base, "lanes"));
    writeFileSync(join(p.root, ".git/forklift/lanes"), "a file where a folder is needed");
    assert.equal(p.w(p.root, "take", "b").status, 1);
    p.run(dir, "rm", join(p.root, ".git/forklift/lanes"));
    p.run(dir, "mv", join(p.base, "lanes"), join(p.root, ".git/forklift/lanes"));
  });
  assert.match(done, /CRASH of forklift take: Error: [\s\S]*in the main checkout, maybe by another agent/);
});

test("what fails again and again, or only sometimes, and long waits are troubles too", (t) => {
  const p = setup(t);
  ok(p.w(p.base, "dev", "on"));
  const { done } = task(p, () => {
    const run = (e) => appendFileSync(join(p.root, ".git/forklift/events.jsonl"), `${JSON.stringify({ at: Date.now(), kind: "task", where: "lane-1", waited: 0, ...e })}\n`);
    for (let i = 0; i < 3; i++) run({ name: "e2e", ok: false, tree: `t${i}`, failed: ["luck"] });
    run({ name: "e2e", ok: true, tree: "t1", waited: 1200 });
  });
  for (const l of [/unstable test.*: luck/, /"e2e" failed 3 times/, /waited 20 min/]) assert.match(done, l);
});

test("ideas are counted, decided once, and none is lost when two agents write", async (t) => {
  const p = setup(t);
  const both = await Promise.all(["One", "Two", "Three"].map((n) => p.start(p.root, "ideas", "add", n, "--seen=it happened")));
  assert.deepEqual(both.map((r) => r.status), [0, 0, 0]);
  const id = (title) => ok(p.w(p.root, "ideas")).match(new RegExp(`(\\d+) +\\w+ +seen \\d+ times {2}${title}`))[1];
  assert.equal(new Set(["One", "Two", "Three"].map(id)).size, 3);
  refused(p.w(p.root, "ideas", "add", "one", "--seen=x"), /already \(proposed\)/);
  refused(p.w(p.root, "ideas", "add", "Four"), /Say what happened/);
  refused(p.w(p.root, "ideas", "keep", "99"), /no idea 99/);
  assert.match(ok(p.w(p.root, "ideas", "again", id("Two"), "--seen=twice")), /seen 2 times/);
  assert.match(ok(p.w(p.root, "ideas")), /^ *\d+ +proposed +seen 2 times {2}Two\n +project, \d{4}-\d\d-\d\d: it happened\n.*: twice/, "the most frequent first");
  const state = (what, title) => ok(p.w(p.root, "ideas", what, id(title)));
  assert.match(state("keep", "One"), /kept/);
  assert.match(state("drop", "Two"), /dropped/);
  assert.match(state("built", "Three"), /built/);
  assert.match(ok(p.w(p.root, "ideas", "again", id("Two"), "--seen=x")), /dropped/, "that was decided");
  assert.match(ok(p.w(p.root, "ideas", "again", id("Three"), "--seen=x")), /proposed/, "it didn't help enough");
});
