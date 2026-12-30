import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { BIN, ok, refused, setup, until } from "./helpers.mjs";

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
  await next("taken 🦺 [project] 🚧 No free worktree: b can't start: no worktree is free (1 in all)");
  ok(p.w(dir, "steps", "Server", "App"));
  ok(p.w(dir, "step", "40%"));
  ok(p.w(dir, "step"));
  await next("step 🦺 [project] ✅ Step done: a: step 1 of 2 is done, Server. Next: App");
  p.commit(dir, "a.txt", "a");
  ok(p.w(dir, "land"));
  await next("merged 🦺 [project] 🔀 Merged: a is merged into main (1 commits)");
  p.commit(dir, "bad", "");
  refused(p.w(dir, "land"), /not landed/);
  await next('refused 🦺 [project] ⛔ Not merged: a was not merged: "check" fails once it is on top of main. main did not change.');

  const hooked = (input) => {
    const r = spawnSync(process.execPath, [BIN, "hook"], { cwd: dir, env: p.env, encoding: "utf8", input: JSON.stringify({ cwd: dir, ...input }) });
    assert.deepEqual([r.status, r.stdout], [0, ""]);
  };
  const stop = (text) => hooked({ hook_event_name: "Stop", last_assistant_message: text });
  hooked({ hook_event_name: "Notification", notification_type: "idle_prompt", message: "idle" });
  hooked({ hook_event_name: "Notification", notification_type: "permission_prompt", message: "Claude needs your permission" });
  await next("needed 🦺 [project] 🙋 Needs you: a: Claude needs your permission");
  stop("Is it? Yes, it is.");
  stop("Two ways.\n\n**Which one do you want?**");
  await next("needed 🦺 [project] 🙋 Needs you: a: Which one do you want?");
  stop("The search works\n\n**WAITING FOR MERGE**");
  await next("blocked 🦺 [project] ⏸️ Waiting for merge: a: The search works");
  stop("The search works\n\n🙋 **WAITING FOR MERGE**");
  await next("blocked 🦺 [project] ⏸️ Waiting for merge: a: The search works");
  stop("🦺 a · 🙋 **WAITING FOR VALIDATION**\n\nThe search works\n\n🦺 a · 🙋 **WAITING FOR VALIDATION**");
  await next("validate 🦺 [project] 👀 To validate: a: The search works");
  stop("🦺 a · **WAITING FOR VALIDATION**\n\nThe search works\n\n🦺 a · **WAITING FOR VALIDATION**");
  await next("validate 🦺 [project] 👀 To validate: a: The search works");
  const demo = { run: `node -e 'require("http").createServer((q, r) => r.end()).listen(process.env.FORKLIFT_PORT, "127.0.0.1")'`, url: "http://127.0.0.1:$FORKLIFT_PORT" };
  writeFileSync(join(dir, "forklift.json"), JSON.stringify({ ...JSON.parse(readFileSync(join(dir, "forklift.json"), "utf8")), demo }));
  t.after(() => p.w(dir, "demo", "--stop"));
  const [, url] = ok(p.w(dir, "demo")).split(" ");
  stop("The search works\n\n🙋 **WAITING FOR VALIDATION**");
  await next(`validate 🦺 [project] 👀 To validate: a: The search works - ${url}`);
  p.git(dir, "reset", "-q", "--hard", "main");
  ok(p.w(dir, "give"));
  stop("The search works\n\n**TASK COMPLETED**");
  await next("completed 🦺 [project] 🏁 Session completed: a: The search works");

  ok(p.w(p.root, "full")); // turned off above
  p.commit(p.root, "bad", "");
  assert.equal(p.w(p.root, "full").status, 1);
  await next("failed 🦺 [project] 🔴 Full run failed: The full run failed on main: check");
  writeFileSync(join(p.root, "forklift.json"), JSON.stringify({ notify: { steps: false } }));
  refused(p.w(p.root, "status"), /"notify" names steps: there are completed, step,/);
});
