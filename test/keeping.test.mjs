import assert from "node:assert/strict";
import { spawn, spawnSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { median, unstable } from "../src/events.mjs";
import { hook, lastSaid, title } from "../src/hook.mjs";
import { withHooks } from "../src/init.mjs";
import { counter } from "../src/progress.mjs";
import { BIN, ok, refused, setup, until } from "./helpers.mjs";

test("a removed worktree leaves nothing behind that can't be brought back", (t) => {
  const p = setup(t);
  // One that forklift didn't make, with work of every kind.
  const dir = join(p.base, "by-hand");
  p.git(p.root, "worktree", "add", "-q", "-b", "idea", dir);
  p.commit(dir, "done.txt", "committed");
  writeFileSync(join(dir, "src.txt"), "changed");
  mkdirSync(join(dir, "new"));
  writeFileSync(join(dir, "new/file.txt"), "never added");
  mkdirSync(join(dir, "build"));
  writeFileSync(join(dir, ".git-ignored"), "");
  const r = ok(p.w(p.root, "remove", "by-hand"));
  assert.equal(existsSync(dir), false);
  const id = r.match(/forklift rescue (\S+) <branch>/)[1];
  assert.match(ok(p.w(p.root, "rescue")), new RegExp(`${id} .*3 files`));
  assert.match(p.w(p.root, "status").stdout, /saved +1 pieces/);
  ok(p.w(p.root, "rescue", id, "again"));
  const back = ok(p.w(p.root, "take", "again"));
  assert.deepEqual(["done.txt", "src.txt", "new/file.txt"].map((f) => readFileSync(join(back, f), "utf8")), ["committed", "changed", "never added"]);
  refused(p.w(p.root, "rescue", id, "again"), /exists already/);
  ok(p.w(p.root, "rescue", id, "--drop"));
  assert.equal(ok(p.w(p.root, "rescue")), "Nothing is saved.");
});

test("files that git ignores are named before they are removed", (t) => {
  const p = setup(t);
  writeFileSync(join(p.root, ".gitignore"), ".worktrees\nbuild\nout\n.env\n");
  p.git(p.root, "commit", "-qam", "ignore");
  const dir = ok(p.w(p.root, "take", "a"));
  mkdirSync(join(dir, "build"));
  writeFileSync(join(dir, "build/x"), "");
  ok(p.w(p.root, "clean")); // nothing: it is in use
  writeFileSync(join(dir, ".env"), "KEY=1");
  refused(p.w(p.root, "remove", "lane-1"), /can't be saved:\n {2}\.env\n/);
  assert.equal(existsSync(join(dir, ".env")), true);
  ok(p.w(p.root, "remove", "lane-1", "--ignored"));
  refused(p.w(p.root, "remove", "project"), /main checkout/);
  assert.match(p.w(p.root, "status").stdout, /lane-1 +not made yet/);
});

test("programs left from a removed worktree are shown, and stopped when asked", async (t) => {
  const p = setup(t);
  const dir = join(p.root, ".worktrees", "old");
  p.git(p.root, "worktree", "add", "-q", "--detach", dir);
  const c = spawn("sleep", ["60"], { cwd: dir, detached: true, stdio: "ignore" });
  t.after(() => c.kill());
  const gone = new Promise((r) => c.on("exit", r));
  refused(p.w(p.root, "remove", "old"), /Still running in old: sleep/);
  p.git(p.root, "worktree", "remove", "--force", dir);
  assert.match(p.w(p.root, "status").stdout, /left +sleep \(\d+\) for \S+, from old, which is gone/);
  assert.match(ok(p.w(p.root, "clean", "--programs")), /Stopped sleep 60/);
  await gone;
  assert.match(ok(p.w(p.root, "clean", "--programs")), /No program is left/);
});

test("each worktree has ports and a database name of its own, and its tasks know them", (t) => {
  const p = setup(t, { ports: 4000, tasks: { show: { run: 'echo "$FORKLIFT_LANE $FORKLIFT_PORT $FORKLIFT_DB" >> "$LOG"' } }, check: ["show"] });
  const a = ok(p.w(p.root, "take", "a"));
  for (const d of [a, p.root]) ok(p.w(d, "check"));
  assert.equal(p.runs(), "lane-1 4020 project_lane_1\nmain 4000 project_main\n");
  assert.match(ok(p.w(a, "env")), /^export FORKLIFT_LANE=lane-1\nexport FORKLIFT_PORT=4020\n/);
});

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

test("the person is told what happened, with an icon for each kind", async (t) => {
  const p = setup(t, { worktrees: 1, notify: { passed: false } });
  const heard = join(p.base, "heard");
  writeFileSync(join(p.base, "tell"), `#!/bin/sh\necho "$3 $1: $2" >> "${heard}"\n`, { mode: 0o755 });
  p.env.FORKLIFT_NOTIFY = join(p.base, "tell");
  const said = () => (existsSync(heard) ? readFileSync(heard, "utf8").trim().split("\n") : []);
  const next = async (l) => {
    await until(() => said().length > 0);
    assert.deepEqual(said(), [l]);
    rmSync(heard);
  };
  const dir = ok(p.w(p.root, "take", "a"));
  for (let i = 0; i < 2; i++) refused(p.w(p.root, "take", "b"), /No free worktree/);
  await next("taken [project] 🚧 No free worktree: b can't start: no worktree is free (1 in all)");
  ok(p.w(dir, "steps", "Server", "App"));
  ok(p.w(dir, "step", "40%"));
  ok(p.w(dir, "step"));
  await next("step [project] ✅ Step done: a: step 1 of 2 is done, Server. Next: App");
  p.commit(dir, "a.txt", "a");
  ok(p.w(dir, "land"));
  await next("merged [project] 🔀 Merged: a is merged into main (1 commits)");
  p.commit(dir, "bad", "");
  refused(p.w(dir, "land"), /not landed/);
  await next('refused [project] ⛔ Not merged: a was not merged: "check" fails once it is on top of main. main did not change.');

  const hooked = (input) => {
    const r = spawnSync(process.execPath, [BIN, "hook"], { cwd: dir, env: p.env, encoding: "utf8", input: JSON.stringify({ cwd: dir, ...input }) });
    assert.deepEqual([r.status, r.stdout], [0, ""]);
  };
  const stop = (text) => hooked({ hook_event_name: "Stop", last_assistant_message: text });
  hooked({ hook_event_name: "Notification", notification_type: "idle_prompt", message: "idle" });
  hooked({ hook_event_name: "Notification", notification_type: "permission_prompt", message: "Claude needs your permission" });
  await next("needed [project] 🙋 Needs you: a: Claude needs your permission");
  stop("Is it? Yes, it is.");
  stop("Two ways.\n\n**Which one do you want?**");
  await next("needed [project] 🙋 Needs you: a: Which one do you want?");
  stop("The search works\n\n**WAITING FOR MERGE**");
  await next("blocked [project] ⏸️ Waiting for merge: a: The search works");
  p.git(dir, "reset", "-q", "--hard", "main");
  ok(p.w(dir, "give"));
  stop("The search works\n\n**TASK COMPLETED**");
  await next("completed [project] 🏁 Session completed: a: The search works");

  ok(p.w(p.root, "full")); // turned off above
  p.commit(p.root, "bad", "");
  assert.equal(p.w(p.root, "full").status, 1);
  await next("failed [project] 🔴 Full run failed: The full run failed on main: check");
  writeFileSync(join(p.root, "forklift.json"), JSON.stringify({ notify: { steps: false } }));
  refused(p.w(p.root, "status"), /"notify" names steps: there are completed, step,/);
});

test("follow gives a line for what runs, and ends with it", async (t) => {
  const p = setup(t);
  p.env.SLOW = "2";
  const going = p.start(p.root, "check");
  const r = await p.start(p.root, "follow");
  assert.equal(r.status, 0);
  assert.match(r.out, /^\*\*PROGRESS \d+%\*\* - check[\s\S]*check: ended\n$/);
  assert.equal((await going).status, 0);
});

test("follow also sees what installs a worktree, before the first task", async (t) => {
  const p = setup(t, { install: [{ when: ["src.txt"], run: "sleep 2" }] });
  const going = p.start(p.root, "full");
  const r = await p.start(p.root, "follow");
  assert.match(r.out, /^\*\*PROGRESS \d+%\*\* - install[\s\S]*install: ended\n/);
  assert.equal((await going).status, 0);
});

test("what a command killed while it wrote leaves is removed, never what a living one writes", (t) => {
  const p = setup(t);
  const gone = spawnSync(process.execPath, ["-e", ""]).pid;
  const at = (...f) => join(p.root, ".git", "forklift", ...f);
  const left = (pid) => [at("queue", `wait-${pid}.new`), at("queue", `0.${pid}`), at("queue", `0.gone-${pid}`), at("progress", `run-${pid}-check.json.${pid}`)];
  for (const d of ["queue", "progress"]) mkdirSync(at(d), { recursive: true });
  for (const f of [...left(gone), ...left(process.pid)]) writeFileSync(f, "");
  ok(p.w(p.root, "status"));
  assert.deepEqual(left(gone).filter(existsSync), []);
  assert.deepEqual(left(process.pid).filter((f) => !existsSync(f)), []);
});

test("the hook keeps worktrees, long commands, silence and the last line right", (t) => {
  const p = setup(t);
  const dir = ok(p.w(p.root, "take", "a"));
  const bash = (command, more = {}) => hook({ hook_event_name: "PreToolUse", tool_name: "Bash", tool_input: { command, ...more }, cwd: dir })?.hookSpecificOutput;
  assert.match(bash("cd x && git worktree remove --force y").permissionDecisionReason, /forklift remove/);
  assert.match(bash("forklift land").permissionDecisionReason, /background/);
  for (const c of [["git worktree list"], ["forklift status"], ["forklift land", { run_in_background: true }], ["ls"]]) assert.equal(bash(...c), undefined, c[0]);

  const transcript = join(p.base, "t.jsonl");
  const now = Date.parse("2026-01-01T10:01:00Z");
  const say = (text, at) => JSON.stringify({ type: "assistant", timestamp: `2026-01-01T10:00:${at}Z`, message: { content: [{ type: "text", text }] } });
  const after = () => hook({ hook_event_name: "PostToolUse", transcript_path: transcript, cwd: dir }, now);
  writeFileSync(transcript, `not json\n${say("Hello", "10")}\n${JSON.stringify({ type: "assistant", timestamp: "2026-01-01T10:00:59Z", message: { content: [{ type: "tool_use" }] } })}\n`);
  assert.match(after().hookSpecificOutput.additionalContext, /nothing for 50 seconds/);
  writeFileSync(transcript, `${say("Hello", "10")}\n${say("Still here", "45")}\n`);
  assert.equal(after(), null);
  assert.equal(lastSaid(transcript).said.text, "Still here");

  process.env.FORKLIFT_NOTIFY = "off";
  const stop = (text, more) => hook({ hook_event_name: "Stop", last_assistant_message: text, cwd: dir, ...more });
  p.commit(dir, "a.txt", "a");
  assert.match(stop("Done.\n\n**TASK COMPLETED**").reason, /1 commits of a are not in main/);
  assert.equal(stop("I can't write **TASK COMPLETED** yet."), null);
  assert.equal(stop("Done.\n**TASK COMPLETED**", { stop_hook_active: true }), null, "never holds an agent forever");
  ok(p.w(dir, "land"));
  ok(p.w(dir, "give"));
  assert.equal(stop("Done.\n**TASK COMPLETED**"), null);
  assert.equal(title("**MERGED SUCCESSFULLY**\n\n## The *search* works\nMore"), "The search works");

  const mine = { model: "x", hooks: { Stop: [{ hooks: [{ type: "command", command: "mine" }] }] } };
  const once = withHooks(mine);
  assert.deepEqual([once.model, once.hooks.Stop.length, once.hooks.Stop[0]], ["x", 2, mine.hooks.Stop[0]]);
  assert.deepEqual(withHooks(once), once);
  // Whatever it is given, it stays out of the way.
  const r = p.run(p.root, "sh", "-c", `echo nonsense | "${process.execPath}" "${join(import.meta.dirname, "../bin/forklift.mjs")}" hook`);
  assert.deepEqual([r.status, r.stdout, r.stderr], [0, "", ""]);
});

test("the usual time is in the middle, also of two", () => {
  assert.deepEqual([[], [3], [42, 0], [9, 1, 5]].map(median), [0, 3, 21, 5]);
});
