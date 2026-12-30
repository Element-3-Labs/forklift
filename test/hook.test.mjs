import assert from "node:assert/strict";
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { hook, lastSaid, title } from "../src/hook.mjs";
import { withHooks } from "../src/init.mjs";
import { ok, setup } from "./helpers.mjs";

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
