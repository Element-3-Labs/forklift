import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { existsSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { ok, refused, setup, until } from "./helpers.mjs";

/** A worktree, and a way to have a shell of its own group stand in it, as the tool of an agent leaves one. */
function standing(t) {
  const p = setup(t);
  const dir = ok(p.w(p.root, "take", "a"));
  let n = 0;
  const shell = async (command) => {
    const started = join(p.base, `started-${n++}`);
    const c = spawn("sh", ["-c", `: > "${started}"; ${command}`], { cwd: dir, detached: true, stdio: ["pipe", "ignore", "ignore"] });
    t.after(() => {
      try {
        process.kill(-c.pid, "SIGKILL");
      } catch {} // ended already
    });
    await until(() => existsSync(started));
    return c;
  };
  return { p, dir, shell };
}

test("a shell that runs nothing doesn't keep a worktree, and goes on", async (t) => {
  const { p, dir, shell } = standing(t);
  const c = await shell("read line; exit 7");
  const r = p.w(dir, "give");
  assert.match(ok(r), /lane-1 is free/);
  assert.match(r.stderr, new RegExp(`sh \\(${c.pid}\\) only stands in lane-1 and runs nothing`));
  const code = new Promise((resolve) => c.on("exit", resolve));
  c.stdin.end("\n");
  assert.equal(await code, 7, "it was left alone");
});

test("a shell that is about to end is waited for", async (t) => {
  const { p, dir, shell } = standing(t);
  await shell("(cd / && exec sleep 1); true");
  const r = p.w(dir, "give");
  assert.match(ok(r), /lane-1 is free/);
  assert.doesNotMatch(r.stderr, /stands/);
});

test("a shell that runs something elsewhere still keeps its worktree", async (t) => {
  const { p, dir, shell } = standing(t);
  const c = await shell("(cd / && exec sleep 60); true");
  refused(p.w(dir, "give"), new RegExp(`Still running in lane-1: \\w*sh \\(${c.pid}\\)`));
});
