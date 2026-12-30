import assert from "node:assert/strict";
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { ok, refused, setup } from "./helpers.mjs";

/** A project that never used forklift, with a build, installed packages and an own `.env`. */
function old(t) {
  const p = setup(t);
  rmSync(join(p.root, "forklift.json"));
  writeFileSync(join(p.root, ".gitignore"), "node_modules\n.nuxt\n.env\n");
  writeFileSync(join(p.root, "package.json"), JSON.stringify({ devDependencies: { nuxt: "4" } }));
  p.commit(p.root, "package-lock.json", "{}");
  for (const d of ["node_modules", ".nuxt"]) {
    mkdirSync(join(p.root, d));
    writeFileSync(join(p.root, d, "x"), "x");
  }
  writeFileSync(join(p.root, ".env"), "KEY=1");
  p.add = (name, ...how) => {
    const dir = join(p.base, name);
    p.git(p.root, "worktree", "add", "-q", ...how, dir);
    return dir;
  };
  p.branches = () => p.git(p.root, "for-each-ref", "--format=%(refname:short)", "refs/heads").split("\n");
  return p;
}

test("the first init leaves a clean project, and loses no work", (t) => {
  const p = old(t);
  const merged = p.add("merged", "-b", "merged");
  const idea = p.add("idea", "-b", "idea");
  p.commit(idea, "idea.txt", "committed");
  writeFileSync(join(idea, "more.txt"), "not committed");
  writeFileSync(join(idea, ".env"), "KEY=1"); // the same as in the main checkout
  mkdirSync(join(idea, "node_modules"));
  const loose = p.add("loose", "--detach");
  p.commit(loose, "loose.txt", "on no branch");
  mkdirSync(join(p.root, ".worktrees/lane-1"), { recursive: true }); // empty, and in the way
  mkdirSync(join(p.base, "cache"));
  const said = ok(p.w(p.root, "init"));
  assert.deepEqual([merged, idea, loose, join(p.root, ".worktrees/lane-1")].map(existsSync), [false, false, false, false], said);
  assert.deepEqual(p.branches(), ["idea", "main"]);
  assert.deepEqual([".nuxt", "node_modules/x", ".env"].map((f) => existsSync(join(p.root, f))), [false, true, true]);
  assert.doesNotMatch(said, /Kept/);
  const ids = [...said.matchAll(/forklift rescue (\S+) <branch>/g)].map((m) => m[1]);
  assert.equal(ids.length, 2);
  ids.forEach((id, i) => ok(p.w(p.root, "rescue", id, `fix/back-${i}`)));
  const files = ids.map((_, i) => p.git(p.root, "ls-tree", "--name-only", `fix/back-${i}`)).join("\n");
  for (const f of ["idea.txt", "more.txt", "loose.txt"]) assert.ok(files.includes(f), f);
  assert.match(p.w(p.root, "doctor").stdout, /✓ No worktree is left from before/);
});

test("init keeps, and names, what can't be saved or is in use", (t) => {
  const p = old(t);
  const secret = p.add("secret", "-b", "secret");
  writeFileSync(join(secret, ".env"), "KEY=2");
  const locked = p.add("locked", "-b", "locked");
  p.git(p.root, "worktree", "lock", locked);
  const here = p.add("here", "-b", "here");
  mkdirSync(join(p.root, ".worktrees/unknown"), { recursive: true });
  writeFileSync(join(p.root, ".worktrees/unknown/work.txt"), "x");
  const said = ok(p.w(here, "init"));
  for (const about of [/- secret: [\s\S]*\.env/, /- locked: it is locked/, /- here: you are in it/, /- \.worktrees\/unknown: git doesn't know/]) assert.match(said, about);
  assert.equal(readFileSync(join(secret, ".env"), "utf8"), "KEY=2");
  assert.ok([locked, here, join(p.root, ".worktrees/unknown/work.txt")].every(existsSync));
});

test("a project that is set up is only cleaned when asked, and never under a task", (t) => {
  const p = setup(t);
  const task = ok(p.w(p.root, "take", "a"));
  ok(p.w(p.root, "take", "b"));
  ok(p.w(p.lane("lane-2"), "run", "make"));
  ok(p.w(p.lane("lane-2"), "give"));
  mkdirSync(join(p.root, "build"));
  const other = join(p.base, "other");
  p.git(p.root, "worktree", "add", "-q", "--detach", other);
  assert.match(p.w(p.root, "doctor").stdout, /✗ No worktree is left from before/);
  ok(p.w(p.root, "init"));
  assert.ok([other, p.lane("lane-2"), join(p.root, "build")].every(existsSync));
  assert.match(ok(p.w(p.root, "init", "--clean")), /results that forklift kept[\s\S]*- lane-1: a is in progress there/);
  assert.deepEqual([task, other, p.lane("lane-2"), join(p.root, "build")].map(existsSync), [true, false, false, false]);
  ok(p.w(p.root, "take", "c"));
});

test("init --keep leaves everything", (t) => {
  const p = old(t);
  const dir = p.add("mine", "-b", "mine");
  ok(p.w(p.root, "init", "--keep"));
  assert.ok([dir, join(p.root, ".nuxt/x")].every(existsSync));
  refused(p.w(p.root, "init", "--all"), /not an option/);
});
