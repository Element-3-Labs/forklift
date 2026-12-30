import assert from "node:assert/strict";
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { hook } from "../src/hook.mjs";
import { ok, refused, setup } from "./helpers.mjs";

const at = (p, b) => p.git(p.root, "rev-parse", b);

test("deploy puts main on the env branch of the server, and nothing else", (t) => {
  const p = setup(t, { flow: true });
  refused(p.w(p.root, "deploy", "production"), /no server/);
  const server = join(p.base, "server.git");
  p.git(p.base, "init", "-q", "--bare", server);
  p.git(p.root, "remote", "add", "origin", server);
  const there = () => p.git(server, "for-each-ref", "--format=%(refname:lstrip=2) %(objectname)");
  refused(p.w(p.root, "deploy", "production"), /not the same on origin/);
  p.git(p.root, "push", "-q", "origin", "main");
  const first = at(p, "main");
  ok(p.w(p.root, "deploy", "production"));
  assert.equal(there(), `env/production ${first}\nmain ${first}`);
  // Someone put a commit there that main doesn't have.
  const other = join(p.base, "other");
  p.git(p.base, "clone", "-q", "-b", "env/production", server, other);
  p.commit(other, "hot.txt", "x");
  p.git(other, "push", "-q");
  p.commit(p.root, "next.txt", "x");
  refused(p.w(p.root, "deploy", "production"), /not the same on origin/);
  p.git(p.root, "push", "-q", "origin", "main");
  refused(p.w(p.root, "deploy", "production"), /would lose them:\n\w+ hot\.txt/);
  ok(p.w(p.root, "deploy", "env/production", "--force"));
  assert.equal(there(), `env/production ${at(p, "main")}\nmain ${at(p, "main")}`);
  assert.match(ok(p.w(p.root, "deploy", "production")), /nothing to deploy/);
});

test("a session that starts on main asks about the open releases, also those on the server", (t) => {
  const p = setup(t, { flow: true });
  const starts = (cwd = p.root) => hook({ hook_event_name: "SessionStart", source: "startup", cwd });
  const on = () => p.git(p.root, "branch", "--show-current");
  const asks = (cwd) => starts(cwd).systemMessage !== undefined;
  assert.equal(asks(), false, "nothing to ask");
  const server = join(p.base, "server.git");
  p.git(p.base, "init", "-q", "--bare", server);
  p.git(p.root, "remote", "add", "origin", server);
  p.git(p.root, "tag", "v0.9.0");
  p.git(p.root, "push", "-q", "origin", "main:release/0.9.0", "main:release/2.0.0"); // 0.9.0 is published
  p.git(p.root, "branch", "release/1.0.0");
  assert.match(starts().systemMessage, /open: release\/1\.0\.0, release\/2\.0\.0$/);
  assert.match(starts().hookSpecificOutput.additionalContext, /ask the person whether to open one of them/);
  assert.equal(asks(ok(p.w(p.root, "take", "fix/a"))), false, "not in a worktree");
  refused(p.w(p.root, "release", "open"), /Name one of these/);
  ok(p.w(p.root, "release", "open", "2.0.0"));
  assert.equal(on(), "release/2.0.0");
  assert.equal(asks(), false, "on a release already");
  p.commit(p.root, "src.txt", "changed");
  p.git(p.root, "switch", "-q", "main");
  writeFileSync(join(p.root, "src.txt"), "being edited");
  refused(p.w(p.root, "release", "open", "2.0.0"), /stays as it was/);
  assert.equal(on(), "main");
});
