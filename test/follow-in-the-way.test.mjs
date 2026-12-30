import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { existsSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { ok, refused, setup, until } from "./helpers.mjs";

test("a worktree is given back while forklift follow looks at it, but not while something else runs there", async (t) => {
  const p = setup(t);
  const dir = ok(p.w(p.root, "take", "a"));
  // One that never ends by itself, started from a shell as agents do.
  const follower = join(p.base, "forklift.mjs");
  writeFileSync(follower, 'import { writeFileSync } from "node:fs";\nwriteFileSync(process.env.STARTED, "");\nsetInterval(() => {}, 1000);\n');
  const started = join(p.base, "started");
  const inside = (command) => {
    const c = spawn("sh", ["-c", command], { cwd: dir, detached: true, stdio: "ignore", env: { ...p.env, STARTED: started } });
    const gone = new Promise((r) => c.on("exit", r));
    const stop = () => {
      try {
        process.kill(-c.pid);
      } catch {} // ended already
      return gone;
    };
    t.after(stop);
    return stop;
  };
  inside(`"${process.execPath}" "${follower}" follow; true`);
  await until(() => existsSync(started));
  const stop = inside("exec sleep 60");
  refused(p.w(dir, "give"), /Still running in lane-1: sleep \(\d+\)\. Stop/);
  await stop();
  assert.match(ok(p.w(dir, "give")), /lane-1 is free/);
});
