// The program that shows the result of a task to the person (`demo` in forklift.json). It runs in the worktree of
// the task, on its own ports, until the task is merged or given back; the command that starts it doesn't stay. The person
// may come back to it as often as they want: what it made (`clean`) only goes once they agreed.
import { execFileSync, spawn } from "node:child_process";
import { closeSync, existsSync, mkdirSync, openSync, readFileSync, rmSync } from "node:fs";
import { basename, join } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import { laneState, save } from "./lanes.mjs";
import { born } from "./programs.mjs";
import { placeOf, Refused, settings } from "./project.mjs";

/** The name under which the demo of this checkout is kept. */
export const demoName = (p) => (p.here === p.root ? "main" : basename(p.here));

/** The demo that runs in the worktree `name`: `{ pid, url, log, born }`, or null. */
export function demoOf(p, name) {
  const { demo } = laneState(p, name);
  return demo && born(demo.pid) === demo.born ? demo : null;
}

/** Where `forklift look` puts the pictures of this checkout: never committed. */
export const lookFolder = (p, name) => join(p.state, "look", name);

export const answers = async (url) => {
  try {
    const r = await fetch(url, { signal: AbortSignal.timeout(5000), redirect: "manual" });
    await r.body?.cancel();
    return true;
  } catch {
    return false;
  }
};
const end = (log) => (existsSync(log) ? readFileSync(log, "utf8").trim().split("\n").slice(-15).join("\n") : "");

/** What an agent does in a project that has no demo. The person is never given commands. */
export const NONE =
  'No "demo" in forklift.json. If a program can show the result, set it up now: { "demo": { "run": "<command> --port $FORKLIFT_PORT" } }, with "clean" for the data it makes (forklift guide demo). Otherwise run the result yourself and show the person what came out. Never give them commands to type.';

/** Starts the demo of the checkout at `here`, unless it runs already. Returns `{ url, log, again }` once it answers. */
export async function startDemo(p, here) {
  const name = here === p.root ? "main" : basename(here);
  const { demo } = settings(here);
  if (!demo) throw new Refused(NONE);
  const there = demoOf(p, name);
  if (there) return { ...there, again: true };
  const own = placeOf(p, here);
  const patience = (demo.wait ?? 120) * 1000;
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
  save(p, name, { demo: { pid: child.pid, born: born(child.pid), url, log }, demoLeft: true });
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

/**
 * For tasks that can't run beside the demo of the checkout `at`, because both use its folder (`pause` in the settings). `pause(task)`
 * stops it, with its data left; `resume()` starts it again, if it was stopped here.
 */
export function pausing(p, at) {
  const name = at === p.root ? "main" : basename(at);
  let paused;
  return {
    async pause(task) {
      if (!p.settings.demo?.pause?.includes(task)) return;
      paused ??= stopDemo(p, name).then((was) => {
        if (was) console.log(`The demo is paused while "${task}" runs. It starts again after it, on the same data.`);
        return was;
      });
      await paused;
    },
    async resume() {
      const was = await paused;
      paused = undefined;
      if (!was) return;
      try {
        console.log(`The demo runs again: ${(await startDemo(p, at)).url}`);
      } catch (e) {
        // What the task found counts more.
        console.error(`The demo did not start again: ${e.message}\nStart it with forklift demo before showing it.`);
      }
    },
  };
}

/**
 * Stops the demo of the worktree `name` for good, and removes what it made with the project's own command (`clean`). Not in the
 * main checkout: what is there may be the person's. Returns what to say of it, or "".
 */
export async function endDemo(p, name) {
  const stopped = await stopDemo(p, name);
  rmSync(lookFolder(p, name), { recursive: true, force: true });
  const here = join(p.root, p.settings.folder, name);
  if (name === "main" || !laneState(p, name).demoLeft) return stopped ? "The demo is stopped." : "";
  const { demo } = settings(here);
  if (demo?.clean) {
    try {
      execFileSync("sh", ["-c", demo.clean], { cwd: here, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"], timeout: 120_000, env: { ...process.env, ...placeOf(p, here) } });
    } catch (e) {
      // It is tried again when the worktree is given back.
      return `The demo is stopped, but its cleaning failed (${demo.clean}): ${`${e.stderr || e.message}`.trim().split("\n").slice(-5).join("\n")}`;
    }
  }
  save(p, name, { demoLeft: null });
  return demo?.clean ? "The demo is stopped, and what it made is removed." : stopped ? "The demo is stopped." : "";
}
