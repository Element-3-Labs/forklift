// The program that shows the result of a task to the person (`demo` in forklift.json). It runs in the worktree of
// the task, on its own ports, until the task is merged or given back; the command that starts it doesn't stay.
import { execFileSync, spawn } from "node:child_process";
import { closeSync, existsSync, mkdirSync, openSync, readFileSync } from "node:fs";
import { basename, join } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import { laneState, save } from "./lanes.mjs";
import { placeOf, Refused, settings } from "./project.mjs";

/** When a process started: its number alone may belong to another one later. */
function born(pid) {
  try {
    return execFileSync("ps", ["-o", "lstart=", "-p", String(pid)], { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"], env: { ...process.env, LC_ALL: "C" } }).trim();
  } catch {
    return "";
  }
}

/** The demo that runs in the worktree `name`: `{ pid, url, log, born }`, or null. */
export function demoOf(p, name) {
  const { demo } = laneState(p, name);
  return demo && born(demo.pid) === demo.born ? demo : null;
}

const answers = async (url) => {
  try {
    const r = await fetch(url, { signal: AbortSignal.timeout(5000), redirect: "manual" });
    await r.body?.cancel();
    return true;
  } catch {
    return false;
  }
};
const end = (log) => (existsSync(log) ? readFileSync(log, "utf8").trim().split("\n").slice(-15).join("\n") : "");

/** Starts the demo of the checkout at `here`, unless it runs already. Returns `{ url, log, again }` once it answers. */
export async function startDemo(p, here, { patience = 120_000 } = {}) {
  const name = here === p.root ? "main" : basename(here);
  const { demo } = settings(here);
  if (!demo) throw new Refused('No "demo" in forklift.json: show the person how to try the result, with the commands to type. If a program can show it, add { "demo": { "run": "<command> --port $FORKLIFT_PORT" } }.');
  const there = demoOf(p, name);
  if (there) return { ...there, again: true };
  const own = placeOf(p, here);
  const url = (demo.url ?? "http://localhost:$FORKLIFT_PORT").replace(/\$\{?(FORKLIFT_\w+)\}?/g, (all, k) => own[k] ?? all);
  if (await answers(url)) throw new Refused(`Something else answers at ${url} already: stop it first.`);
  mkdirSync(p.state, { recursive: true });
  const log = join(p.state, `demo-${name}.log`);
  const out = openSync(log, "w");
  const child = spawn("sh", ["-c", demo.run], { cwd: here, detached: true, stdio: ["ignore", out, out], env: { ...process.env, ...own } });
  closeSync(out);
  let ended = false;
  child.on("exit", () => { ended = true; });
  child.on("error", () => { ended = true; });
  save(p, name, { demo: { pid: child.pid, born: born(child.pid), url, log } });
  for (const from = Date.now(); !(await answers(url)); await sleep(300)) {
    if (!ended && Date.now() - from < patience) continue;
    await stopDemo(p, name);
    throw new Refused(`The demo ${ended ? "ended" : `did not answer at ${url}`}. The end of ${log}:\n${end(log)}`);
  }
  child.unref();
  return { url, log, again: false };
}

/** Stops the demo of the worktree `name`, with all that it started. False when none runs. */
export async function stopDemo(p, name) {
  const demo = demoOf(p, name);
  if (laneState(p, name).demo) save(p, name, { demo: null });
  if (!demo) return false;
  const send = (signal) => {
    try {
      process.kill(-demo.pid, signal); // it has a group of its own
      return true;
    } catch {
      return false;
    }
  };
  for (let i = 0; i < 100 && send(i < 60 ? "SIGTERM" : "SIGKILL"); i++) await sleep(50);
  return true;
}
