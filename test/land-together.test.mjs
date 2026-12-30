import assert from "node:assert/strict";
import { existsSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { ok, refused, setup, until } from "./helpers.mjs";

const HELD = { worktrees: 3, tasks: { check: { run: 'echo run >> "$LOG"; ls | tr "\\n" " " >> "$LOG"; while test -e "$(dirname "$LOG")/hold"; do sleep 0.05; done; test ! -e bad' } } };

/** Three branches, landed while the turn is taken: they are all waiting when it is given. */
async function landing(p, files) {
  const dirs = files.map(([branch, file]) => {
    const dir = ok(p.w(p.root, "take", branch));
    p.commit(dir, file, branch);
    return dir;
  });
  writeFileSync(join(p.base, "hold"), "");
  const first = p.start(dirs[0], "land");
  await until(() => p.runs().includes("run"), first);
  const others = dirs.slice(1).map((d) => p.start(d, "land"));
  await until(() => new RegExp(`, ${others.length} waiting`).test(p.w(p.root, "status").stdout.match(/^landing.*/m)[0]), Promise.race([first, ...others]));
  rmSync(join(p.base, "hold"));
  return { dirs, all: await Promise.all([first, ...others]) };
}

test("branches that wait land together, checked once", async (t) => {
  const p = setup(t, HELD);
  const { dirs, all } = await landing(p, [["a", "a.txt"], ["b", "b.txt"], ["c", "c.txt"]]);
  assert.deepEqual(all.map((r) => r.status), [0, 0, 0], all.map((r) => r.out).join());
  assert.equal(p.runs().match(/run/g).length, 2, "one for the first, one for the two that waited");
  assert.match(p.runs(), /a\.txt b\.txt c\.txt/);
  assert.equal(p.git(p.root, "rev-list", "--count", "main"), "4");
  for (const d of dirs) ok(p.w(d, "give"));
  assert.match(p.w(p.root, "stats").stdout, /Landed: 3 \(2 together with others\), refused: 0/);
});

test("when one of those that land together fails, only that one is refused", async (t) => {
  const p = setup(t, HELD);
  const { all } = await landing(p, [["a", "a.txt"], ["b", "bad"], ["c", "c.txt"]]);
  assert.deepEqual(all.map((r) => r.status), [0, 1, 0], all.map((r) => r.out).join());
  assert.match(all[1].out, /b was not landed/);
  assert.deepEqual([existsSync(join(p.root, "c.txt")), existsSync(join(p.root, "bad"))], [true, false]);
});

test("a branch that main's checkout stands in the way of doesn't stop those it waits with", async (t) => {
  const p = setup(t, HELD);
  writeFileSync(join(p.root, "b.txt"), "never added");
  const { all } = await landing(p, [["a", "a.txt"], ["b", "b.txt"], ["c", "c.txt"]]);
  assert.deepEqual(all.map((r) => r.status), [0, 1, 0], all.map((r) => r.out).join());
  assert.match(all[1].out, /Not checked yet: [\s\S]*b\.txt/);
});
