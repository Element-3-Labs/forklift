import assert from "node:assert/strict";
import { existsSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { hook } from "../src/hook.mjs";
import { ok, refused, setup } from "./helpers.mjs";

const at = (p, b) => p.git(p.root, "rev-parse", b);
const EVERY = { flow: true, tasks: { check: { run: "true" }, all: { run: "test ! -e broken" } }, check: ["check"], full: ["all"] };

test("a release is published once everything passes on what main becomes", (t) => {
  const p = setup(t, EVERY);
  refused(p.w(p.root, "release", "publish"), /No release is open/);
  refused(p.w(p.root, "release", "new", "1.0"), /Name the version/);
  ok(p.w(p.root, "release", "new", "1.0.0"));
  assert.equal(p.git(p.root, "branch", "--show-current"), "release/1.0.0");
  refused(p.w(p.root, "release", "publish"), /has nothing that is not in main/);
  const land = (branch, to, file, ...more) => {
    const dir = ok(p.w(p.root, "take", branch, ...(to === "main" ? [] : [`--from=${to}`])));
    if (file) p.commit(dir, file, "x");
    else {
      p.git(dir, "rm", "-q", "broken");
      p.git(dir, "commit", "-qm", "repair");
    }
    ok(p.w(dir, "land", `--to=${to}`, ...more));
    ok(p.w(dir, "give"));
  };
  land("feature/a", "release/1.0.0", "broken");
  land("fix/b", "main", "b.txt");
  const before = [at(p, "main"), at(p, "release/1.0.0")];
  refused(p.w(p.root, "release", "publish"), /was not published: the full checks fail \(all\)/);
  assert.deepEqual([at(p, "main"), at(p, "release/1.0.0")], before);
  land("fix/c", "main", "c.txt"); // the failure is the release's, not main's
  land("fix/d", "release/1.0.0", null, "--fix");
  writeFileSync(join(p.root, "src.txt"), "being edited");
  assert.match(ok(p.w(p.root, "release", "publish")), /release\/1\.0\.0 is published: main is at/);
  assert.equal(p.git(p.root, "branch", "--show-current"), "main");
  assert.equal(p.git(p.root, "for-each-ref", "--format=%(refname:short)", "refs/heads"), "main");
  assert.equal(at(p, "v1.0.0^{commit}"), at(p, "main"));
  assert.deepEqual(["b.txt", "c.txt", "broken"].map((f) => existsSync(join(p.root, f))), [true, true, false]);
  assert.equal(p.git(p.root, "status", "--porcelain"), "M src.txt");
  assert.match(p.w(p.root, "status").stdout, /full +passed on/);
  refused(p.w(p.root, "release", "new", "0.9.0"), /v1\.0\.0 is released already.*1\.0\.1, 1\.1\.0, 2\.0\.0/);
});

test("a published release is removed on the server too, and main waits for the person", (t) => {
  const p = setup(t, EVERY);
  const server = p.server();
  p.git(p.root, "push", "-q", "origin", "main");
  ok(p.w(p.root, "release", "new", "1.0.0"));
  p.commit(p.root, "a.txt", "a");
  p.git(p.root, "push", "-q", "origin", "release/1.0.0");
  const before = p.git(server, "rev-parse", "main");
  const asked = hook({ hook_event_name: "PreToolUse", tool_name: "Bash", cwd: p.root, tool_input: { command: "forklift release publish 1.0.0", run_in_background: true } });
  assert.equal(asked.hookSpecificOutput.permissionDecisionReason, "Publish release/1.0.0 into main? release/1.0.0 is then removed, also on origin");
  assert.match(ok(p.w(p.root, "release", "publish")), /removed on origin too[\s\S]*git push origin main v1\.0\.0$/);
  assert.equal(p.git(server, "for-each-ref", "--format=%(refname) %(objectname)"), `refs/heads/main ${before}`);
});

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
  assert.equal(starts(), null, "nothing to ask");
  const server = join(p.base, "server.git");
  p.git(p.base, "init", "-q", "--bare", server);
  p.git(p.root, "remote", "add", "origin", server);
  p.git(p.root, "tag", "v0.9.0");
  p.git(p.root, "push", "-q", "origin", "main:release/0.9.0", "main:release/2.0.0"); // 0.9.0 is published
  p.git(p.root, "branch", "release/1.0.0");
  assert.match(starts().systemMessage, /open: release\/1\.0\.0, release\/2\.0\.0$/);
  assert.match(starts().hookSpecificOutput.additionalContext, /ask the person whether to open one of them/);
  assert.equal(starts(ok(p.w(p.root, "take", "fix/a"))), null, "not in a worktree");
  refused(p.w(p.root, "release", "open"), /Name one of these/);
  ok(p.w(p.root, "release", "open", "2.0.0"));
  assert.equal(on(), "release/2.0.0");
  assert.equal(starts(), null, "on a release already");
  p.commit(p.root, "src.txt", "changed");
  p.git(p.root, "switch", "-q", "main");
  writeFileSync(join(p.root, "src.txt"), "being edited");
  refused(p.w(p.root, "release", "open", "2.0.0"), /stays as it was/);
  assert.equal(on(), "main");
});
