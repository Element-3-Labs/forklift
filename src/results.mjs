// Runs a task once for each version of what it depends on. Its result is kept under a hash of its
// files, its command and its tools, for every worktree: that it passed, and the files it made.
import { execFileSync, spawn } from "node:child_process";
import { createHash, randomUUID } from "node:crypto";
import { constants, cpSync, existsSync, lstatSync, mkdirSync, readdirSync, readFileSync, readlinkSync, renameSync, rmSync, statSync, utimesSync } from "node:fs";
import { constants as os } from "node:os";
import { basename, dirname, join } from "node:path";
import { comparedWith } from "./branches.mjs";
import { pausing } from "./demo.mjs";
import { lasted, note } from "./events.mjs";
import { failedTests } from "./full.mjs";
import { announce, counter } from "./progress.mjs";
import { placeOf, readJson, Refused, share, Stopped, writeJson } from "./project.mjs";
import { descendants, keepStrays, survivors } from "./programs.mjs";
import { turn } from "./queue.mjs";
import { ahead, askedBy, parse, reporting, some, testsOf, usualTimes } from "./report.mjs";
import { treeOf } from "./rescue.mjs";
import { signFor } from "./say.mjs";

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

/** The signal that stopped a command from outside, from its exit code, or undefined. A crash (SIGSEGV, SIGABRT) is its own fault. */
export const stoppedBy = (code) => ["SIGHUP", "SIGINT", "SIGKILL", "SIGTERM"].find((s) => code === 128 + os.signals[s]);

/**
 * Runs a command, in a shell or as a list of words; resolves with its exit code, 128 and its number for a signal, as shells do.
 * `left(programs)`: hears what it started and still runs, when it was stopped.
 */
export function shell(command, { cwd, env = {}, stdio = "inherit", output = () => {}, left = () => {} }) {
  return new Promise((resolve) => {
    const mark = randomUUID();
    const options = { cwd, stdio, env: { ...process.env, ...env, FORKLIFT_STARTED: mark } };
    let told;
    let known = [];
    const pass = (sig) => {
      if (!told && child.pid) known = descendants(child.pid);
      told = sig; // also when the command then ends well: nothing is to follow it
      child.kill(sig);
    };
    // Before it starts: it may be stopped at once.
    for (const s of ["SIGINT", "SIGTERM"]) process.on(s, pass);
    const child = Array.isArray(command) ? spawn(command[0], command.slice(1), options) : spawn(command, { ...options, shell: true });
    const end = (code) => {
      for (const s of ["SIGINT", "SIGTERM"]) process.off(s, pass);
      resolve(code);
    };
    child.on("error", (e) => {
      console.error(e.message);
      end(127);
    });
    for (const s of [child.stdout, child.stderr]) s?.on("data", output);
    child.on("close", (code, sig) => ended ?? finish(code, sig));
    let ended;
    const finish = async (code, sig) => {
      ended = told || sig ? 128 + os.signals[told ?? sig] : code;
      if (stoppedBy(ended)) left(await survivors(known, `FORKLIFT_STARTED=${mark}`));
      end(ended);
    };
    // What it started may keep its output open, which then never closes.
    child.on("exit", (code, sig) => {
      if (!told && !sig) return;
      setTimeout(() => {
        for (const s of [child.stdout, child.stderr]) s?.destroy();
        if (ended === undefined) finish(code, sig);
      }, 300);
    });
  });
}

/** Copies without taking disk space where the file system can (APFS, btrfs, XFS). */
const clone = (from, to) => {
  mkdirSync(dirname(to), { recursive: true });
  cpSync(from, to, { recursive: true, preserveTimestamps: true, mode: constants.COPYFILE_FICLONE, verbatimSymlinks: true });
};

// The shell's own `test -e file` is none.
const CONDITION = /(?:^|[;&|(!]|\s-\w*c\s|\b(?:if|until|while|then|do|else)\s)\s*test\s/g;
/** Whether a command runs tests, from its name and its words. */
export const runsTests = (name, command) => /(?:^|[^a-z])(?:tests?|specs?|e2e|playwright|cypress|pytest|vitest|jest)(?:[^a-z]|$)/i.test(`${name} ; ${command.replace(CONDITION, " ")}`);

/**
 * A place for heavy work in the checkout `at`. Two test runs there go one after the other, whatever the free places: they share folders
 * for results, and servers. `tests`: whether it runs some. Returns what gives the place back.
 */
async function placeFor({ settings, state }, at, name, { tests, expected, last }) {
  const first = !tests
    ? () => {}
    : await turn(join(state, "tests", basename(at)), { expected, last, waiting: () => console.log(`${name}: waiting for the other tests of this worktree.`) });
  const free = await turn(join(state, "queue"), {
    places: settings.places,
    expected,
    last,
    waiting: () => console.log(`${name}: waiting for its turn (${settings.places} heavy jobs at once).`),
  });
  return () => {
    free();
    first();
  };
}

/** Whether a task may run other tests each time, so that its last run tells nothing about this one. */
const varies = ({ settings }, name, before) => {
  const task = settings.tasks[name];
  return !task.inputs && !onlyFull(settings).includes(name) && (before?.tests > 0 || runsTests(name, task.run));
};

/** The tasks that only the full run does: they run every test, whatever changed. */
export const onlyFull = ({ full, check }) => full.filter((n) => !check.includes(n));

/** Refuses these tasks, or the command of one, in the worktree of a task: that runs the tests about its change, and those that failed. */
export function notInLane(p, { names = [], command }) {
  if (!/^lane-\d+$/.test(placeOf(p, p.here).FORKLIFT_LANE)) return;
  const wrong = onlyFull(p.settings).filter((n) => names.includes(n) || p.settings.tasks[n].run === command);
  if (wrong.length > 0)
    throw new Refused(`${wrong.join(", ")} is only for the full run: a task runs the tests about its change, and those that failed (forklift check). Everything runs before a release is published, or when the person asks for it (forklift full).`);
}

/**
 * Runs the task `name` in the checkout `at`. `base`: the branch that its changes are compared with, when it isn't the one it came from. `limit`: the seconds
 * that its tests may take, `again`: the names of tests to run whatever changed, instead of those that failed. Returns `{ ok, reused, seconds, waited, report }`.
 */
export async function runTask(project, name, at, { last = false, output, of, then, unknown, demo, base, limit, again } = {}) {
  const { settings, state, cache } = project;
  const task = settings.tasks[name];
  const version = () => {
    if (!task.inputs) return null; // it decides by itself what to run again
    const tools = (task.tools ?? []).map((t) => execFileSync(t, { cwd: at, shell: true, encoding: "utf8" }));
    // What failed in the full run is to be run, also where the same files passed before.
    return hashOf(at, task.inputs, [task.run, ...tools, ...(env.FORKLIFT_FAILED ? [env.FORKLIFT_FAILED] : [])]);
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
  const times = join(state, "times", `${name}.json`);
  const env = { ...placeOf(project, at), FORKLIFT_BASE: base ?? comparedWith(project, at) };
  // The full run does everything anyway, and must not depend on the one before.
  env.FORKLIFT_FAILED = again ? again.join("\n") : env.FORKLIFT_LANE === "full" ? "" : failedTests(project).join("\n");
  env.FORKLIFT_LIMIT = limit === undefined ? "" : String(Math.max(0, Math.round(limit)));
  const key = version();
  const before = readJson(times);
  const skipped = (waited) => {
    note(project, { kind: "task", name, where: basename(at), ok: true, reused: true, waited, before: before?.seconds });
    return { ok: true, reused: true, seconds: 0, waited, report: parse((readJson(join(kept(key), "passed.json"))?.tests ?? []).map((n) => `passed\t${n}`).join("\n")) };
  };
  if (reuse(key)) return skipped(0);
  let free = () => {};
  // Nobody edits in these two: what only speeds up the next edit is left out.
  if (["landing", "full"].includes(env.FORKLIFT_LANE)) for (const [v, value] of Object.entries(settings.checkEnv)) env[v] = process.env[v] || String(value);
  const id = randomUUID();
  const other = varies(project, name, before);
  const news = announce(project, name, at, { id, of, then, unknown, varies: other, waiting: !!task.heavy && !process.env.FORKLIFT_HELD, ...(task.queued || other ? {} : { expected: before?.seconds, before: before?.tests }) });
  env.FORKLIFT_RUN = id;
  if (last) env.FORKLIFT_LAST = "1";
  if (task.heavy && !process.env.FORKLIFT_HELD) {
    free = await placeFor(project, at, name, { tests: before?.tests > 0 || runsTests(name, task.run), expected: before?.seconds ?? 300, last });
    env.FORKLIFT_HELD = "1";
    for (const v of settings.cores) if (!process.env[v]) env[v] = String(share(settings.places));
  }
  const began = Date.now();
  news.update({ waiting: false, startedAt: began }, true);
  let strays = "";
  const left = (programs) => { strays = keepStrays(project, name, programs); };
  const told = reporting(project);
  const usualOf = usualTimes(project);
  let since;
  const watch = setInterval(() => {
    const tests = ahead(told.read(), usualOf);
    if (tests) news.update({ tests: { ...tests, since: (since ??= Date.now()) } });
  }, 1000);
  Object.assign(env, told.env);
  try {
    if (task.heavy && reuse(key)) return skipped((began - start) / 1000); // made meanwhile
    await demo?.pause(name);
    const { code, tests, named } = await followed(task.run, { cwd: at, env, output, pattern: task.progress, news, left });
    const report = told.read();
    const later = [...report.later.keys()];
    // Without a limit, a test that is left out is a test that nobody hears of.
    const unasked = code === 0 && limit === undefined && later.length > 0;
    if (unasked) (output ?? ((x) => process.stderr.write(x)))(Buffer.from(`${name} left ${testsOf(later.length)} for later (${some(later)}), without a limit (FORKLIFT_LIMIT): it has to run them.\n`));
    const ok = code === 0 && !unasked;
    const seconds = (Date.now() - began) / 1000;
    const stopped = stoppedBy(code);
    if (stopped) {
      note(project, { kind: "stopped", name, where: basename(at), by: stopped, seconds });
      return { ok, stopped, strays, reused: false, seconds, waited: (began - start) / 1000 };
    }
    if (ok && later.length === 0 && telling(before, tests)) writeJson(times, { seconds, tests });
    // The same code may pass once and fail once: that is known by its tree.
    const asked = askedBy(report, usualTimes(project)).slice(0, 20);
    const tree = tests || !ok ? treeOf(at) : undefined;
    note(project, { kind: "task", name, where: basename(at), ok, seconds, waited: (began - start) / 1000, tests, tree, ...named, ...(asked.length > 0 ? { asked } : {}), ...(report.failed.size > 0 && !(named?.failed.length > 0) ? { failed: [...report.failed.keys()].slice(0, 50) } : {}) });
    // Edited while it ran: the result belongs to neither version. What left tests for later didn't pass as a whole.
    if (ok && later.length === 0 && key && version() === key) keep(task, at, kept(key), [...report.passed.keys()]);
    return { ok, reused: false, seconds, waited: (began - start) / 1000, usual: later.length > 0 || other ? undefined : before?.seconds, report };
  } finally {
    clearInterval(watch);
    told.end();
    news.end();
    free();
  }
}

/** Runs a command and tells how far it is. In a terminal the output goes there as it is, and isn't counted. */
async function followed(command, { cwd, env, output, pattern, news, left }) {
  if (!output && process.stdout.isTTY) return { code: await shell(command, { cwd, env, left }) };
  const count = counter(pattern);
  let firstAt;
  const read = (d) => {
    (output ?? ((x) => process.stdout.write(x)))(d);
    count.read(String(d));
    if (!firstAt && count.seen.done > 0) firstAt = Date.now();
    news.update({ ...count.seen, firstAt });
  };
  const code = await shell(command, { cwd, env, stdio: ["ignore", "pipe", "pipe"], output: read, left });
  return { code, tests: count.seen.done || undefined, named: count.named() };
}

/** Runs `words` in the project's queue. Inside a command that has a place already, they run at once. */
export async function queued(project, words, { name = words.slice(0, 2).join(" "), expected, last = false } = {}) {
  const { settings, state, here } = project;
  if (process.env.FORKLIFT_HELD) return shell(words, { cwd: process.cwd() });
  const times = join(state, "times", `queue-${name.replace(/[^\w-]+/g, "_").slice(0, 60)}.json`);
  const before = readJson(times);
  const seconds = expected ?? before?.seconds;
  const asked = Date.now();
  // The same words may choose other tests each time.
  const other = !expected && (before?.tests > 0 || runsTests(name, words.join(" ")));
  const news = announce(project, name, here, { waiting: true, varies: other, ...(other ? {} : { expected: seconds }) });
  const env = { ...placeOf(project, here), FORKLIFT_BASE: comparedWith(project, here), FORKLIFT_HELD: "1" };
  const free = await placeFor(project, here, name, { tests: before?.tests > 0 || runsTests(name, words.join(" ")), expected: seconds ?? 300, last: last || process.env.FORKLIFT_LAST === "1" });
  for (const v of settings.cores) if (!process.env[v]) env[v] = String(share(settings.places));
  const began = Date.now();
  news.update({ waiting: false, startedAt: began }, true);
  try {
    // Within a task, the task counts.
    const inside = process.env.FORKLIFT_RUN;
    let strays = "";
    const left = (programs) => { strays = keepStrays(project, name, programs); };
    const { code, tests, named } = inside ? { code: await shell(words, { cwd: process.cwd(), env, left }) } : await followed(words, { cwd: process.cwd(), env, news, left });
    const took = (Date.now() - began) / 1000;
    if (code === 0 && telling(before, tests)) writeJson(times, { seconds: took, tests });
    const stopped = stoppedBy(code);
    if (stopped) {
      if (!inside) note(project, { kind: "stopped", name, where: basename(here), by: stopped, seconds: took });
      console.error(`${name} was stopped from outside (${stopped}) after ${lasted(took)}: it did not fail.`);
      if (strays) console.error(strays);
      return code;
    }
    if (!inside) note(project, { kind: "task", name, where: basename(here), ok: code === 0, seconds: took, waited: (began - asked) / 1000, tests, ...named });
    if (!inside && took >= 10) console.error(`${name} ${code === 0 ? "took" : "failed after"} ${lasted(took)}${code === 0 && !other ? usually(took, before?.seconds) : ""}.`);
    return code;
  } finally {
    news.end();
    free();
  }
}

function keep(task, at, to, tests) {
  const part = `${to}.${process.pid}`;
  mkdirSync(part, { recursive: true });
  for (const o of task.outputs ?? []) if (existsSync(join(at, o))) clone(join(at, o), join(part, "files", o));
  writeJson(join(part, "passed.json"), { at: new Date().toISOString(), tests });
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

/** Whether a run says how long the next may take: not one that ran no test because they had all passed. */
const telling = (before, tests) => tests > 0 || !(before?.tests > 0);

/** The usual time, when this one is far from it: both long enough to matter. */
const usually = (seconds, usual) => (usual && Math.max(seconds, usual) >= 10 && (seconds > usual * 1.5 || seconds < usual / 1.5) ? `, last time ${lasted(usual)}` : "");

/**
 * Runs tasks and stops after the step in which one fails (`all`: goes on to the end). Returns the names of
 * those that failed, or null; throws `Stopped` when one was stopped. `log(text)` gets everything, instead of the terminal.
 * `limit`: the seconds that all of them may take, without their waits. `heard(name, result)` gets what each one ended with.
 */
export async function runTasks(project, names, at, { all = false, log, limit, heard = () => {}, ...options } = {}) {
  const said = [];
  const wrong = [];
  const halted = [];
  const strays = [];
  const say = log ?? ((text) => process.stdout.write(signFor(process.stdout, text)));
  const timesOf = (name) => readJson(join(project.state, "times", `${name}.json`));
  const usual = (name) => timesOf(name)?.seconds ?? 0;
  const guessed = (name) => usual(name) > 0 && !varies(project, name, timesOf(name));
  const steps = stepsOf(names, project.settings.tasks);
  let spent = 0;
  for (const [i, step] of steps.entries()) {
    let longest = 0;
    const next = steps.slice(i + 1);
    const add = (of) => next.reduce((s, names) => s + Math.max(...names.map(of)), 0);
    const then = add((n) => (guessed(n) ? usual(n) : 0));
    const unknown = next.flat().filter((n) => !guessed(n));
    say(`\n▸ ${step.join(", ")}\n`);
    const demo = pausing(project, at);
    const failed = await Promise.all(
      step.map(async (name) => {
        const parts = [];
        const output = step.length > 1 ? (d) => parts.push(d) : log;
        const of = names.length > 1 ? `${names.indexOf(name) + 1} of ${names.length}` : undefined;
        const r = await runTask(project, name, at, { ...options, output, of, then, unknown, demo, limit: limit === undefined ? undefined : limit - spent - add(usual) });
        heard(name, r);
        longest = Math.max(longest, r.seconds);
        if (r.stopped) {
          halted.push(`"${name}" was stopped from outside (${r.stopped})`);
          if (r.strays) strays.push(r.strays);
          return null;
        }
        said.push(r.reused ? `${name} already passed` : `${name} ${lasted(r.seconds)}${r.ok ? usually(r.seconds, r.usual) : ""}${r.waited > 2 ? ` (waited ${lasted(r.waited)})` : ""}`);
        // Together, only what failed is shown: whole, not mixed with the others.
        if (!r.ok && step.length > 1) (log ?? ((text) => process.stderr.write(signFor(process.stderr, text))))(`\n── ${name}\n${Buffer.concat(parts)}`);
        return r.ok ? null : name;
      }),
    ).then((all) => all.filter(Boolean).join(", ")).finally(demo.resume);
    spent += longest;
    if (failed) wrong.push(failed);
    if (halted.length > 0 || (failed && !all)) break;
  }
  if (wrong.length > 0) {
    const text = `\n✗ ${wrong.join(", ")} failed. ${said.join(", ")}.\n`;
    if (log) log(text);
    else process.stderr.write(signFor(process.stderr, text));
  }
  if (halted.length > 0) throw new Stopped(`${halted.join(", ")} before it ended: that says nothing about the code.${strays.map((s) => `\n${s}`).join("")}`);
  if (wrong.length > 0) {
    return wrong.join(", ");
  }
  say(`\n✓ ${said.join(", ") || "nothing to run"}.\n`);
  return null;
}
