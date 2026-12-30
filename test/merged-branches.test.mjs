import assert from "node:assert/strict";
import { test } from "node:test";
import { ok, refused, setup } from "./helpers.mjs";

const names = (p) => p.git(p.root, "for-each-ref", "--format=%(refname:short)", "refs/heads").split("\n");

test("merged branches go by themselves, and the person is asked about the others", (t) => {
  const p = setup(t, { flow: true });
  delete p.env.CI;
  const date = (days) => Object.assign(p.env, Object.fromEntries(["GIT_AUTHOR_DATE", "GIT_COMMITTER_DATE"].map((k) => [k, `${Math.floor(Date.now() / 1000) - days * 86400} +0000`])));
  date(20);
  const branch = (name, file) => {
    p.git(p.root, "switch", "-q", "-c", name, "main");
    if (file) p.commit(p.root, file, name);
    p.git(p.root, "switch", "-q", "main");
  };
  branch("feature/old", "old.txt");
  branch("strange", "strange.txt");
  branch("fix/again", "again.txt");
  p.commit(p.root, "other.txt", "x");
  p.git(p.root, "cherry-pick", "fix/again"); // its change is in main, its commit is not
  p.git(p.root, "commit", "-q", "--allow-empty", "-m", "since");
  p.git(p.root, "branch", "fix/merged", "main~1");
  p.git(p.root, "branch", "env/production", "main~1");
  date(0);
  p.git(p.root, "branch", "fix/today", "main~1");
  const r = p.w(p.root, "take", "fix/x");
  ok(r);
  assert.match(r.stderr, /Removed branches that were merged: fix\/again, fix\/merged\./);
  assert.match(r.stderr, /ask the person[\s\S]*- feature\/old: 1 commits not merged, nothing for 20 days\n- strange: not a name/);
  assert.deepEqual(names(p), ["env/production", "feature/old", "fix/today", "fix/x", "main", "strange"]);
  assert.doesNotMatch(p.w(p.lane("lane-1"), "give").stderr, /Branches to clean/, "once a day");
});

test("a branch is dropped only when the person chose it, and can come back", (t) => {
  const p = setup(t, { flow: true });
  p.git(p.root, "switch", "-q", "-c", "feature/old");
  p.commit(p.root, "old.txt", "feature/old");
  p.git(p.root, "switch", "-q", "main");
  p.git(p.root, "branch", "env/production");
  ok(p.w(p.root, "take", "fix/used"));
  refused(p.w(p.root, "branches", "drop", "feature/old", "fix/used"), /in use/);
  refused(p.w(p.root, "branches", "drop", "main"), /can't? ?be removed|not a branch/);
  refused(p.w(p.root, "branches", "drop", "env/production"), /not a branch/);
  assert.ok(names(p).includes("feature/old"), "nothing is removed when one can't be");
  const [, id] = /forklift rescue (\S+) <branch>/.exec(ok(p.w(p.root, "branches", "drop", "feature/old")));
  assert.ok(!names(p).includes("feature/old"));
  refused(p.w(p.root, "rescue", id, "back"), /not a name/);
  ok(p.w(p.root, "rescue", id, "feature/back"));
  assert.equal(p.git(p.root, "show", "feature/back:old.txt"), "feature/old");
});
