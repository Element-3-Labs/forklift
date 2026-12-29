import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { existsSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { next } from "../src/queue.mjs";
import { BIN, ok, refused, setup } from "./helpers.mjs";

const slow = 'echo "running 4 tests"; for i in 1 2 3; do echo "test t$i ... ok"; done; n=0; until test -e ../../go || test $n = 200; do n=$((n+1)); sleep 0.05; done; echo "test t4 ... ok"';
const until = async (what) => {
  for (let i = 0; i < 200; i++) {
    const r = what();
    if (r) return r;
    await new Promise((r) => setTimeout(r, 50));
  }
  assert.fail("waited for nothing");
};

test("a command in the background can be followed from its worktree and from the main checkout", async (t) => {
  const p = setup(t, { tasks: { slow: { run: slow, heavy: true } }, check: ["slow"] });
  const dir = p.w(p.root, "take", "a").stdout.trim();
  const other = p.w(p.root, "take", "b").stdout.trim();
  const going = p.start(dir, "check");
  await until(() => /75%/.test(p.w(dir, "progress").stdout));
  assert.match(p.w(dir, "progress").stdout, /^\*\*PROGRESS 75%\*\* - slow: 3 of 4 tests/);
  assert.match(p.w(p.root, "status").stdout, /lane-1: PROGRESS 75% - slow/);
  assert.equal(p.w(other, "progress").stdout, "Nothing runs here.\n");
  assert.match(p.w(dir, "done").stdout, /still running: slow/);
  writeFileSync(join(p.root, "go"), "");
  assert.equal((await going).status, 0);
  assert.equal(p.w(dir, "progress").stdout, "Nothing runs here.\n");
});

test("the steps of a task are kept until the next one", (t) => {
  const p = setup(t);
  const dir = p.w(p.root, "take", "a").stdout.trim();
  refused(p.w(dir, "step"), /forklift steps/);
  assert.equal(p.w(dir, "steps", "Read", "Write").stdout, "**OVERALL 0%** - step 1 of 2: Read\n");
  assert.equal(p.w(dir, "step", "50%").stdout, "**OVERALL 25%** - step 1 of 2: Read\n");
  refused(p.w(dir, "step", "lots"), /not a percentage/);
  assert.equal(p.w(dir, "step").stdout, "**OVERALL 50%** - step 2 of 2: Write\n");
  refused(p.w(dir, "step"), /last step.*forklift done/);
  assert.match(p.w(p.root, "status").stdout, /lane-1 +a, .*50%, step 2 of 2: Write/);
  ok(p.w(dir, "give"));
  assert.equal(p.w(p.root, "take", "b").stdout.trim(), dir);
  refused(p.w(dir, "step"), /No steps here yet/);
});

test("a task is only done when nothing would be lost", (t) => {
  const p = setup(t);
  const dir = p.w(p.root, "take", "a").stdout.trim();
  const said = () => p.w(dir, "done");
  ok(p.w(dir, "steps", "Write", "Land"));
  writeFileSync(join(dir, "new.txt"), "x");
  assert.match(said().stdout, /not committed:\n\?\? new\.txt/);
  assert.doesNotMatch(said().stdout, /TASK COMPLETED|WAITING/);
  p.commit(dir, "new.txt", "x");
  assert.match(said().stdout, /1 commits of a are not in main[\s\S]*\*\*WAITING FOR MERGE\*\*/);
  ok(p.w(dir, "land"));
  assert.match(said().stdout, /a still has its worktree: forklift give/);
  ok(p.w(dir, "give"));
  assert.match(said().stdout, /steps not done: Write, Land/);
  ok(p.w(dir, "step"));
  const end = said();
  ok(end);
  assert.equal(end.stdout, "**MERGED SUCCESSFULLY**\n**TASK COMPLETED**\n");

  const b = p.w(p.root, "take", "b").stdout.trim();
  p.commit(b, "b.txt", "x");
  ok(p.w(b, "give", "--keep"));
  assert.match(p.w(b, "done").stdout, /b was given back without being merged[\s\S]*WAITING/);
  // Others may work in the main checkout: their files are shown, not held against anyone.
  writeFileSync(join(p.root, "theirs.txt"), "x");
  const main = p.w(p.root, "done");
  ok(main);
  assert.match(main.stdout, /yours:\n\?\? theirs\.txt\n\n\*\*TASK COMPLETED\*\*/);
});

test("a script takes a place in the queue, and gives it back however it ends", async (t) => {
  const p = setup(t, { places: 1 });
  const busy = `n=$(cat "$LOG.n" 2>/dev/null || echo 0); echo $((n+1)) > "$LOG.n"; test "$n" = 0 || echo together >> "$LOG"; sleep 0.3; echo 0 > "$LOG.n"`;
  const all = await Promise.all([1, 2, 3].map(() => p.start(p.root, "queue", "--name=x", "--", "sh", "-c", busy)));
  assert.deepEqual(all.map((r) => r.status), [0, 0, 0]);
  assert.doesNotMatch(p.runs(), /together/);
  assert.equal(p.w(p.root, "queue", "--", "sh", "-c", "exit 7").status, 7);
  const inside = p.w(p.root, "queue", "--", process.execPath, BIN, "queue", "--", "echo", "inside");
  assert.match(inside.stdout, /inside/, "never waits for itself");
  refused(p.w(p.root, "queue", "echo"), /forklift queue \[/);

  const c = spawn(process.execPath, [BIN, "queue", "--", "sleep", "3"], { cwd: p.root, env: p.env, stdio: "ignore" });
  await until(() => /1 of 1 places/.test(p.w(p.root, "status").stdout));
  await new Promise((r) => {
    c.on("exit", r);
    c.kill("SIGKILL");
  });
  ok(p.w(p.root, "queue", "--", "true"));
});

test("clean --all removes the worktrees that nobody uses, and only those", (t) => {
  const p = setup(t);
  const a = p.w(p.root, "take", "a").stdout.trim();
  const b = p.w(p.root, "take", "b").stdout.trim();
  ok(p.w(p.root, "full"));
  ok(p.w(b, "give"));
  const r = p.w(p.root, "clean", "--all");
  assert.match(r.stdout, /Removed: lane-2, full\.[\s\S]*Kept lane-1: a is in progress there/);
  assert.deepEqual([existsSync(a), existsSync(b)], [true, false]);
  assert.match(p.w(p.root, "status").stdout, /full +passed on/);
  writeFileSync(join(a, "work.txt"), "x");
  p.commit(a, "work.txt", "x");
  ok(p.w(a, "give", "--keep"));
  writeFileSync(join(a, "left.txt"), "x");
  assert.match(p.w(p.root, "clean", "--all").stdout, /Kept lane-1: it has uncommitted work/);
  rmSync(join(a, "left.txt"));
  assert.match(p.w(p.root, "clean", "--all").stdout, /Removed: lane-1/);
  assert.equal(p.git(p.root, "rev-list", "--count", "main..a"), "1", "the branch keeps its work");
  ok(p.w(p.root, "take", "a"));
});
