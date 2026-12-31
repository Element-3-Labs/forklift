import assert from "node:assert/strict";
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { ok, refused, setup } from "./helpers.mjs";

const some = { run: 'echo "some [$FORKLIFT_FAILED]" >> "$LOG"' };

test("the tasks that only the full run has are refused in the worktree of a task", (t) => {
  const p = setup(t, { tasks: { some, all: { run: 'echo all >> "$LOG"' } }, check: ["some"], full: ["some", "all"] });
  const dir = ok(p.w(p.root, "take", "a"));
  refused(p.w(dir, "run", "all"), /all is only for the full run.*forklift check/);
  refused(p.w(dir, "queue", "--", 'echo all >> "$LOG"'), /only for the full run/);
  ok(p.w(dir, "run", "some"));
  ok(p.w(p.root, "full"));
  assert.equal(p.runs(), "some []\nsome []\nall\n");
});

test("the tests that failed in the full run are given to each task, until their repair lands", (t) => {
  // As `node --test` prints them.
  const all = { run: 'if test -e bad; then echo "✖ it adds up (1.5ms)"; exit 1; fi; echo "✔ it adds up (1.5ms)"' };
  const p = setup(t, { tasks: { some: { ...some, inputs: ["."] }, all }, check: ["some"], full: ["all"] });
  const dir = ok(p.w(p.root, "take", "a"));
  ok(p.w(dir, "check"));
  p.commit(p.root, "bad", "");
  assert.equal(p.w(p.root, "full").status, 1);
  ok(p.w(dir, "check"));
  p.commit(dir, "other.txt", "x");
  refused(p.w(dir, "land"), /These failed[\s\S]*it adds up/);
  p.git(dir, "rebase", "-q", "main");
  p.git(dir, "rm", "-q", "bad");
  p.git(dir, "commit", "-qm", "repair");
  assert.match(ok(p.w(dir, "land", "--fix")), /counts as repaired: other tasks land there again\.$/m);
  p.commit(dir, "more.txt", "x");
  ok(p.w(dir, "check"));
  assert.equal(p.runs(), "some []\nsome [it adds up]\nsome [it adds up]\nsome []\n");
});

test("landing doesn't run again what passed in the worktree on the same files", (t) => {
  const p = setup(t, { tasks: { lint: { run: 'echo lint >> "$LOG"', inputs: ["."] } }, check: ["lint"] });
  const dir = ok(p.w(p.root, "take", "a"));
  p.commit(dir, "a.txt", "a");
  ok(p.w(dir, "check"));
  assert.match(ok(p.w(dir, "land")), /lint already passed/);
  assert.equal(p.runs(), "lint\n");
});

test("a check says which of its failures the last full run had already", (t) => {
  const all = { run: 'for f in bad worse; do test -e $f && echo "✖ $f (1.5ms)"; done; test ! -e bad && test ! -e worse' };
  const p = setup(t, { tasks: { some: all, all, types: { run: "test ! -e untyped" } }, check: ["some", "types"], full: ["all", "types"] });
  const dir = ok(p.w(p.root, "take", "a"));
  const known = /failed in the last full run of main too/;
  p.commit(dir, "worse", "");
  assert.doesNotMatch(p.w(dir, "check").stderr, known, "nothing failed there yet");
  p.commit(p.root, "bad", "");
  assert.equal(p.w(p.root, "full").status, 1);
  assert.doesNotMatch(p.w(dir, "check").stderr, known, "it fails for what this branch did");
  p.git(dir, "rebase", "-q", "main");
  const both = p.w(dir, "check").stderr;
  assert.match(both, /failed in the last full run of main too \([0-9a-f]{8}\)[^\n]*\n {2}bad\n/);
  assert.match(both, /Only here:\n {2}worse/);
  assert.match(both, /land --fix|--fix/);
  p.git(dir, "rm", "-q", "worse");
  p.git(dir, "commit", "-qm", "less");
  assert.doesNotMatch(p.w(dir, "check").stderr, /Only here/);
  // A task that names no test is known by its own name.
  p.git(p.root, "rm", "-q", "bad");
  p.commit(p.root, "untyped", "");
  assert.equal(p.w(p.root, "full").status, 1);
  p.git(dir, "rebase", "-q", "main");
  assert.match(p.w(dir, "check").stderr, /too \([0-9a-f]{8}\)[^\n]*\n {2}types\n/);
});

test("doctor names a check that runs a long suite whole", (t) => {
  const p = setup(t);
  const about = () => p.w(p.root, "doctor").stdout.match(/. The worktrees only run.*(\n {4}.*)?/)[0];
  assert.match(about(), /^✓/);
  const took = (seconds) => {
    const file = join(p.root, ".git/forklift/times/check.json");
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(file, JSON.stringify({ seconds, tests: 80 }));
  };
  took(5);
  assert.match(about(), /^✓/, "seconds are fine");
  took(120);
  assert.match(about(), /^✗[\s\S]*check runs every test/);
});
