import assert from "node:assert/strict";
import { chmodSync, mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { hook } from "../src/hook.mjs";
import { withHooks } from "../src/init.mjs";
import { look, patience, rhythm, tooLong } from "../src/wait.mjs";
import { ok, refused, setup, until } from "./helpers.mjs";

const at = Date.parse("2026-01-01T10:10:00Z");
const job = (name, status, more = {}) => ({ name, status, created_at: "2026-01-01T10:00:00Z", labels: [], ...more });

test("a job without a machine waits, one that runs or ended doesn't", () => {
  const seen = look({ name: "ci", status: "in_progress" }, [job("lint", "completed", { conclusion: "success" }), job("linux", "in_progress"), job("mac", "queued", { labels: ["macos-15"] })], at);
  assert.deepEqual(seen.waits, [{ name: "mac", what: "mac waits for a machine (macos-15)", seconds: 600 }]);
  assert.equal(seen.said, "ci: 1 of 3 jobs ended; linux under way; mac waits for a machine (macos-15), for 10 min");
  assert.equal(look({ name: "ci", status: "in_progress" }, [job("ship", "waiting")], at).waits[0].what, "ship waits for an approval");
  assert.deepEqual(look({ name: "ci", status: "pending", created_at: "2026-01-01T10:09:00Z" }, [], at).waits, [{ name: "", what: "ci waits to start", seconds: 60 }]);
});

test("it is said past the limit, then each time the wait has doubled, for each job", () => {
  const late = patience(300);
  assert.deepEqual([299, 300, 310, 599, 600, 1199, 1200].map((s) => late("mac", s)), [false, true, false, false, true, false, true]);
  assert.equal(late("other", 300), true);
  assert.match(tooLong("mac waits", 300), /^⏳ WAITING TOO LONG - try to find another way: mac waits, for 5 min already/);
});

/** A `gh` that answers with what the files `run` and `jobs` hold. */
function github(t) {
  const p = setup(t);
  const bin = join(p.base, "bin");
  mkdirSync(bin);
  writeFileSync(join(bin, "gh"), `#!/bin/sh\ncase "$2" in */runs/7) cat "${p.base}/run" ;; */runs/7/jobs*) cat "${p.base}/jobs" ;; *) echo "HTTP 404" >&2; exit 1 ;; esac\n`);
  chmodSync(join(bin, "gh"), 0o755);
  p.env.PATH = `${bin}:${p.env.PATH}`;
  p.answers = (run, jobs) => {
    writeFileSync(join(p.base, "jobs"), JSON.stringify({ jobs }));
    writeFileSync(join(p.base, "run"), JSON.stringify({ name: "ci", ...run }));
  };
  return p;
}

test("a run on GitHub is followed to its end, and its result is that of the command", (t) => {
  const p = github(t);
  p.answers({ status: "completed", conclusion: "success" }, [job("mac", "completed", { conclusion: "success" })]);
  assert.equal(ok(p.w(p.root, "wait", "7")), "ci: 1 of 1 jobs ended. It passed.");
  p.answers({ status: "completed", conclusion: "failure" }, [job("mac", "completed", { conclusion: "failure" })]);
  const failed = p.w(p.root, "wait", "7");
  assert.equal(failed.status, 1);
  assert.match(failed.stdout, /It failed: mac: failure\. Its log: gh run view 7 --log-failed/);
  refused(p.w(p.root, "wait", "8"), /doesn't answer about this run: HTTP 404/);
});

test("a job that already waited too long is said at once", (t) => {
  const p = github(t);
  p.answers({ status: "queued" }, [job("mac", "queued", { labels: ["macos-15"] })]);
  // Ends by itself: the `gh` above gives the end once it was asked about the jobs.
  writeFileSync(join(p.base, "bin", "gh"), `#!/bin/sh\ncase "$2" in */jobs*) cat "${p.base}/jobs"; echo '{"name":"ci","status":"completed","conclusion":"success"}' > "${p.base}/run" ;; *) cat "${p.base}/run" ;; esac\n`);
  const out = ok(p.w(p.root, "wait", "7", "--limit=0.01"));
  assert.match(out, /^⏳ WAITING TOO LONG - try to find another way: mac waits for a machine \(macos-15\), for .+ already/);
  assert.match(out, /It passed\.$/);
});

test("anything else is waited for with a command, and too long is said once past the limit", async (t) => {
  const p = setup(t);
  const going = p.start(p.root, "wait", "the phone", "--limit=0.01", "--", `echo x >> "${p.base}/tries"; test -e "${p.base}/there"`);
  await until(() => p.run(p.base, "sh", "-c", "wc -l < tries").stdout.trim() > 8, going);
  writeFileSync(join(p.base, "there"), "");
  const { status, out } = await going;
  assert.equal(status, 0, out);
  assert.match(out, /^⏳ WAITING TOO LONG - try to find another way: waiting for the phone, for \d+ s already/m);
  assert.match(out, /the phone: there, after \d+ s\.\n$/);
  refused(p.w(p.root, "wait", "x", "--", "no-such-program", "a"), /doesn't exist: no-such-program a/);
  for (const args of [[], ["mac"], ["7", "8"], ["7", "--limit=0"], ["7", "--odd"], ["x", "--"]]) refused(p.w(p.root, "wait", ...args), /^forklift wait \[--limit/);
});

test("the hook leads from gh run watch to forklift wait, which doesn't block the conversation", (t) => {
  const p = setup(t);
  const bash = (command, more = {}) => hook({ hook_event_name: "PreToolUse", tool_name: "Bash", tool_input: { command, ...more }, cwd: p.root })?.hookSpecificOutput.permissionDecisionReason;
  assert.match(bash("git status; gh run watch 7", { run_in_background: true }), /forklift wait <run>/);
  assert.match(bash("forklift wait 7"), /Monitor/);
  for (const c of [["forklift wait 7", { run_in_background: true }], ["forklift wait --help"], ["gh run view 7"], ['echo "gh run watch"']]) assert.equal(bash(...c), undefined, c[0]);
});

test("the hook lets the Monitor tool run what takes long, and still guards it", (t) => {
  const p = setup(t, { flow: true });
  const monitor = (command) => hook({ hook_event_name: "PreToolUse", tool_name: "Monitor", tool_input: { command, description: "x", timeout_ms: 1000 }, cwd: p.root })?.hookSpecificOutput.permissionDecision;
  for (const c of ["forklift wait 7", "forklift wait 7 2>&1", "forklift follow", "forklift check"]) assert.equal(monitor(c), undefined, c);
  assert.equal(monitor("gh run watch 7"), "deny");
  assert.equal(monitor("git push origin main"), "ask");
  // Listening to Bash alone, Claude Code calls Monitor "Bash" too, without what tells them apart.
  assert.match("Monitor", new RegExp(`^(${withHooks({}).hooks.PreToolUse[0].matcher})$`));
});

test("a wait without news speaks at the start, after a minute, then each time it has doubled", () => {
  const said = (seconds, { first, key = () => "", must = () => false } = {}) => {
    const due = rhythm(first);
    return Array.from({ length: seconds / 15 }, (_, i) => i * 15).filter((s) => due(s, key(s), must(s)));
  };
  assert.deepEqual(said(300), [0, 60, 120, 240], "five minutes: 4 lines");
  assert.deepEqual(said(1000), [0, 60, 120, 240, 480, 960]);
  assert.deepEqual(said(300, { first: 120 }), [0, 120, 240], "as long as the project lets the person hear nothing");
  assert.deepEqual(said(300, { key: (s) => s >= 90 }), [0, 60, 90, 180], "a change is said at once");
  assert.deepEqual(said(700, { must: (s) => s === 300 || s === 600 }), [0, 60, 120, 240, 300, 600], "what takes too long takes the place of the next line");
});

test("what a run on GitHub has to say changes with its jobs, not with the time", () => {
  const key = (jobs, now = at) => look({ name: "ci", status: "in_progress" }, jobs, now).key;
  const jobs = [job("a", "in_progress"), job("b", "queued")];
  assert.equal(key(jobs), key(jobs, at + 60_000));
  assert.notEqual(key(jobs), key([job("a", "completed", { conclusion: "failure" }), job("b", "queued")]));
  assert.notEqual(key(jobs), key([job("a", "in_progress"), job("b", "in_progress")]), "it got its machine");
});

test("while a wait goes on, the hook doesn't ask the agent for more messages", async (t) => {
  const p = setup(t);
  const transcript = join(p.base, "t.jsonl");
  writeFileSync(transcript, JSON.stringify({ type: "assistant", timestamp: "2026-01-01T10:00:00Z", message: { content: [{ type: "text", text: "Hello" }] } }));
  const asked = () => hook({ hook_event_name: "PostToolUse", transcript_path: transcript, cwd: p.root }, Date.parse("2026-01-01T10:02:00Z")) !== null;
  assert.equal(asked(), true);
  const going = p.start(p.root, "wait", "the phone", "--limit=0.05", "--", `test -e "${p.base}/there"`);
  try {
    await until(() => !asked()); // not for as long as the wait lives: that is until the file below is there
  } finally {
    writeFileSync(join(p.base, "there"), "");
    await going;
  }
  assert.equal(asked(), true, "it ended");
});
