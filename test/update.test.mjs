import assert from "node:assert/strict";
import { existsSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { ok, setup } from "./helpers.mjs";

/** A project whose rules are of an earlier version, in the same list of projects as `other`. */
function old(t, other) {
  const p = setup(t);
  if (other) p.env.FORKLIFT_CACHE = other.env.FORKLIFT_CACHE;
  ok(p.w(p.root, "init"));
  p.rules = () => readFileSync(join(p.root, "AGENTS.md"), "utf8");
  p.now = p.rules();
  p.commit(p.root, "AGENTS.md", `# Mine\n\n${p.now.replace("never by hand", "as you like")}`);
  ok(p.w(p.root, "status"));
  return p;
}

test("update refreshes every project that uses forklift, and commits only its own files", (t) => {
  const a = old(t);
  const b = old(t, a);
  const c = old(t, a);
  assert.match(a.w(a.root, "status").stdout, /update +AGENTS\.md not of this version/);
  assert.match(a.w(a.root, "doctor").stdout, /✗ The rules and hooks are those of this version[\s\S]*?refreshes AGENTS\.md/);
  writeFileSync(join(a.root, "src.txt"), "work");
  a.git(a.root, "add", "src.txt");
  writeFileSync(join(b.root, "AGENTS.md"), `${b.rules()}\nNot committed.\n`);
  c.git(c.root, "switch", "-q", "-c", "other");
  const r = a.w(a.base, "update", "--commit");
  assert.equal(r.status, 1, "something is left to do");
  for (const l of [/refreshed AGENTS\.md, and committed/, /NOT COMMITTED: AGENTS\.md had changes already/, /LEFT ALONE: its main checkout is on other/]) assert.match(r.stdout, l);
  assert.equal(a.rules(), `# Mine\n\n${a.now}`);
  assert.equal(a.git(a.root, "show", "--name-only", "--format=%s"), "chore: update forklift\n\nAGENTS.md");
  assert.equal(a.git(a.root, "status", "--porcelain"), "M  src.txt");
  assert.match(b.rules(), /never by hand[\s\S]*Not committed\./);
  assert.match(c.rules(), /as you like/);
  assert.doesNotMatch(a.w(a.root, "status").stdout, /^update/m);
  assert.match(a.w(a.root, "doctor").stdout, /✓ The rules and hooks are those of this version/);
});

test("update of a folder: the projects inside, without committing", (t) => {
  const p = old(t);
  const gone = old(t, p);
  rmSync(gone.root, { recursive: true });
  const before = p.git(p.root, "rev-parse", "HEAD");
  assert.match(ok(p.w(p.base, "update", p.base)), /^project: refreshed AGENTS\.md: look at it and commit it$/);
  assert.equal(p.git(p.root, "rev-parse", "HEAD"), before);
  assert.equal(ok(p.w(p.base, "update")), "project: up to date", "one that is gone is forgotten");
  assert.equal(p.w(p.base, "update", join(p.base, "none")).status, 1);
  assert.ok(existsSync(join(p.root, "forklift.json")));
});
