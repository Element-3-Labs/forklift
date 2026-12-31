import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { test } from "node:test";
import { sign, signFor } from "../src/say.mjs";
import { BIN, setup } from "./helpers.mjs";

test("the first line of a message is signed, and those that are shown by themselves", () => {
  assert.equal(sign("\none\ntwo", "a"), "\n🦺 a · one\ntwo");
  assert.equal(sign("**MERGED SUCCESSFULLY**\n**TASK COMPLETED**", "a"), "🦺 a · **MERGED SUCCESSFULLY**\n🦺 a · **TASK COMPLETED**");
  assert.equal(sign("🦺 ██░  60%  x (b)  \ny", "a"), "🦺 ██░  60%  x (b)  \ny", "a progress bar has its sign and its branch");
  assert.equal(sign("🦺 b · one", "a"), "🦺 b · one", "once, with the branch it is about");
});

test("nothing is signed in a terminal", () => {
  assert.equal(sign("x\n🙋 **WAITING FOR VALIDATION**", "a"), "🦺 a · x\n🦺 a · 🙋 **WAITING FOR VALIDATION**");
  assert.equal(signFor({ isTTY: true }, "**TASK COMPLETED**", "a"), "**TASK COMPLETED**");
  assert.equal(signFor({}, "**TASK COMPLETED**", "a"), "🦺 a · **TASK COMPLETED**");
});

test("what forklift says names its branch, and what programs read stays as it is", (t) => {
  const p = setup(t, { flow: true });
  p.git(p.root, "branch", "release/1.0.0");
  const w = (cwd, ...args) => p.plain(cwd, process.execPath, BIN, ...args);
  const taken = w(p.root, "take", "feature/x");
  const dir = taken.stdout.trim();
  assert.equal(dir, p.lane("lane-1"));
  assert.match(taken.stderr, /^🦺 feature\/x · lane-1 is brought up to date, for feature\/x, from release\/1\.0\.0\.\n/);
  const checked = w(dir, "check").stdout;
  assert.match(checked, /🦺 feature\/x · ▸ check/);
  assert.match(checked, /🦺 feature\/x · ✓ check/);
  assert.match(w(p.root, "status").stdout, /^🦺 main · project\nlane-1 /);
  assert.match(w(dir, "land").stderr, /^🦺 feature\/x · /);
  assert.match(w(dir, "env").stdout, /^export /);
  assert.match(w(dir, "guide", "tests").stdout, /^## /);
  const hook = (text) => spawnSync(process.execPath, [BIN, "hook"], { env: p.env, encoding: "utf8", input: JSON.stringify({ cwd: dir, hook_event_name: "Stop", last_assistant_message: text }) }).stdout;
  p.commit(dir, "x.txt", "x");
  const answer = JSON.parse(hook("Done.\n🦺 feature/x · **TASK COMPLETED**"));
  assert.equal(answer.decision, "block", "the line is known with its sign");
  assert.match(answer.reason, /^🦺 feature\/x · The task isn't completed/);
});
