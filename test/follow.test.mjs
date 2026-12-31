import assert from "node:assert/strict";
import { mkdirSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { setTimeout as sleep } from "node:timers/promises";
import { hook } from "../src/hook.mjs";
import { ok, setup, until } from "./helpers.mjs";

test("follow gives a line for what runs, and ends with it", async (t) => {
  const p = setup(t);
  p.env.SLOW = "2";
  const going = p.start(p.root, "check");
  const r = await p.start(p.root, "follow");
  assert.equal(r.status, 0);
  assert.match(r.out, /^🦺 check: for \d+ s, time left not known: first run\n(🦺 check: .*\n)*🦺 check: ended\n$/, "not in bold, and no bar without a percentage");
  assert.equal((await going).status, 0);
});

test("follow also shows a landing that waits for its turn", async (t) => {
  const p = setup(t, { check: [] });
  const dir = ok(p.w(p.root, "take", "a"));
  p.commit(dir, "a.txt", "a");
  const turns = join(p.root, ".git", "forklift", "landing");
  mkdirSync(turns, { recursive: true });
  writeFileSync(join(turns, "0"), String(process.pid)); // this test has the turn
  const going = p.start(dir, "land");
  await until(() => /landing \(a\): waiting for its turn/.test(p.w(dir, "progress").stdout), going);
  const follow = p.start(dir, "follow");
  await until(() => readdirSync(join(p.root, ".git", "forklift", "progress")).some((f) => f.startsWith("follow-")), follow);
  await sleep(1000);
  rmSync(join(turns, "0"));
  assert.equal((await going).status, 0);
  assert.match((await follow).out, /^🦺 landing: waiting for its turn for \d+ s\n[\s\S]*🦺 landing: ended\n/);
});

test("follow also sees what installs a worktree, before the first task", async (t) => {
  const p = setup(t, { install: [{ when: ["src.txt"], run: "sleep 2" }] });
  const going = p.start(p.root, "full");
  const r = await p.start(p.root, "follow");
  assert.match(r.out, /^🦺 install: for \d+ s, [^\n]+\n[\s\S]*🦺 install: ended\n/);
  assert.equal((await going).status, 0);
});

const slow = 'echo "running 4 tests"; for i in 1 2 3; do echo "test t$i ... ok"; done; n=0; until test -e ../../go || test $n = 200; do n=$((n+1)); sleep 0.05; done; echo "test t4 ... ok"';

test("a command in the background can be followed from its worktree and from the main checkout", async (t) => {
  const p = setup(t, { tasks: { slow: { run: slow, heavy: true } }, check: ["slow"] });
  const dir = p.w(p.root, "take", "a").stdout.trim();
  const other = p.w(p.root, "take", "b").stdout.trim();
  const going = p.start(dir, "check");
  await until(() => /75%/.test(p.w(dir, "progress").stdout));
  assert.match(p.w(dir, "progress").stdout, /^🦺 █{15}░{5} {2}75% {2}slow \(a\) {2}\n3 of 4 tests/);
  assert.match(p.w(p.root, "status").stdout, / █{15}░{5} {2}75% {2}slow \(lane-1\) · 3 of 4 tests/);
  assert.equal(p.w(other, "progress").stdout, "Nothing runs here.\n");
  assert.match(p.w(dir, "done").stdout, /still running: slow/);
  writeFileSync(join(p.root, "go"), "");
  assert.equal((await going).status, 0);
  assert.equal(p.w(dir, "progress").stdout, "Nothing runs here.\n");
});

test("while follow shows what runs, the agent isn't asked to say it too", async (t) => {
  const p = setup(t, { tasks: { slow: { run: slow, heavy: true } }, check: ["slow"] });
  const dir = p.w(p.root, "take", "a").stdout.trim();
  const transcript = join(p.base, "t.jsonl");
  writeFileSync(transcript, `${JSON.stringify({ type: "assistant", timestamp: "2026-01-01T10:00:00Z", message: { content: [{ type: "text", text: "Hello" }] } })}\n`);
  const reminds = () => hook({ hook_event_name: "PostToolUse", transcript_path: transcript, cwd: dir }) !== null;
  const going = p.start(dir, "check");
  await until(() => /75%/.test(p.w(dir, "progress").stdout));
  assert.equal(reminds(), true);
  const follow = p.start(dir, "follow");
  await until(() => !reminds());
  writeFileSync(join(p.root, "go"), "");
  assert.match((await follow).out, /^🦺 █{15}░{5} {2}75% {2}slow\n3 of 4 tests/);
  assert.equal((await going).status, 0);
  assert.equal(reminds(), true, "once it ended");
});

test("a command that chooses its tests is not compared with its last run, and tells how far it is by its report", async (t) => {
  const go = 'n=0; until test -e ../../go || test $n = 400; do n=$((n+1)); sleep 0.05; done';
  const run = `if test -e second; then printf 'run\\ta\\nrun\\tb\\npassed\\ta\\t60\\n' >> "$FORKLIFT_REPORT"; ${go}; else printf 'passed\\ta\\t60\\npassed\\tb\\t180\\n' >> "$FORKLIFT_REPORT"; sleep 11; fi`;
  const p = setup(t, { tasks: { "test:related": { run } }, check: ["test:related"] });
  const dir = ok(p.w(p.root, "take", "a"));
  ok(p.w(dir, "check"));
  p.commit(dir, "second", "");
  const going = p.start(dir, "check");
  const said = await until(() => /of 2 tests/.test(p.w(dir, "progress").stdout) && p.w(dir, "progress").stdout, going);
  assert.match(said, / 25% {2}test:related \(a\) {2}\n1 of 2 tests · about 3 min left/);
  writeFileSync(join(p.root, "go"), "");
  assert.doesNotMatch((await going).out, /last time/);
});
