import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { BIN, ok, setup, until } from "./helpers.mjs";

// It ends by itself, for when this test is killed. SIGTERM to the command that started it doesn't reach it.
const SERVER = 'require("node:fs").writeFileSync(process.env.PID, String(process.pid)); setTimeout(() => {}, 60_000)';
const alive = (pid) => {
  try {
    return process.kill(pid, 0);
  } catch {
    return false;
  }
};

/** Runs forklift with a task that starts servers (`run`), stops it once they are there, and returns what it said and their numbers. */
async function stopped(t, run, { args = ["check"], servers = ["one"] } = {}) {
  const p = setup(t, { tasks: { tests: { run } }, check: ["tests"] });
  p.commit(p.root, "server.cjs", SERVER);
  const files = servers.map((s) => join(p.base, s));
  const c = spawn(process.execPath, [BIN, ...args], { cwd: p.root, env: { ...p.env, BASE: p.base } });
  let out = "";
  for (const s of [c.stdout, c.stderr]) s.on("data", (d) => { out += d; });
  const end = new Promise((r) => c.on("close", (status) => r({ status, out })));
  const pids = await until(() => files.every((f) => existsSync(f) && readFileSync(f, "utf8")) && files.map((f) => Number(readFileSync(f, "utf8"))), end);
  t.after(() => pids.filter(alive).forEach((pid) => process.kill(pid, "SIGKILL")));
  c.kill("SIGTERM");
  return { p, pids, ...(await end) };
}

test("a stopped run names what it started and still runs, and clean --programs stops it", async (t) => {
  const { p, pids: [pid], out } = await stopped(t, 'PID="$BASE/one" node server.cjs & wait');
  assert.match(out, new RegExp(`was stopped from outside[\\s\\S]*Still running, started by "tests"[\\s\\S]*node server\\.cjs \\(${pid}\\)[\\s\\S]*forklift clean --programs`));
  assert.match(p.w(p.root, "status").stdout, new RegExp(`left +node \\(${pid}\\) for .*from "tests", which was stopped`));
  assert.ok(alive(pid), "only stopped once the person agreed");
  assert.match(ok(p.w(p.root, "clean", "--programs")), new RegExp(`Stopped .*\\(${pid}\\)`));
  await until(() => !alive(pid));
  assert.doesNotMatch(p.w(p.root, "status").stdout, /^left/m);
});

test("what detached itself from the run is found too", async (t) => {
  const start = 'require("node:child_process").spawn(process.execPath, ["server.cjs"], { detached: true, stdio: "ignore" }).unref()';
  const { pids: [pid], out } = await stopped(t, `PID="$BASE/one" node -e '${start}'; sleep 30`);
  assert.match(out, new RegExp(`Still running[\\s\\S]*\\(${pid}\\)`));
});

test("a command of the queue says it too", async (t) => {
  const { pids: [pid], out } = await stopped(t, "true", { args: ["queue", "--", "sh", "-c", 'PID="$BASE/one" node server.cjs & wait'] });
  assert.match(out, new RegExp(`it did not fail[\\s\\S]*Still running[\\s\\S]*\\(${pid}\\)`));
});

test("nothing is said when all of it ended", async (t) => {
  const { pids: [pid], out } = await stopped(t, 'PID="$BASE/one" exec node server.cjs');
  assert.match(out, /was stopped from outside/);
  assert.doesNotMatch(out, /Still running/);
  assert.ok(!alive(pid));
});
