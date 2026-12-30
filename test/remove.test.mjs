import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { ok, refused, setup } from "./helpers.mjs";

test("a removed worktree leaves nothing behind that can't be brought back", (t) => {
  const p = setup(t);
  // One that forklift didn't make, with work of every kind.
  const dir = join(p.base, "by-hand");
  p.git(p.root, "worktree", "add", "-q", "-b", "idea", dir);
  p.commit(dir, "done.txt", "committed");
  writeFileSync(join(dir, "src.txt"), "changed");
  mkdirSync(join(dir, "new"));
  writeFileSync(join(dir, "new/file.txt"), "never added");
  mkdirSync(join(dir, "build"));
  writeFileSync(join(dir, ".git-ignored"), "");
  const r = ok(p.w(p.root, "remove", "by-hand"));
  assert.equal(existsSync(dir), false);
  const id = r.match(/forklift rescue (\S+) <branch>/)[1];
  assert.match(ok(p.w(p.root, "rescue")), new RegExp(`${id} .*3 files`));
  assert.match(p.w(p.root, "status").stdout, /saved +1 pieces/);
  ok(p.w(p.root, "rescue", id, "again"));
  const back = ok(p.w(p.root, "take", "again"));
  assert.deepEqual(["done.txt", "src.txt", "new/file.txt"].map((f) => readFileSync(join(back, f), "utf8")), ["committed", "changed", "never added"]);
  refused(p.w(p.root, "rescue", id, "again"), /exists already/);
  ok(p.w(p.root, "rescue", id, "--drop"));
  assert.equal(ok(p.w(p.root, "rescue")), "Nothing is saved.");
});

test("files that git ignores are named before they are removed", (t) => {
  const p = setup(t);
  writeFileSync(join(p.root, ".gitignore"), ".worktrees\nbuild\nout\n.env\n");
  p.git(p.root, "commit", "-qam", "ignore");
  const dir = ok(p.w(p.root, "take", "a"));
  mkdirSync(join(dir, "build"));
  writeFileSync(join(dir, "build/x"), "");
  ok(p.w(p.root, "clean")); // nothing: it is in use
  writeFileSync(join(dir, ".env"), "KEY=1");
  refused(p.w(p.root, "remove", "lane-1"), /can't be saved:\n {2}\.env\n/);
  assert.equal(existsSync(join(dir, ".env")), true);
  ok(p.w(p.root, "remove", "lane-1", "--ignored"));
  refused(p.w(p.root, "remove", "project"), /main checkout/);
  assert.match(p.w(p.root, "status").stdout, /lane-1 +not made yet/);
});

test("programs left from a removed worktree are shown, and stopped when asked", async (t) => {
  const p = setup(t);
  const dir = join(p.root, ".worktrees", "old");
  p.git(p.root, "worktree", "add", "-q", "--detach", dir);
  const c = spawn("sleep", ["60"], { cwd: dir, detached: true, stdio: "ignore" });
  t.after(() => c.kill());
  const gone = new Promise((r) => c.on("exit", r));
  refused(p.w(p.root, "remove", "old"), /Still running in old: sleep/);
  p.git(p.root, "worktree", "remove", "--force", dir);
  assert.match(p.w(p.root, "status").stdout, /left +sleep \(\d+\) for \S+, from old, which is gone/);
  assert.match(ok(p.w(p.root, "clean", "--programs")), /Stopped sleep 60/);
  await gone;
  assert.match(ok(p.w(p.root, "clean", "--programs")), /No program is left/);
});
