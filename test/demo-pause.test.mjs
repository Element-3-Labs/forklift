import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { answers, ports, SERVER } from "./demos.mjs";
import { ok, refused, setup } from "./helpers.mjs";

/** A task whose demo runs, in a project where `browser` can't run beside it. */
async function shown(t, tasks, more = {}) {
  const first = await ports();
  const demo = { run: "echo start >> data; exec node server.cjs", url: "http://127.0.0.1:$FORKLIFT_PORT", clean: "rm -f data", pause: ["browser"] };
  const p = setup(t, { flow: true, ports: first, tasks, check: Object.keys(tasks), demo, ...more });
  p.commit(p.root, "server.cjs", SERVER);
  p.commit(p.root, ".gitignore", "data\n.worktrees\n");
  ok(p.w(p.root, "release", "new", "1.0.0"));
  const dir = ok(p.w(p.root, "take", "feature/a"));
  t.after(() => p.w(dir, "demo", "--stop"));
  const url = ok(p.w(dir, "demo")).split(" ")[1];
  return { p, dir, url, starts: () => readFileSync(join(dir, "data"), "utf8").match(/start/g).length };
}
/** Passes only when nothing answers at the address of the demo. */
const ALONE = `node -e 'fetch("http://127.0.0.1:" + process.env.FORKLIFT_PORT).then(() => process.exit(1), () => {})'`;

test("the demo is paused for the tests that need its folder, and comes back on the same data", async (t) => {
  const { p, dir, url, starts } = await shown(t, { browser: { run: ALONE, inputs: ["src.txt"] } });
  const r = p.w(dir, "check");
  assert.match(ok(r), /paused while "browser" runs[\s\S]*The demo runs again: http/);
  assert.equal(await answers(url), "hello lane-1");
  assert.equal(starts(), 2, "on the data of the first");
  assert.doesNotMatch(ok(p.w(dir, "check")), /paused/, "nothing ran, so nothing was in the way");
  assert.equal(starts(), 2);
});

test("it comes back when these tests fail, and stays for the others", async (t) => {
  const { p, dir, url, starts } = await shown(t, { unit: { run: "true", heavy: true }, browser: { run: "exit 1" } });
  assert.doesNotMatch(ok(p.w(dir, "run", "unit")), /paused/);
  const r = p.w(dir, "check");
  refused(r, /browser failed/);
  assert.match(r.stdout, /The demo runs again/);
  assert.equal(await answers(url), "hello lane-1");
  assert.equal(starts(), 2);
});

test("demo --pause keeps the data, and a task without a demo gets none", async (t) => {
  const { p, dir, url, starts } = await shown(t, { browser: { run: "true" } });
  assert.match(ok(p.w(dir, "demo", "--pause")), /is paused, and its data stays/);
  assert.equal(await answers(url), null);
  assert.equal(ok(p.w(dir, "demo", "--pause")), "No demo runs here.");
  assert.doesNotMatch(ok(p.w(dir, "check")), /demo/);
  assert.equal(await answers(url), null);
  ok(p.w(dir, "demo"));
  assert.equal(starts(), 2);
  ok(p.w(dir, "demo", "--stop"));
  assert.ok(!existsSync(join(dir, "data")));
});

test("a pause for a task that doesn't exist is refused", (t) => {
  const p = setup(t, { flow: true, demo: { run: "x", pause: ["nothing"] } });
  refused(p.w(p.root, "status"), /"pause" of "demo" names the task "nothing"/);
});
