import assert from "node:assert/strict";
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { hook } from "../src/hook.mjs";
import { ok, refused, setup } from "./helpers.mjs";

/** A release that is open and has a commit, with main on a server. */
function open(t) {
  const p = setup(t, { flow: true, tasks: { all: { run: "true" } }, check: [], full: ["all"] });
  const server = p.server();
  p.git(p.root, "push", "-q", "origin", "main");
  ok(p.w(p.root, "release", "new", "1.0.0"));
  p.commit(p.root, "a.txt", "a");
  const at = (dir, ref) => p.git(dir, "rev-parse", ref);
  const there = () => p.git(server, "for-each-ref", "--format=%(refname)");
  /** Someone else puts a commit on this branch of the server. */
  const other = (branch) => {
    const dir = join(p.base, "other");
    p.git(p.base, "clone", "-q", "-b", branch, server, dir);
    p.commit(dir, "hot.txt", "x");
    p.git(dir, "push", "-q");
  };
  return { p, server, at, there, other };
}
const publish = (p, ...more) => p.w(p.root, "release", "publish", ...more);

test("one command publishes, pushes and deploys a release, then asks about the next", (t) => {
  const { p, server, at, there } = open(t);
  p.git(p.root, "push", "-q", "origin", "release/1.0.0");
  const command = "forklift release publish --deploy=production";
  const asked = hook({ hook_event_name: "PreToolUse", tool_name: "Bash", cwd: p.root, tool_input: { command, run_in_background: true } }).hookSpecificOutput;
  assert.equal(asked.permissionDecision, "ask");
  assert.equal(asked.permissionDecisionReason, "Publish release/1.0.0 into main, push main and the tag to origin, deploy to env/production? release/1.0.0 is then removed, also on origin");
  const said = ok(publish(p, "--deploy=production"));
  assert.match(said, /main and v1\.0\.0 are pushed to origin[\s\S]*env\/production is at/);
  assert.match(said, /ask the person whether to start a new release now, which version \(1\.0\.1, 1\.1\.0, 2\.0\.0 or another\)/);
  assert.doesNotMatch(said, /not pushed/i);
  assert.equal(there(), "refs/heads/env/production\nrefs/heads/main\nrefs/tags/v1.0.0");
  for (const ref of ["main", "env/production", "v1.0.0^{commit}"]) assert.equal(at(server, ref), at(p.root, "main"), ref);
  assert.match(ok(p.w(p.root, "release")), /Deployed\n +env\/production: at \w+/);
});

test("--push alone deploys nothing, and another open release is what comes next", (t) => {
  const { p, there } = open(t);
  p.git(p.root, "branch", "release/2.0.0", "main");
  assert.match(ok(publish(p, "1.0.0", "--push")), /whether to go on in release\/2\.0\.0/);
  assert.equal(there(), "refs/heads/main\nrefs/tags/v1.0.0");
});

test("nothing is published when the server would refuse the rest", (t) => {
  const { p, server, at, there, other } = open(t);
  const before = [at(p.root, "main"), there()];
  const same = () => assert.deepEqual([at(p.root, "main"), there()], before);
  refused(publish(p, "--deploy="), /Name where to deploy/);
  refused(p.w(p.root, "release", "sync", "--push"), /belong to/);
  p.git(server, "tag", "v1.0.0", "main");
  refused(publish(p, "--push"), /The tag v1\.0\.0 exists on origin/);
  p.git(server, "tag", "-d", "v1.0.0");
  other("main");
  refused(publish(p, "--push"), /not here:\n\w+ hot\.txt[\s\S]*git fetch origin main:main/);
  same();
  p.git(p.root, "fetch", "-q", "origin", "main:main");
  ok(publish(p, "--push"));
});

test("nothing is published when the deployment would lose commits, or the server is away", (t) => {
  const { p, server, at, other } = open(t);
  const before = at(p.root, "main");
  p.git(server, "branch", "env/production", "main");
  other("env/production");
  refused(publish(p, "--deploy=production"), /would lose them:\n\w+ hot\.txt/);
  p.git(p.root, "remote", "set-url", "origin", join(p.base, "gone"));
  refused(publish(p, "--push"), /doesn't answer, so nothing was published/);
  assert.equal(at(p.root, "main"), before);
});

test("a push that the server refuses is said, and doesn't look like a success", (t) => {
  const { p, server, there } = open(t);
  writeFileSync(join(server, "hooks", "pre-receive"), "#!/bin/sh\necho protected >&2\nexit 1\n", { mode: 0o755 });
  const r = publish(p, "--deploy=production");
  assert.equal(r.status, 1);
  assert.match(r.stdout, /is published[\s\S]*NOT pushed, and nothing is deployed:[\s\S]*protected[\s\S]*git push --atomic origin main v1\.0\.0, and forklift deploy production/);
  assert.doesNotMatch(r.stdout, /start a new release/);
  assert.equal(there(), "refs/heads/main");
});
