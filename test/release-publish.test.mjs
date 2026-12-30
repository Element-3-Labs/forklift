import assert from "node:assert/strict";
import { existsSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { hook } from "../src/hook.mjs";
import { ok, refused, setup } from "./helpers.mjs";

const at = (p, b) => p.git(p.root, "rev-parse", b);
const EVERY = { flow: true, tasks: { check: { run: "true" }, all: { run: "test ! -e broken" } }, check: ["check"], full: ["all"] };

/** A release that is open, on which `broken` makes the full checks fail; main has a commit of its own. */
function open(t, file) {
  const p = setup(t, EVERY);
  p.commit(p.root, "b.txt", "x");
  ok(p.w(p.root, "release", "new", "1.0.0"));
  p.commit(p.root, file, "x");
  p.git(p.root, "switch", "-q", "main");
  p.commit(p.root, "c.txt", "x");
  p.git(p.root, "switch", "-q", "release/1.0.0");
  return p;
}

test("a release has a version, and something to publish", (t) => {
  const p = setup(t, EVERY);
  refused(p.w(p.root, "release", "publish"), /No release is open/);
  refused(p.w(p.root, "release", "new", "1.0"), /Name the version/);
  ok(p.w(p.root, "release", "new", "1.0.0"));
  assert.equal(p.git(p.root, "branch", "--show-current"), "release/1.0.0");
  refused(p.w(p.root, "release", "publish"), /has nothing that is not in main/);
});

test("a published release becomes main, with a tag, and leaves what is being edited", (t) => {
  const p = open(t, "a.txt");
  writeFileSync(join(p.root, "src.txt"), "being edited");
  assert.match(ok(p.w(p.root, "release", "publish")), /release\/1\.0\.0 is published: main is at/);
  assert.equal(p.git(p.root, "branch", "--show-current"), "main");
  assert.equal(p.git(p.root, "for-each-ref", "--format=%(refname:short)", "refs/heads"), "main");
  assert.equal(at(p, "v1.0.0^{commit}"), at(p, "main"));
  for (const f of ["a.txt", "b.txt", "c.txt"]) assert.ok(existsSync(join(p.root, f)), f);
  assert.equal(p.git(p.root, "status", "--porcelain"), "M src.txt");
  assert.match(p.w(p.root, "status").stdout, /full +passed on/);
  refused(p.w(p.root, "release", "new", "0.9.0"), /v1\.0\.0 is released already.*1\.0\.1, 1\.1\.0, 2\.0\.0/);
});

test("a release that fails its full checks changes nothing, until a repair lands in it", (t) => {
  const p = open(t, "broken");
  const before = [at(p, "main"), at(p, "release/1.0.0")];
  refused(p.w(p.root, "release", "publish"), /was not published: the full checks fail \(all\)/);
  assert.deepEqual([at(p, "main"), at(p, "release/1.0.0")], before);
  const land = (branch, to, change, ...more) => {
    const dir = ok(p.w(p.root, "take", branch, ...(to === "main" ? [] : [`--from=${to}`])));
    change(dir);
    ok(p.w(dir, "land", `--to=${to}`, ...more));
    ok(p.w(dir, "give"));
  };
  land("fix/c", "main", (dir) => p.commit(dir, "d.txt", "x")); // the failure is the release's, not main's
  land("fix/d", "release/1.0.0", (dir) => {
    p.git(dir, "rm", "-q", "broken");
    p.git(dir, "commit", "-qm", "repair");
  }, "--fix");
  ok(p.w(p.root, "release", "publish"));
  assert.deepEqual(["d.txt", "broken"].map((f) => existsSync(join(p.root, f))), [true, false]);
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
