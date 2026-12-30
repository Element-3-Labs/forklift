import assert from "node:assert/strict";
import { join } from "node:path";
import { test } from "node:test";
import { ok, setup } from "./helpers.mjs";

const names = (p) => p.git(p.root, "for-each-ref", "--format=%(refname:short)", "refs/heads").split("\n");

/** A project with a server. `land` merges a branch that is on it, after `before`; `there` names the branches it has. */
function served(t) {
  const p = setup(t, { flow: true });
  const server = p.server();
  const there = () => p.git(server, "for-each-ref", "--format=%(refname:lstrip=2)");
  const land = (name, before = () => {}) => {
    const dir = ok(p.w(p.root, "take", name));
    p.commit(dir, `${name.slice(4)}.txt`, name);
    p.git(dir, "push", "-q", "origin", name);
    before(dir);
    ok(p.w(dir, "land", "--to=main"));
    return ok(p.w(dir, "give"));
  };
  return { p, server, land, there };
}

test("a merged branch is removed on the server too", (t) => {
  const { p, server, land, there } = served(t);
  // What the server has was rewritten here before it was merged.
  assert.match(land("fix/a", (dir) => { p.commit(dir, "a.txt", "better"); p.git(dir, "reset", "-q", "--soft", "main"); p.git(dir, "commit", "-qm", "one"); }), /fix\/a is removed on origin too/);
  assert.equal(there(), "");

  // Removed there already, as a server does after a pull request.
  assert.doesNotMatch(land("fix/c", () => p.git(server, "branch", "-D", "fix/c")), /origin/);
  assert.equal(p.run(p.root, "git", "rev-parse", "--verify", "-q", "refs/remotes/origin/fix/c").status, 1);
});

test("a merged branch stays on the server when it has more there, or can't be reached", (t) => {
  const { p, server, land, there } = served(t);
  // Someone else pushed to it since.
  const other = join(p.base, "other");
  assert.match(land("fix/b", () => {
    p.git(p.base, "clone", "-q", "-b", "fix/b", server, other);
    p.commit(other, "more.txt", "x");
    p.git(other, "push", "-q");
  }), /fix\/b stays on origin: it has commits there that were not merged/);
  assert.equal(there(), "fix/b");

  assert.match(land("fix/d", () => p.git(p.root, "remote", "set-url", "origin", join(p.base, "gone"))), /is free\. fix\/d is still on origin \(.*git push origin --delete fix\/d/);
  assert.deepEqual(names(p), ["main"]);
});
