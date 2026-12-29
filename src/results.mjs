// Runs a task once for each version of what it depends on. Its result is kept under a hash of its
// files, its command and its tools, for every worktree: that it passed, and the files it made.
import { execFileSync, spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { constants, cpSync, existsSync, lstatSync, mkdirSync, readdirSync, readFileSync, readlinkSync, renameSync, rmSync, statSync, utimesSync } from "node:fs";
import { dirname, join } from "node:path";
import { readJson, share, writeJson } from "./project.mjs";
import { turn } from "./queue.mjs";

const KEEP = 5;

/** A hash of the files that git knows or would add under `inputs` (pathspecs), as they are now. */
export function hashOf(root, inputs, extra = []) {
  const listed = execFileSync("git", ["ls-files", "-coz", "--exclude-standard", "--", ...inputs], { cwd: root, encoding: "utf8", maxBuffer: 1 << 28 });
  const hash = createHash("sha256");
  const add = (part) => hash.update(`${Buffer.byteLength(part)}:`).update(part);
  for (const file of [...new Set(listed.split("\0"))].filter(Boolean).sort()) {
    const stat = lstatSync(join(root, file), { throwIfNoEntry: false });
    if (!stat || stat.isDirectory()) continue; // deleted but not committed, or a submodule
    add(file);
    add(stat.isSymbolicLink() ? readlinkSync(join(root, file)) : readFileSync(join(root, file)));
  }
  for (const e of extra) add(String(e));
  return hash.digest("hex").slice(0, 20);
}

/** Runs a command in a shell; resolves with its exit code. */
export function shell(command, { cwd, env = {}, stdio = "inherit", output = () => {} }) {
  return new Promise((resolve) => {
    const child = spawn(command, { cwd, stdio, shell: true, env: { ...process.env, ...env } });
    const pass = (sig) => child.kill(sig);
    for (const s of ["SIGINT", "SIGTERM"]) process.on(s, pass);
    const end = (code) => {
      for (const s of ["SIGINT", "SIGTERM"]) process.off(s, pass);
      resolve(code);
    };
    child.on("error", () => end(127));
    for (const s of [child.stdout, child.stderr]) s?.on("data", output);
    child.on("close", (code) => end(code ?? 1));
  });
}

/** Copies without taking disk space where the file system can (APFS, btrfs, XFS). */
const clone = (from, to) => {
  mkdirSync(dirname(to), { recursive: true });
  cpSync(from, to, { recursive: true, preserveTimestamps: true, mode: constants.COPYFILE_FICLONE, verbatimSymlinks: true });
};

/** Runs the task `name` in the checkout `at`. Returns `{ ok, reused, seconds, waited }`. */
export async function runTask(project, name, at, { last = false, output } = {}) {
  const { settings, state, cache } = project;
  const task = settings.tasks[name];
  const version = () => {
    if (!task.inputs) return null; // it decides by itself what to run again
    const tools = (task.tools ?? []).map((t) => execFileSync(t, { cwd: at, shell: true, encoding: "utf8" }));
    return hashOf(at, task.inputs, [task.run, ...tools]);
  };
  const kept = (key) => join(cache, "results", name, key);
  const reuse = (key) => {
    if (!key || !existsSync(join(kept(key), "passed.json"))) return false;
    for (const o of task.outputs ?? []) {
      rmSync(join(at, o), { recursive: true, force: true });
      if (existsSync(join(kept(key), "files", o))) clone(join(kept(key), "files", o), join(at, o));
    }
    const now = new Date();
    utimesSync(kept(key), now, now);
    return true;
  };
  const start = Date.now();
  const key = version();
  if (reuse(key)) return { ok: true, reused: true, seconds: 0, waited: 0 };
  let free = () => {};
  const env = {};
  const times = join(state, "times", `${name}.json`);
  if (task.heavy && !process.env.WORKLANE_HELD) {
    free = await turn(join(state, "queue"), {
      places: settings.places,
      expected: readJson(times)?.seconds ?? 300,
      last,
      waiting: () => console.log(`${name}: waiting for its turn (${settings.places} heavy jobs at once).`),
    });
    env.WORKLANE_HELD = "1";
    for (const v of settings.cores) if (!process.env[v]) env[v] = String(share(settings.places));
  }
  const began = Date.now();
  try {
    if (task.heavy && reuse(key)) return { ok: true, reused: true, seconds: 0, waited: (began - start) / 1000 }; // made meanwhile
    const ok = (await shell(task.run, { cwd: at, env, ...(output ? { stdio: ["ignore", "pipe", "pipe"], output } : {}) })) === 0;
    const seconds = (Date.now() - began) / 1000;
    if (ok) writeJson(times, { seconds });
    // Edited while it ran: the result belongs to neither version.
    if (ok && key && version() === key) keep(task, at, kept(key));
    return { ok, reused: false, seconds, waited: (began - start) / 1000 };
  } finally {
    free();
  }
}

function keep(task, at, to) {
  const part = `${to}.${process.pid}`;
  mkdirSync(part, { recursive: true });
  for (const o of task.outputs ?? []) if (existsSync(join(at, o))) clone(join(at, o), join(part, "files", o));
  writeJson(join(part, "passed.json"), { at: new Date().toISOString() });
  try {
    renameSync(part, to);
  } catch {
    rmSync(part, { recursive: true, force: true }); // another worktree was first
  }
  const all = readdirSync(dirname(to))
    .filter((d) => !d.includes("."))
    .map((d) => ({ d, t: statSync(join(dirname(to), d)).mtimeMs }))
    .sort((a, b) => b.t - a.t);
  for (const { d } of all.slice(KEEP)) rmSync(join(dirname(to), d), { recursive: true, force: true });
}

/** Light tasks that follow each other run together; one that is heavy, or that says `after`, starts a new step. */
export function stepsOf(names, tasks) {
  const steps = [];
  for (const name of names) {
    const alone = (n) => tasks[n].heavy || tasks[n].queued;
    const step = steps.at(-1);
    if (step && !alone(name) && !step.some((n) => alone(n) || (tasks[name].after ?? []).includes(n))) step.push(name);
    else steps.push([name]);
  }
  return steps;
}

const time = (n) => (n < 60 ? `${Math.round(n)} s` : `${Math.floor(n / 60)} min ${Math.round(n % 60)} s`);

/**
 * Runs tasks and stops after the step in which one fails (`all`: goes on to the end). Returns the names of
 * those that failed, or null. `log(text)` gets everything, instead of the terminal.
 */
export async function runTasks(project, names, at, { all = false, log, ...options } = {}) {
  const said = [];
  const wrong = [];
  const say = log ?? ((text) => process.stdout.write(text));
  for (const step of stepsOf(names, project.settings.tasks)) {
    say(`\n▸ ${step.join(", ")}\n`);
    const failed = await Promise.all(
      step.map(async (name) => {
        const parts = [];
        const output = step.length > 1 ? (d) => parts.push(d) : log;
        const r = await runTask(project, name, at, { ...options, output });
        said.push(r.reused ? `${name} already passed` : `${name} ${time(r.seconds)}${r.waited > 2 ? ` (waited ${time(r.waited)})` : ""}`);
        // Together, only what failed is shown: whole, not mixed with the others.
        if (!r.ok && step.length > 1) (log ?? ((text) => process.stderr.write(text)))(`\n── ${name}\n${Buffer.concat(parts)}`);
        return r.ok ? null : name;
      }),
    ).then((all) => all.filter(Boolean).join(", "));
    if (failed) wrong.push(failed);
    if (failed && !all) break;
  }
  if (wrong.length > 0) {
    const text = `\n✗ ${wrong.join(", ")} failed. ${said.join(", ")}.\n`;
    if (log) log(text);
    else process.stderr.write(text);
    return wrong.join(", ");
  }
  say(`\n✓ ${said.join(", ") || "nothing to run"}.\n`);
  return null;
}
