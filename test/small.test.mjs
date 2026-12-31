import assert from "node:assert/strict";
import { rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { rules } from "../src/guide.mjs";
import { hook } from "../src/hook.mjs";
import { ok, refused, setup } from "./helpers.mjs";

test("the worktree of a minor change has the short rules, until it is taken for another task", (t) => {
  const p = setup(t);
  const taken = p.w(p.root, "take", "a", "--small");
  const dir = ok({ ...taken, stderr: "" });
  assert.equal(taken.stdout, `${dir}\n`, "programs read the folder");
  assert.match(taken.stderr, /A minor change in this repository/, "an agent that is at work already gets them");
  const short = ok(p.w(dir, "rules"));
  assert.match(short, /^## A minor change/);
  assert.ok(short.length < ok(p.w(dir, "rules", "--all")).length / 3);
  assert.match(ok(p.w(p.root, "rules")), /^## Working with others/, "only there");
  assert.match(hook({ hook_event_name: "SessionStart", cwd: dir }).hookSpecificOutput.additionalContext, /A minor change/);
  ok(p.w(dir, "give"));
  assert.equal(ok(p.w(p.root, "take", "b")), dir);
  assert.match(ok(p.w(dir, "rules")), /^## Working with others/);
  assert.equal(ok(p.w(p.root, "take", "b", "--small")), dir, "said halfway");
  assert.match(ok(p.w(dir, "rules")), /^## A minor change/);
  refused(p.w(p.root, "take", "b"), /already open/);
});

test("the short rules keep what never changes", () => {
  for (const flow of [true, false]) {
    const text = rules({ flow }, true);
    for (const kept of [/`land` runs every check/, /repaired, never skipped/, /Never remove uncommitted work/, /forklift demo/, /`forklift done`/]) assert.match(text, kept);
    assert.equal(/before the person agrees/.test(text), flow);
    assert.match(rules({ flow }), /forklift take <branch> --small/);
  }
});

test("the hook asks a minor change for a sentence after minutes, not for a bar after seconds", (t) => {
  const p = setup(t);
  const transcript = join(p.base, "t.jsonl");
  writeFileSync(transcript, JSON.stringify({ type: "assistant", timestamp: "2026-01-01T10:00:00Z", message: { content: [{ type: "text", text: "Hello" }] } }));
  const after = (cwd, seconds) => hook({ hook_event_name: "PostToolUse", transcript_path: transcript, cwd }, Date.parse("2026-01-01T10:00:00Z") + seconds * 1000)?.hookSpecificOutput.additionalContext;
  const small = ok(p.w(p.root, "take", "a", "--small"));
  assert.equal(after(small, 170), undefined);
  assert.match(after(small, 190), /one sentence, without a progress bar/);
  assert.match(after(ok(p.w(p.root, "take", "b")), 40), /Write them a progress bar before the next action/);
  assert.match(after(p.root, 40), /Say in one line what you are doing/, "a question has no progress bar");
});

test("land checks a minor change like any other, and done leaves out the table of times", (t) => {
  const p = setup(t);
  const said = [];
  for (const more of [[], ["--small"]]) {
    const name = more.length > 0 ? "minor" : "other";
    const dir = ok(p.w(p.root, "take", name, ...more));
    p.commit(dir, "bad", "");
    const before = p.runs().split("run\n").length;
    refused(p.w(dir, "land"), /was not landed/);
    rmSync(join(dir, "bad"));
    p.commit(dir, `${name}.txt`, "x");
    const land = p.w(dir, "land");
    ok(land);
    said.push([p.runs().split("run\n").length - before, land.stdout.replaceAll(name, "x").replace(/[0-9a-f]{8}|\d+(\.\d+)? s/g, "n")]);
    ok(p.w(dir, "give"));
    const done = p.w(dir, "done");
    assert.match(done.stdout, /\*\*TASK COMPLETED\*\*/);
    assert.equal(/⏱ Duration/.test(done.stderr), more.length === 0);
  }
  assert.deepEqual(said[1], said[0]);
});
