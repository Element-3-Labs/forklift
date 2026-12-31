import assert from "node:assert/strict";
import { existsSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { hook } from "../src/hook.mjs";
import { ok, setup, until } from "./helpers.mjs";

const HELD = { worktrees: 3, tasks: { check: { run: 'echo run >> "$LOG"; while test -e "$(dirname "$LOG")/hold"; do sleep 0.05; done; test ! -e bad' } } };
const told = (dir, more = {}) => hook({ hook_event_name: "PostToolUse", cwd: dir, ...more })?.hookSpecificOutput.additionalContext;

test("who has to wait hears who merges, and what came in before its own checks", async (t) => {
  const p = setup(t, HELD);
  const [a, b] = ["a", "b"].map((n) => ok(p.w(p.root, "take", n)));
  p.commit(a, "src.txt", "one\nfrom a");
  p.commit(b, "b.txt", "b");
  writeFileSync(join(p.base, "hold"), "");
  const first = p.start(a, "land");
  await until(() => p.runs().includes("run"), first);
  const second = p.start(b, "land");
  await until(() => /^landing {2}under way: a into main, for \d+ s, 1 waiting: b$/m.test(p.w(p.root, "status").stdout), Promise.race([first, second]));
  rmSync(join(p.base, "hold"));
  const [, r] = await Promise.all([first, second]);
  assert.equal(r.status, 0, r.out);
  assert.match(r.out, /Being merged now: a into main, for \d+ s\. Waiting for the turn/);
  assert.match(r.out, /main got 1 commit that this branch didn't have: src\.txt\. None in the same files\. Checking on top/);
  assert.match(p.w(p.root, "status").stdout, /^landing {2}free, 0 waiting$/m);
});

test("a task that changes the same files hears of a merge once, and others don't", (t) => {
  const p = setup(t, { worktrees: 3 });
  const [a, b, c] = ["a", "b", "c"].map((n) => ok(p.w(p.root, "take", n)));
  p.commit(a, "src.txt", "from a");
  writeFileSync(join(b, "src.txt"), "not committed");
  p.commit(c, "c.txt", "c");
  const r = p.w(a, "land");
  ok(r);
  assert.match(r.stdout, /Told b: the same files changed there/);
  assert.equal(told(a), undefined);
  assert.equal(told(c), undefined);
  assert.equal(told(b, { agent_id: "x" }), undefined, "kept for the agent that has the task");
  assert.match(told(b), /^a was just merged into main, and changes files that you change too: src\.txt\.\n.*git rebase main/);
  assert.equal(told(b), undefined, "once");
});

test("without hooks, check says it; not to who has it already, nor to the next task there", (t) => {
  const p = setup(t, { worktrees: 2 });
  const [a, b] = ["a", "b"].map((n) => ok(p.w(p.root, "take", n)));
  const land = (text) => {
    p.commit(a, "src.txt", text);
    assert.match(ok(p.w(a, "land")) && p.w(a, "status").stdout, /landing/);
  };
  p.commit(b, "src.txt", "b");
  land("1");
  assert.match(p.w(b, "check").stderr, /a was just merged into main/);
  assert.doesNotMatch(p.w(b, "check").stderr, /just merged/);
  land("2");
  p.git(b, "reset", "-q", "--hard", "main");
  assert.equal(told(b), undefined, "has it already");
  p.commit(b, "src.txt", "b again");
  land("3");
  ok(p.w(b, "give", "--keep"));
  const next = ok(p.w(p.root, "take", "other"));
  assert.equal(next, b);
  assert.equal(told(next), undefined);
  assert.equal(existsSync(join(next, "bad")), false);
});
