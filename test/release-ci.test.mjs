import assert from "node:assert/strict";
import { chmodSync, mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { failedOn, lastRuns } from "../src/ci.mjs";
import { ok, setup } from "./helpers.mjs";

const run = (id, conclusion, more = {}) => ({ id, name: "ci", path: ".github/workflows/ci.yml", event: "push", status: "completed", conclusion, created_at: `2026-01-01T10:0${id}:00Z`, head_sha: "0123456789", ...more });

test("the last run that says something counts, for each workflow", () => {
  const ids = (...runs) => lastRuns(runs).map((r) => r.id).sort();
  assert.deepEqual(ids(run(1, "failure"), run(2, "success")), [2]);
  assert.deepEqual(ids(run(1, "failure"), run(2, "cancelled"), run(3, "skipped")), [1], "not one that was stopped");
  assert.deepEqual(ids(run(1, "success"), run(2, "failure", { event: "pull_request" })), [1], "not that of a pull request");
  assert.deepEqual(ids(run(1, "failure"), run(2, "success", { path: ".github/workflows/site.yml" })), [1, 2]);
});

test("a failed job is named with the step it failed on", () => {
  const jobs = [
    { name: "mac", conclusion: "success", steps: [] },
    { name: "linux", conclusion: "failure", steps: [{ name: "Install", conclusion: "success" }, { name: "Test", conclusion: "failure" }] },
    { name: "windows", conclusion: "timed_out" },
  ];
  assert.deepEqual(failedOn(jobs), ["linux: Test", "windows"]);
});

/** A release that can be published, and a `gh` that answers with `runs`, or fails without them. */
function open(t, runs, { workflow = true } = {}) {
  const p = setup(t, { flow: true, tasks: { all: { run: "true" } }, check: [], full: ["all"] });
  p.server();
  if (workflow) {
    mkdirSync(join(p.root, ".github", "workflows"), { recursive: true });
    p.commit(p.root, ".github/workflows/ci.yml", "on: push");
  }
  p.git(p.root, "push", "-q", "origin", "main");
  ok(p.w(p.root, "release", "new", "1.0.0"));
  p.commit(p.root, "a.txt", "a");
  const bin = join(p.base, "bin");
  mkdirSync(bin);
  writeFileSync(join(p.base, "all"), JSON.stringify({ workflow_runs: runs ?? [] }));
  writeFileSync(join(p.base, "jobs"), JSON.stringify({ jobs: [{ name: "linux", conclusion: "failure", steps: [{ name: "Test", conclusion: "failure" }] }] }));
  writeFileSync(join(bin, "gh"), runs ? `#!/bin/sh\ncase "$2" in */jobs*) cat "${p.base}/jobs" ;; *) cat "${p.base}/all" ;; esac\n` : '#!/bin/sh\necho "no GitHub host" >&2; exit 1\n');
  chmodSync(join(bin, "gh"), 0o755);
  p.env.PATH = `${bin}:${p.env.PATH}`;
  return p;
}
const publish = (p) => {
  const r = p.w(p.root, "release", "publish");
  assert.match(ok(r), /release\/1\.0\.0 is published/, "it goes on");
  return r.stderr;
};

test("publishing says that main fails on GitHub, and on what", (t) => {
  const said = publish(open(t, [run(7, "failure")]));
  assert.match(said, /the last run on GitHub failed for main[^\n]*\n {2}ci, 2026-01-01, on 01234567: linux: Test\. Its log: gh run view 7 --log-failed\n/);
});

for (const [what, runs, more] of [
  ["main passes there", [run(1, "failure"), run(2, "success")]],
  ["the workflow that failed is gone", [run(1, "failure", { path: ".github/workflows/old.yml" })]],
  ["the server isn't GitHub", null],
  ["the project has no workflow", [run(1, "failure")], { workflow: false }],
])
  test(`publishing says nothing of GitHub when ${what}`, (t) => assert.doesNotMatch(publish(open(t, runs, more)), /GitHub/));
