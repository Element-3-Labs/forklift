import assert from "node:assert/strict";
import { existsSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createServer } from "node:net";
import { join } from "node:path";
import { test } from "node:test";
import { deploysOther } from "../src/doctor.mjs";
import { hook } from "../src/hook.mjs";
import { ok, refused, setup } from "./helpers.mjs";

// It ends by itself: tests that are killed can't stop it, and it would keep its port.
const SERVER = `require("node:http").createServer((q, r) => r.end("hello " + process.env.FORKLIFT_LANE)).listen(process.env.FORKLIFT_PORT, "127.0.0.1"); setTimeout(() => process.exit(), 60_000)`;
const free = (port) => new Promise((resolve) => { const s = createServer().once("error", () => resolve(false)).listen(port, "127.0.0.1", () => s.close(() => resolve(true))); });
/** A first port whose places for the main checkout and lane-1 are both free: those that forklift gives come from the folder's name. */
async function ports() {
  for (;;) {
    const first = 10_000 + Math.floor(Math.random() * 20_000);
    if ((await free(first)) && (await free(first + 20))) return first;
  }
}
const answers = (url) => fetch(url).then((r) => r.text(), () => null);

test("the person tries the result, then it is merged and the demo stops", async (t) => {
  const p = setup(t, { flow: true, ports: await ports(), demo: { run: "node server.cjs & wait", url: "http://127.0.0.1:$FORKLIFT_PORT" } });
  p.commit(p.root, "server.cjs", SERVER);
  ok(p.w(p.root, "release", "new", "1.0.0"));
  const dir = ok(p.w(p.root, "take", "feature/a"));
  t.after(() => p.w(dir, "demo", "--stop"));
  p.commit(dir, "a.txt", "a");
  const [, url] = /^Ready: (\S+)$/.exec(ok(p.w(dir, "demo")));
  assert.equal(await answers(url), "hello lane-1");
  assert.match(ok(p.w(dir, "demo")), /^Runs already/);
  const end = p.w(dir, "done");
  ok(end);
  assert.equal(end.stdout, "🙋 **WAITING FOR VALIDATION**\n");
  assert.match(end.stderr, new RegExp(`${url}[\\s\\S]*release/1\\.0\\.0`));
  assert.match(p.w(p.root, "status").stdout, /feature\/a, .*WAITS FOR YOUR VALIDATION; demo: http/);
  writeFileSync(join(dir, "more.txt"), "x");
  assert.match(p.w(dir, "done").stdout, /Not finished:\n- files not committed/);
  p.commit(dir, "more.txt", "x");
  assert.doesNotMatch(p.w(p.root, "status").stdout, /VALIDATION/, "they saw something else");
  assert.match(ok(p.w(dir, "land", "--to=release/1.0.0")), /The demo is stopped/);
  assert.equal(await answers(url), null);
  ok(p.w(dir, "demo"));
  ok(p.w(dir, "give"));
  assert.equal(await answers(url), null, "stopped with the worktree");
  assert.equal(p.w(dir, "done").stdout, "**MERGED SUCCESSFULLY**\n**TASK COMPLETED**\n");
});

test("a demo that ends says why, and a project without one says what to do", (t) => {
  const p = setup(t, { flow: true, demo: { run: "echo no database; exit 1" } });
  refused(p.w(p.root, "demo"), /The demo ended[\s\S]*no database/);
  const none = setup(t, { flow: true });
  refused(none.w(none.root, "demo"), /set it up now[\s\S]*Never give them commands/);
  const odd = setup(t, { flow: true, demo: { run: "x", cleanup: "y" } });
  refused(odd.w(odd.root, "status"), /"demo" has cleanup/);
});

test("the demo keeps its data between two tries, and it goes once the person agreed", async (t) => {
  const run = `[ -f data ] || echo "$FORKLIFT_DB" > data; echo start >> starts; node server.cjs`;
  const p = setup(t, { flow: true, ports: await ports(), demo: { run, url: "http://127.0.0.1:$FORKLIFT_PORT", clean: 'test ! -f locked && test "$(cat data)" = "$FORKLIFT_DB" && rm data starts' } });
  p.commit(p.root, "server.cjs", SERVER);
  p.commit(p.root, ".gitignore", "data\nstarts\nlocked\n.worktrees\n");
  ok(p.w(p.root, "release", "new", "1.0.0"));
  const dir = ok(p.w(p.root, "take", "feature/a"));
  t.after(() => p.w(dir, "demo", "--stop"));
  p.commit(dir, "a.txt", "a");
  const early = p.w(dir, "done");
  assert.match(early.stdout, /Not finished:\n- the demo doesn't run/);
  assert.equal(early.status, 1);
  const url = ok(p.w(dir, "demo")).split(" ")[1];
  assert.match(ok(p.w(dir, "demo", "--restart")), new RegExp(`^Ready: ${url}`));
  const has = (f) => existsSync(join(dir, f));
  assert.equal(readFileSync(join(dir, "starts"), "utf8"), "start\nstart\n", "started twice on the same data");
  ok(p.w(dir, "done"));
  assert.equal(await answers(url), "hello lane-1", "it waits for the answer");

  writeFileSync(join(dir, "locked"), "");
  assert.match(ok(p.w(dir, "land", "--to=release/1.0.0")), /its cleaning failed/, "merged all the same");
  assert.equal(await answers(url), null);
  assert.ok(has("data"));
  rmSync(join(dir, "locked"));
  assert.match(p.w(dir, "give").stderr, /what it made is removed/, "tried again");
  assert.ok(!has("data") && !has("starts"));

  // The main checkout holds the person's own data.
  assert.match(ok(p.w(p.root, "demo")), /^Ready/);
  assert.equal(ok(p.w(p.root, "demo", "--stop")), "The demo is stopped.");
  assert.ok(existsSync(join(p.root, "data")));
});

test("a change that the demo doesn't show is validated without it, for a reason", (t) => {
  const p = setup(t, { flow: true, demo: { run: "exit 1" } });
  ok(p.w(p.root, "release", "new", "1.0.0"));
  const dir = ok(p.w(p.root, "take", "feature/a"));
  p.commit(dir, "a.txt", "a");
  assert.equal(p.w(dir, "done", "--no-demo=").status, 1, "a reason is needed");
  const end = p.w(dir, "done", "--no-demo=only tests");
  assert.equal(ok(end), "🙋 **WAITING FOR VALIDATION**");
  assert.match(end.stderr, /no demo runs, and why: only tests/);
});

test("a change in the main checkout is shown too, and its demo stops once nothing is left to try", async (t) => {
  const p = setup(t, { flow: true, ports: await ports(), demo: { run: "node server.cjs", url: "http://127.0.0.1:$FORKLIFT_PORT" } });
  t.after(() => p.w(p.root, "demo", "--stop"));
  p.commit(p.root, "server.cjs", SERVER);
  const done = (...more) => p.w(p.root, "done", ...more);
  assert.match(ok(done()), /TASK COMPLETED/, "nothing changed");
  const url = ok(p.w(p.root, "demo")).split(" ")[1];
  ok(done());
  assert.ok(await answers(url), "started for something else");
  ok(p.w(p.root, "demo", "--stop"));

  writeFileSync(join(p.root, "src.txt"), "two");
  assert.match(done().stdout, /src\.txt[\s\S]*the demo doesn't run/);
  assert.match(ok(done("--no-demo=not my files")), /TASK COMPLETED/);
  ok(p.w(p.root, "demo"));
  const asks = done();
  assert.match(ok(asks), /WAITING FOR VALIDATION/);
  assert.doesNotMatch(asks.stdout, /COMPLETED/);
  assert.ok(asks.stderr.includes(url));
  assert.ok(await answers(url), "it waits for the answer");
  p.git(p.root, "checkout", "-q", "src.txt");
  assert.match(ok(done()), /TASK COMPLETED/);
  assert.equal(await answers(url), null);
});

test("the hook asks the person before a merge, and refuses work by hand on shared branches", (t) => {
  const p = setup(t, { flow: true });
  ok(p.w(p.root, "release", "new", "1.0.0"));
  const dir = ok(p.w(p.root, "take", "feature/a"));
  p.commit(dir, "a.txt", "a");
  const bash = (command, cwd = dir, more = { run_in_background: true }) => hook({ hook_event_name: "PreToolUse", tool_name: "Bash", tool_input: { command, ...more }, cwd })?.hookSpecificOutput;
  const land = bash("forklift land --to=release/1.0.0");
  assert.equal(land.permissionDecision, "ask");
  assert.match(land.permissionDecisionReason, /^Merge feature\/a into release\/1\.0\.0\? It is at \w+ a\.txt$/);
  assert.match(bash(`cd "${dir}" && node /x/bin/forklift.mjs land --to=release/1.0.0`, p.root).permissionDecisionReason, /^Merge feature\/a/);
  assert.equal(bash("forklift land --to=release/1.0.0", p.base).permissionDecision, "ask", "also when it can't be read");
  assert.equal(bash("forklift land --to=release/1.0.0", dir, {}).permissionDecision, "deny", "it takes long");
  assert.match(bash("forklift release publish", p.root).permissionDecisionReason, /Publish release\/1\.0\.0 into main/);
  assert.match(bash("forklift deploy production").permissionDecisionReason, /to env\/production\?/);
  const says = (command, cwd) => bash(command, cwd)?.permissionDecision;
  for (const c of ["git commit -m x", "git merge feature/a", "git add . && git commit -m x"]) assert.deepEqual([says(c, p.root), says(c)], ["deny", undefined], c);
  assert.equal(says(`git -C ${p.root} commit -m x`), "deny");
  assert.equal(says("git merge --abort", p.root), undefined);
  assert.deepEqual(["git push origin main v1.0.0", "git push", "git push origin HEAD:main", "git push origin feature/a"].map((c) => says(c)), ["ask", undefined, "ask", undefined]);
  assert.equal(says("git push", p.root), "ask");
  assert.equal(says("git push -f origin main:env/production"), "deny");
  for (const c of ["forklift check", "forklift release", "git status"]) assert.equal(says(c, p.root), undefined, c);
  const off = setup(t);
  assert.deepEqual([says("forklift land", off.root), says("git commit -m x", off.root)], [undefined, undefined]);
});

test("doctor finds what may deploy something else than main", () => {
  const flow = (on, job = "") => `on:\n${on}\njobs:\n  deploy:\n${job}    steps:\n      - run: npm run deploy\n`;
  assert.equal(deploysOther(flow('  push:\n    branches: ["env/*"]')), null);
  assert.equal(deploysOther(flow("  push:\n    branches:\n      - main")), null);
  assert.equal(deploysOther(flow('  push:\n    tags: ["v*"]')), null);
  assert.match(deploysOther(flow("  push:\n    branches: [main, develop]")), /develop/);
  assert.match(deploysOther(flow("  push:")), /every branch/);
  assert.match(deploysOther(flow("  workflow_dispatch:")), /by hand/);
  assert.equal(deploysOther(flow("  workflow_dispatch:", "    if: github.ref == 'refs/heads/main'\n")), null);
  // A step that proves that the commit is on main, before anything else runs.
  const by = (steps, more = "") => deploysOther(`on:\n  workflow_dispatch:\njobs:\n${more}  deploy:\n    steps:\n      - uses: actions/checkout@v7\n        with: { fetch-depth: 0 }\n${steps}`);
  const proof = 'git merge-base --is-ancestor "$GITHUB_SHA" origin/main';
  const send = "      - run: npx wrangler pages deploy dist\n";
  assert.equal(by(`      - run: ${proof}\n${send}`), null);
  assert.equal(by(`      - name: Only what is on main\n        run: |\n          ${proof} || { echo "not on main"; exit 1; }\n${send}`), null);
  for (const [why, steps] of Object.entries({
    "after the deploy": `${send}      - run: ${proof}\n`,
    "its answer is dropped": `      - run: ${proof} || true\n${send}`,
    "it may fail": `      - run: ${proof}\n        continue-on-error: true\n${send}`,
    "it doesn't always run": `      - run: ${proof}\n        if: github.actor == 'x'\n${send}`,
    "another branch": `      - run: ${proof}-old\n${send}`,
    "only in a comment": `      # - run: ${proof}\n${send}`,
  })) assert.match(by(steps) ?? "accepted", /by hand/, why);
  assert.match(by(send, `  test:\n    steps:\n      - run: ${proof}\n`), /by hand/, "in a job that the deploy doesn't wait for");
  assert.equal(deploysOther("on: push\njobs:\n  test:\n    steps:\n      - run: npm test\n"), null);
});
