import assert from "node:assert/strict";
import { test } from "node:test";
import { ok, setup } from "./helpers.mjs";

const SAY = { run: 'echo "$FORKLIFT_LANE $FORKLIFT_BASE" >> "$LOG"' };
const FLOW = { flow: true, tasks: { say: SAY }, check: ["say"] };
const last = (p) => p.runs().trim().split("\n").at(-1);

/** A release that is open and has something that main lacks. */
function open(t, more) {
  const p = setup(t, { ...FLOW, ...more });
  ok(p.w(p.root, "release", "new", "1.0.0"));
  p.commit(p.root, "new.txt", "only in the release");
  return p;
}

test("a branch taken from a release is compared with it, in every command that runs the project's own", (t) => {
  const p = open(t);
  const dir = ok(p.w(p.root, "take", "feature/a"));
  for (const words of [["check"], ["run", "say"], ["queue", "--", "sh", "-c", SAY.run]]) {
    ok(p.w(dir, ...words));
    assert.equal(last(p), "lane-1 release/1.0.0", words[0]);
  }
  assert.match(ok(p.w(dir, "env")), /^export FORKLIFT_BASE=release\/1\.0\.0$/m);
  p.commit(dir, "a.txt", "a");
  ok(p.w(dir, "land", "--to=release/1.0.0"));
  assert.equal(last(p), "landing release/1.0.0");
});

test("a fix taken from main is compared with main, and one taken from a release with that, until it lands elsewhere", (t) => {
  const p = open(t);
  const fix = ok(p.w(p.root, "take", "fix/a"));
  ok(p.w(fix, "check"));
  assert.equal(last(p), "lane-1 main");
  const other = ok(p.w(p.root, "take", "fix/b", "--from=release/1.0.0"));
  ok(p.w(other, "check"));
  assert.equal(last(p), "lane-2 release/1.0.0");
  p.commit(other, "b.txt", "b");
  ok(p.w(other, "land", "--to=main"));
  assert.equal(last(p), "landing main", "where it goes");
  ok(p.w(p.root, "release", "sync"));
  assert.equal(last(p), "landing release/1.0.0");
});

test("a task that was put aside is compared with the branch it is closest to", (t) => {
  const p = open(t);
  const dir = ok(p.w(p.root, "take", "fix/a", "--from=release/1.0.0"));
  p.commit(dir, "a.txt", "a");
  ok(p.w(dir, "give", "--keep"));
  ok(p.w(p.root, "take", "fix/a"));
  ok(p.w(dir, "check"));
  assert.equal(last(p), "lane-1 release/1.0.0");
});

test("the main checkout is compared with the branch that is open there, and a full run with main", (t) => {
  const p = open(t);
  ok(p.w(p.root, "check"));
  assert.equal(last(p), "main release/1.0.0");
  ok(p.w(p.root, "full"));
  assert.equal(last(p), "full main");
});

test("what a task puts in the queue is compared as the task is, also while landing", (t) => {
  const p = open(t, { tasks: { say: { run: `"${process.execPath}" "$BIN" queue -- sh -c '${SAY.run}'`, queued: true } } });
  p.env.BIN = new URL("../bin/forklift.mjs", import.meta.url).pathname;
  const dir = ok(p.w(p.root, "take", "fix/a", "--from=release/1.0.0"));
  p.commit(dir, "a.txt", "a");
  ok(p.w(dir, "land", "--to=main"));
  assert.equal(last(p), "landing main");
});
