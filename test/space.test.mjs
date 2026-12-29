import assert from "node:assert/strict";
import { existsSync, mkdirSync, utimesSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { ok, refused, setup } from "./helpers.mjs";

/** A project on a disk that is too full, with an invented home folder. */
function full(t) {
  const p = setup(t, { keepFree: 1e9 });
  Object.assign(p.env, { HOME: join(p.base, "home"), CI: "" });
  p.fill = (...at) => {
    const dir = join(...at);
    mkdirSync(dir, { recursive: true });
    writeFileSync(join(dir, "large"), Buffer.alloc(60 << 20, 1));
    return dir;
  };
  p.crates = p.fill(p.env.HOME, ".cargo/registry/cache");
  return p;
}

test("when the disk runs low the person is asked, not too often, and nothing is removed before", (t) => {
  const p = full(t);
  const a = ok(p.w(p.root, "take", "a"));
  const build = p.fill(a, "build");
  const r = p.w(a, "give");
  assert.equal(ok(r), "lane-1 is free.");
  assert.equal(r.stderr, "", "asked at the first command already");
  const again = () => {
    p.run(p.root, "rm", "-f", join(p.root, ".git/forklift/space.json"));
    return p.w(p.root, "take", "b");
  };
  const b = again();
  assert.equal(ok(b), a, "the folder alone, for cd");
  assert.match(b.stderr, /Ask the person[\s\S]*forklift space/);
  assert.ok(existsSync(build));
  p.run(p.root, "rm", join(p.root, ".git/forklift/space.json"));
  ok(p.w(p.root, "space", "--later"));
  assert.doesNotMatch(p.w(a, "check").stderr, /Ask the person/);
});

test("only what was chosen is removed: first the project, then the disk", (t) => {
  const p = full(t);
  const [a, b] = ["a", "b"].map((n) => ok(p.w(p.root, "take", n)));
  const [free, used, main] = [p.fill(a, "build"), p.fill(b, "build"), p.fill(p.root, "build")];
  ok(p.w(a, "give"));
  const old = p.fill(p.env.FORKLIFT_CACHE, "other-1/results/make/old");
  const recent = p.fill(p.env.FORKLIFT_CACHE, "other-1/results/make/new");
  utimesSync(old, new Date(0), new Date(0));
  const list = ok(p.w(p.root, "space"));
  assert.match(list, /1\. In project\n[\s\S]*worktrees +0\.1 GB[\s\S]*2\. On the whole disk\n[\s\S]*cargo +0\.1 GB/);
  assert.match(list, /main +0\.1 GB/);
  assert.ok([free, used, main, old, p.crates].every(existsSync), "a list removes nothing");
  assert.match(ok(p.w(p.root, "clean", "worktrees")), /Emptied worktrees\.\n.*Still under .*whole disk/);
  assert.deepEqual([free, used, main, p.crates].map(existsSync), [false, true, true, true]);
  refused(p.w(p.root, "clean", "main", "photos"), /Nothing is called "photos"/);
  assert.ok(existsSync(main), "all or nothing when a name is wrong");
  ok(p.w(p.root, "clean", "main", "forklift"));
  assert.deepEqual([main, old, recent, join(p.root, "src.txt")].map(existsSync), [false, false, true, true]);
  // Someone's cargo may be at work on this computer: then it is kept, and said.
  const said = ok(p.w(p.root, "clean", "cargo"));
  assert.equal(existsSync(p.crates), /Kept cargo: cargo is at work/.test(said), said);
});
