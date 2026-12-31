import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, symlinkSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { hook, lastSaid, title } from "../src/hook.mjs";
import { withHooks } from "../src/init.mjs";
import { pace } from "../src/project.mjs";
import { BIN, ok, refused, setup } from "./helpers.mjs";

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
  assert.equal(title("🦺 ████░  95%  merging (fix/a)  \nless than a minute left\n\n🦺 check (fix/a): for 3 s\nThe search works"), "The search works", "without the progress");

  const mine = { model: "x", hooks: { Stop: [{ hooks: [{ type: "command", command: "mine" }] }] } };
  const once = withHooks(mine);
  assert.deepEqual([once.model, once.hooks.Stop.length, once.hooks.Stop[0]], ["x", 2, mine.hooks.Stop[0]]);
  assert.deepEqual(withHooks(once), once);
  // Whatever it is given, it stays out of the way.
  const r = p.run(p.root, "sh", "-c", `echo nonsense | "${process.execPath}" "${join(import.meta.dirname, "../bin/forklift.mjs")}" hook`);
  assert.deepEqual([r.status, r.stdout, r.stderr], [0, "", ""]);
});

test("the hook judges what a command runs, not the text it carries, and lets help and reading pass", (t) => {
  const p = setup(t, { flow: true });
  const says = (command, cwd = p.root) => hook({ hook_event_name: "PreToolUse", tool_name: "Bash", tool_input: { command }, cwd })?.hookSpecificOutput.permissionDecision;
  for (const c of [
    "cat > notes.md <<'EOF'\nforklift release sync\ngit commit -m x\nEOF", 'forklift trouble "the hook refused git merge a"', 'echo "a; forklift land" > x', "node -e 'if (/ forklift full/.test(line)) count += 1'",
    "git merge-tree --write-tree main side", "git merge-base main side", "forklift land --help", "forklift release publish --help", "forklift queue --help",
  ]) assert.equal(says(c), undefined, c);
  for (const c of ["git commit -m 'a b'", "git merge side", "forklift check", "forklift queue -- npm test --help", 'echo "a b"; forklift land', 'bash -c "cd x; forklift land"'])
    assert.equal(says(c), "deny", c);
  // Folders in quotes, with a space.
  const dir = join(p.base, "with space");
  p.git(p.root, "worktree", "add", "-q", "-b", "fix/a", dir);
  assert.equal(says(`cd "${dir}" && git commit -m "a b"`), undefined);
  assert.equal(says(`git -C "${p.root}" commit -m "a b"`, dir), "deny");
  assert.equal(says(`git commit -m "like git -C ${p.root}"`, dir), undefined);
});

test("a command that runs in the background without being followed is named once, and one that was moved there at once", (t) => {
  const p = setup(t);
  const task = (more) => ({ id: "b1", type: "shell", status: "running", description: "Merge", command: "forklift land", ...more });
  const stop = (background_tasks, more) => hook({ hook_event_name: "Stop", session_id: "s", last_assistant_message: "Merging.", cwd: p.root, background_tasks, ...more });
  const follow = { id: "m1", type: "monitor", status: "running", command: "forklift follow" };
  assert.equal(stop([task(), follow]), null, "followed");
  assert.equal(stop([task({ status: "completed" })]), null);
  assert.equal(stop([task()], { stop_hook_active: true }), null);
  assert.match(stop([task(), { ...follow, command: "tail -f x" }]).reason, /hear nothing until it ends:\n- Merge\n/);
  assert.equal(stop([task()]), null, "a server may stay");
  assert.match(stop([task()], { session_id: "other" }).reason, /Merge/);
  const moved = hook({ hook_event_name: "PostToolUse", tool_name: "Bash", tool_response: { backgroundTaskId: "b1", timedOutAfterMs: 25000 }, cwd: p.root });
  assert.match(moved.hookSpecificOutput.additionalContext, /how long it still takes/);
});

test("the hooks run in a shell that knows neither forklift nor Node, and say so when there is no Node", (t) => {
  const p = setup(t);
  const command = withHooks({}).hooks.Stop[0].hooks[0].command;
  const bin = join(p.home, ".local", "bin");
  mkdirSync(bin, { recursive: true });
  const sh = (event) => spawnSync("/bin/sh", ["-c", command], { cwd: p.root, input: JSON.stringify({ hook_event_name: event, cwd: p.root }), env: { HOME: p.home, PATH: "/usr/bin:/bin" }, encoding: "utf8" });
  assert.deepEqual([sh("SessionStart").status, sh("SessionStart").stdout], [0, ""], "forklift isn't installed");
  symlinkSync(BIN, join(bin, "forklift"));
  const elsewhere = ["/opt/homebrew/bin/node", "/usr/local/bin/node", "/usr/bin/node", "/bin/node"].some((f) => existsSync(f));
  if (!elsewhere) {
    assert.match(JSON.parse(sh("SessionStart").stdout).systemMessage, /find no Node/);
    assert.equal(sh("Stop").stdout, "");
  }
  const nvm = join(p.home, ".nvm", "versions", "node", "v24.1.0", "bin");
  mkdirSync(nvm, { recursive: true });
  symlinkSync(process.execPath, join(nvm, "node"));
  assert.match(JSON.parse(sh("SessionStart").stdout).hookSpecificOutput.additionalContext, /rules of this project/);
});

test("hooks of an earlier version are replaced, and a limit of the project's own stays", () => {
  const old = { env: { A: "1" }, hooks: { Stop: [{ hooks: [{ type: "command", command: "command -v forklift >/dev/null 2>&1 && forklift hook || true", timeout: 20 }] }] } };
  const now = withHooks(old);
  assert.equal(now.hooks.Stop.length, 1);
  assert.equal(now.hooks.Stop[0].hooks[0].command, withHooks({}).hooks.Stop[0].hooks[0].command);
  assert.deepEqual(now.env, { CLAUDE_CODE_AUTO_BACKGROUND_TIMEOUT_MS: "25000", A: "1" });
  assert.equal(withHooks({ env: { CLAUDE_CODE_AUTO_BACKGROUND_TIMEOUT_MS: "9000" } }).env.CLAUDE_CODE_AUTO_BACKGROUND_TIMEOUT_MS, "9000");
});

test("the project and the person choose how long nothing may be heard", (t) => {
  t.after(() => { delete process.env.FORKLIFT_PROGRESS; });
  const p = setup(t);
  const set = (progress) => writeFileSync(join(p.root, "forklift.json"), JSON.stringify({ flow: false, progress }));
  const transcript = join(p.base, "t.jsonl");
  writeFileSync(transcript, JSON.stringify({ type: "assistant", timestamp: "2026-01-01T10:00:00Z", message: { content: [{ type: "text", text: "Hello" }] } }));
  const reminded = (seconds) => hook({ hook_event_name: "PostToolUse", transcript_path: transcript, cwd: p.root }, Date.parse("2026-01-01T10:00:00Z") + seconds * 1000) !== null;
  const stop = () => hook({ hook_event_name: "Stop", session_id: "s", last_assistant_message: "Merging.", cwd: p.root, background_tasks: [{ id: "b", type: "shell", status: "running", command: "forklift land" }] });
  assert.deepEqual([reminded(29), reminded(31)], [false, true]);
  set(120);
  assert.deepEqual([reminded(50), reminded(70)], [false, true]);
  process.env.FORKLIFT_PROGRESS = "300";
  assert.deepEqual([reminded(140), reminded(160)], [false, true], "the person's own wins");
  process.env.FORKLIFT_PROGRESS = "soon";
  assert.deepEqual([reminded(50), reminded(70)], [false, true], "what can't be read counts as not set");
  process.env.FORKLIFT_PROGRESS = "off";
  assert.deepEqual([reminded(9999), stop()], [false, null]);
  delete process.env.FORKLIFT_PROGRESS;
  set(false);
  assert.deepEqual([reminded(9999), stop()], [false, null]);
  set(60);
  assert.equal(stop().decision, "block");
  for (const wrong of [10, "x", true]) {
    set(wrong);
    refused(p.w(p.root, "status"), /"progress" is the most seconds/);
  }
  p.env.FORKLIFT_PROGRESS = "soon";
  set(120);
  assert.match(p.w(p.root, "doctor").stdout, /! FORKLIFT_PROGRESS can be read\n {4}It is "soon"/);
  assert.deepEqual([pace({}, {}).line, pace({ progress: 120 }, {}).line, pace({ progress: false }, {}).line], [25000, 50000, 25000]);
});

test("the time after which a command goes to the background follows the project's setting", (t) => {
  t.after(() => { delete process.env.FORKLIFT_PROGRESS; });
  process.env.FORKLIFT_PROGRESS = "300"; // one person's: not in everybody's file
  const at = (s) => s.env?.CLAUDE_CODE_AUTO_BACKGROUND_TIMEOUT_MS;
  const two = withHooks({}, 120);
  assert.deepEqual([at(withHooks({})), at(two), at(withHooks(two, 180)), at(withHooks(two, false))], ["25000", "50000", "75000", undefined]);
  assert.equal(at(withHooks(two)), "50000", "without the setting, what is there stays");
  for (const progress of [null, 120, false]) assert.deepEqual(withHooks(withHooks({}, progress), progress), withHooks({}, progress));
  assert.deepEqual(withHooks({ env: { A: "1" } }, false).env, { A: "1" });
});
