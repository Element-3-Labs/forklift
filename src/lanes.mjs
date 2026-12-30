// Permanent worktrees ("lanes"). An agent takes one for a task and gives it back; the folder stays, with
// its builds. Switching branch only rewrites the files that differ, and dates them now, so build
// tools see exactly what changed.
import { randomUUID } from "node:crypto";
import { existsSync, readFileSync, realpathSync, rmSync, statSync } from "node:fs";
import { basename, join } from "node:path";
import { spawn } from "node:child_process";
import { setTimeout as sleep } from "node:timers/promises";
import { baseOf, checkName, mergedInto, ownCommits, removeBranch, targets, working } from "./branches.mjs";
import { demoOf, stopDemo } from "./demo.mjs";
import { MADE } from "./presets.mjs";
import { git, openAt, readJson, Refused, tryGit, worktrees, writeJson } from "./project.mjs";
import { note } from "./events.mjs";
import { notify } from "./notify.mjs";
import { programsIn } from "./programs.mjs";
import { announce, forget, overall, stepsIn } from "./progress.mjs";
import { alive, busy, turn } from "./queue.mjs";
import { hashOf, runTasks, shell } from "./results.mjs";
import { save as keepWork } from "./rescue.mjs";
import { reuseBuilds } from "./reuse.mjs";

export const LANDING = "landing";
export const FULL = "full";

export const laneFolder = (p, name) => join(p.root, p.settings.folder, name);
const record = (p, name) => join(p.state, "lanes", `${name}.json`);
export const laneState = (p, name) => readJson(record(p, name)) ?? {};
const save = (p, name, change) => writeJson(record(p, name), { ...laneState(p, name), ...change });
const names = (p) => Array.from({ length: p.settings.worktrees }, (_, i) => `lane-${i + 1}`);

export const dirty = (dir) => git(dir, "status", "--porcelain");

/** Runs the install commands whose files changed since the last time in this lane. */
export async function install(p, name, dir) {
  // It can take minutes in a new worktree: whoever follows sees it.
  const news = announce(p, "install", dir, { id: randomUUID() });
  try {
    const done = laneState(p, name).installed ?? {};
    for (const { when, run } of p.settings.install) {
      const key = hashOf(dir, when);
      if (done[run] === key) continue;
      if ((await shell(run, { cwd: dir, stdio: ["ignore", process.stderr, process.stderr] })) !== 0)
        throw new Refused(`"${run}" failed in ${dir}.`);
      done[run] = key;
      save(p, name, { installed: done });
    }
    await reuseBuilds(p, dir);
  } finally {
    news.end();
  }
}

/** The worktree `name`, made if it doesn't exist, without a branch. */
export function ensure(p, name) {
  const dir = laneFolder(p, name);
  git(p.root, "worktree", "prune");
  if (!existsSync(join(dir, ".git"))) {
    if (existsSync(dir)) throw new Refused(`${dir} exists but is not a worktree: move it away first.`);
    git(p.root, "worktree", "add", "--detach", dir, working(p));
    save(p, name, { installed: {}, branch: null });
  }
  return realpathSync(dir);
}

/** Stops the preparation of a lane that someone needs now. It runs in a group of its own. */
async function stopWarming(p, name) {
  const { warming } = laneState(p, name);
  if (!warming) return;
  for (let i = 0; alive(warming) && i < 100; i++) {
    try {
      process.kill(-warming, i < 50 ? "SIGTERM" : "SIGKILL");
    } catch {}
    await sleep(50);
  }
  save(p, name, { warming: null });
}

/** Starts to prepare a lane in the background, for whoever takes it next. */
export function startWarming(p, name) {
  if (p.settings.prepare.length === 0 || process.env.CI) return;
  const child = spawn(process.execPath, [process.argv[1], "warm", name], { cwd: p.root, detached: true, stdio: "ignore" });
  child.unref();
}

/** Puts the free lane `name` on main, and runs the tasks of `prepare` there when nobody else needs the computer. */
export async function warm(p, name) {
  if (!names(p).includes(name) || !existsSync(join(laneFolder(p, name), ".git"))) throw new Refused(`${name} is not a worktree of this project.`);
  const dir = realpathSync(laneFolder(p, name));
  const free = await only(p);
  try {
    const s = laneState(p, name);
    if (s.branch || (s.warming && s.warming !== process.pid && alive(s.warming)) || dirty(dir)) return false;
    save(p, name, { warming: process.pid });
    if (git(dir, "for-each-ref", "--contains", "HEAD", "--count=1", "refs/heads")) git(dir, "switch", "-q", "--detach", working(p));
  } finally {
    free();
  }
  try {
    await install(p, name, dir);
    return (await runTasks(p, p.settings.prepare, dir, { last: true })) === null;
  } finally {
    if (laneState(p, name).warming === process.pid) save(p, name, { warming: null });
  }
}

const only = (p) => turn(join(p.state, "lanes", "lock"), { expected: 1, every: 50 });

/** Takes a free lane for `branch`, made from the release or main (`from`) unless it exists. Returns its folder. */
export async function take(p, branch, { from } = {}) {
  const { main } = p.settings;
  if (tryGit(p.root, "check-ref-format", "--branch", branch) === null || branch === main)
    throw new Refused(`"${branch}" can't be the name of a task's branch.`);
  checkName(p, branch);
  const exists = tryGit(p.root, "rev-parse", "--verify", "-q", `refs/heads/${branch}`) !== null;
  if (exists && from) throw new Refused(`${branch} exists already: without --from, it goes on where it was.`);
  const base = exists ? null : baseOf(p, branch, from);
  let name;
  let dir;
  const free = await only(p);
  try {
    const used = openAt(p.root, branch);
    if (used) throw new Refused(`${branch} is already open in ${used}.`);
    const open = names(p).filter((n) => !laneState(p, n).branch);
    // The one given back last has the freshest builds; a new one is made when none is left.
    const at = (n) => (existsSync(laneFolder(p, n)) ? (laneState(p, n).givenAt ?? 0) : -1);
    const warming = (n) => alive(laneState(p, n).warming ?? 0);
    const problems = [];
    for (const n of open.sort((a, b) => warming(a) - warming(b) || at(b) - at(a))) {
      const d = ensure(p, n);
      if (laneState(p, n).warming) await stopWarming(p, n);
      // Someone worked in it without taking it: that work is not ours to touch.
      if (dirty(d)) problems.push(`${n}: has uncommitted work, though nobody took it`);
      else if (!git(d, "for-each-ref", "--contains", "HEAD", "--count=1", "refs/heads")) problems.push(`${n}: has commits that no branch holds`);
      else {
        name = n;
        dir = d;
        break;
      }
    }
    if (!name) {
      notify(p, "taken", `${branch} can't start: no worktree is free (${p.settings.worktrees} in all)`, { once: 10 });
      throw new Refused([`No free worktree (${p.settings.worktrees} in all).`, ...problems, ...describe(p)].join("\n  "));
    }
    if (exists) git(dir, "switch", "-q", branch);
    else git(dir, "switch", "-q", "--no-track", "-c", branch, base);
    save(p, name, { branch, takenAt: Date.now(), last: null, asked: null });
    forget(p, name);
  } finally {
    free();
  }
  await install(p, name, dir);
  return dir;
}

/** The lane that a folder is in. */
export function laneAt(p, here) {
  const name = basename(here);
  if (!names(p).includes(name) || !existsSync(laneFolder(p, name)) || realpathSync(laneFolder(p, name)) !== here)
    throw new Refused(`${here} is not one of the worktrees of forklift: run this from one (forklift status).`);
  return name;
}

/** Gives a lane back, and removes its branch once merged, also on the server. `keep`: leaves one that isn't merged, with its commits. */
export async function give(p, name, { keep = false } = {}) {
  const dir = realpathSync(laneFolder(p, name));
  const free = await only(p);
  let branch;
  let merged;
  let there = () => "";
  try {
    if (dirty(dir)) throw new Refused(`${name} has uncommitted work: commit it, or remove what isn't needed.\n${dirty(dir)}`);
    branch = git(dir, "branch", "--show-current");
    const into = mergedInto(p, git(dir, "rev-parse", "HEAD"));
    merged = Boolean(into);
    if (!merged && !(keep && branch))
      throw new Refused(`${branch || name} has commits that are not in ${targets(p).join(" or ")}: land it, or give it back with --keep, which leaves the branch.`);
    await stopDemo(p, name);
    const programs = programsIn(dir);
    if (programs.length > 0) throw new Refused(`Still running in ${name}: ${programs.join(", ")}. Stop what you started there first.`);
    if (branch) {
      git(dir, "switch", "-q", "--detach");
      if (merged) there = removeBranch(p, branch); // its commits are in main or a release: checked just above
    }
    save(p, name, { branch: null, givenAt: Date.now(), last: branch ? { branch, merged, into } : null, asked: null });
  } finally {
    free();
  }
  return { branch, kept: !merged, there: there() };
}

const ago = (t) => {
  const m = Math.round((Date.now() - t) / 60_000);
  return m < 60 ? `${m} min` : m < 2880 ? `${Math.round(m / 60)} h` : `${Math.round(m / 1440)} days`;
};

/** A line for each lane: what it is used for, and what looks forgotten. */
export function describe(p) {
  return names(p).map((n) => {
    const dir = laneFolder(p, n);
    if (!existsSync(join(dir, ".git"))) return `${n}  not made yet`;
    const s = laneState(p, n);
    if (!s.branch) return `${n}  free${dirty(dir) ? ", but has uncommitted work" : ""}`;
    const head = git(dir, "rev-parse", "HEAD");
    const commits = ownCommits(p, head);
    const demo = demoOf(p, n);
    const asks = `${commits > 0 && s.asked === head ? "; WAITS FOR YOUR VALIDATION" : ""}${demo ? `; demo: ${demo.url}` : ""}`;
    const changes = dirty(dir).split("\n").filter(Boolean).length;
    const touched = Math.max(s.takenAt, Number(git(dir, "log", "-1", "--format=%ct")) * 1000 * (commits > 0), statSync(git(dir, "rev-parse", "--path-format=absolute", "--git-path", "index")).mtimeMs);
    const old = Date.now() - touched > 24 * 3600_000 ? `; nothing for ${ago(touched)}, maybe forgotten` : "";
    const steps = stepsIn(p, n);
    const far = steps ? `; ${overall(steps)}%, step ${steps.at + 1} of ${steps.steps.length}: ${steps.steps[steps.at]}` : "";
    return `${n}  ${s.branch}, for ${ago(s.takenAt)}: ${commits} commits to land, ${changes} files not committed${far}${asks}${old}`;
  });
}

/** Removes those of `folders` that git ignores and holds nothing of: only they can be made again. Returns them. `look`: only says their paths. */
export function emptyIn(dir, folders, { look = false } = {}) {
  const there = folders.filter((w) => existsSync(join(dir, w)) && tryGit(dir, "check-ignore", "-q", w) !== null && git(dir, "ls-files", "--", w) === "");
  if (look) return there.map((w) => join(dir, w));
  for (const w of there) rmSync(join(dir, w), { recursive: true, force: true });
  return there;
}

/** The lanes that nobody has and where nothing runs, the one given back first in front. */
export const freeLanes = (p) =>
  [...names(p), FULL]
    .filter((n) => existsSync(laneFolder(p, n)) && !laneState(p, n).branch && programsIn(realpathSync(laneFolder(p, n))).length === 0)
    .sort((a, b) => (laneState(p, a).givenAt ?? 0) - (laneState(p, b).givenAt ?? 0));

/** Empties the build folders of the lanes nobody has, the oldest first, until `enough()`. */
export function empty(p, enough) {
  const removed = [];
  for (const n of freeLanes(p)) {
    if (enough()) break;
    const dir = realpathSync(laneFolder(p, n));
    removed.push(...emptyIn(dir, p.settings.warm).map((w) => `${n}/${w}`));
    save(p, n, { installed: {} });
  }
  return removed;
}

/** Removes every worktree that nobody uses; the next task makes a new one. Returns `{ removed, kept }`. */
export async function removeAll(p) {
  const removed = [];
  const kept = [];
  const free = await only(p);
  try {
    for (const n of [...names(p), LANDING, FULL]) {
      if (!existsSync(join(laneFolder(p, n), ".git"))) continue;
      const dir = realpathSync(laneFolder(p, n));
      const { branch } = laneState(p, n);
      const programs = programsIn(dir);
      const why = branch
        ? `${branch} is in progress there`
        : dirty(dir)
          ? "it has uncommitted work"
          : !git(dir, "for-each-ref", "--contains", "HEAD", "--count=1", "refs/heads") && n !== LANDING
            ? "it has commits that no branch holds"
            : programs.length > 0
              ? `still running there: ${programs.join(", ")}`
              : [LANDING, FULL].includes(n) && busy(join(p.state, n)).working.length > 0
                ? "it is at work"
                : null;
      if (why) {
        kept.push(`${n}: ${why}`);
        continue;
      }
      git(p.root, "worktree", "remove", "--force", dir); // --force: for the ignored files, all looked at above
      save(p, n, { installed: {}, branch: null });
      removed.push(n);
    }
  } finally {
    free();
  }
  return { removed, kept };
}

/** Whether both are files with the same content, such as a `.env` copied from the main checkout. */
const alike = (a, b) => [a, b].every((f) => existsSync(f) && statSync(f).isFile()) && readFileSync(a).equals(readFileSync(b));

/** Removes any worktree of the project, after saving what isn't committed or that no branch holds. Returns `{ id, branch }`. */
export async function remove(p, which, { ignored = false } = {}) {
  const all = worktrees(p.root).map((w) => w.dir);
  const dir = all.find((d) => d === which || basename(d) === which || (existsSync(which) && existsSync(d) && realpathSync(d) === realpathSync(which)));
  if (!dir) throw new Refused(`No worktree "${which}": there are ${all.slice(1).map((d) => basename(d)).join(", ") || "none"}.`);
  if (dir === all[0]) throw new Refused("That is the main checkout.");
  const name = basename(dir);
  if (process.cwd() === dir || process.cwd().startsWith(`${dir}/`)) throw new Refused(`You are in ${name}: leave it first.`);
  const free = await only(p);
  try {
    const running = programsIn(realpathSync(dir));
    if (running.length > 0) throw new Refused(`Still running in ${name}: ${running.join(", ")}. Stop them first.`);
    // Git doesn't know these, so they can't be saved: only what is known to be made again goes without asking.
    const again = [...p.settings.warm, ...Object.values(p.settings.tasks).flatMap((t) => t.outputs ?? [])];
    const lost = git(dir, "status", "--porcelain", "--ignored").split("\n").filter((l) => l.startsWith("!! ")).map((l) => l.slice(3).replace(/\/$/, ""))
      .filter((f) => !MADE.test(f) && !alike(join(dir, f), join(p.root, f)) && !again.some((a) => f === a || f.startsWith(`${a}/`)));
    if (lost.length > 0 && !ignored) throw new Refused(`${name} holds files that git ignores, and that can't be saved:\n${lost.map((f) => `  ${f}`).join("\n")}\nLook at them. To remove them too: forklift remove ${name} --ignored`);
    const branch = git(dir, "branch", "--show-current");
    const id = keepWork(p, dir, name);
    git(p.root, "worktree", "remove", "--force", dir); // saved just above
    if (dir === laneFolder(p, name)) {
      save(p, name, { installed: {}, branch: null });
      forget(p, name);
    }
    return { name, id, branch };
  } finally {
    free();
  }
}

/** What would be lost or forgotten if the work at `here` ended now: `{ left, merged, waiting, notes }`. */
export function unfinished(p, here, active) {
  const { flow } = p.settings;
  const into = targets(p);
  const left = [];
  const notes = [];
  const branch = git(here, "branch", "--show-current");
  const files = dirty(here);
  const commits = ownCommits(p, git(here, "rev-parse", "HEAD"));
  if (into.includes(branch)) {
    if (files) notes.push(`Files not committed in the main checkout. Commit those that are yours:\n${files}`);
    if (active.length > 0) left.push(`still running: ${active.join(", ")}`);
    return { left, notes, merged: false, waiting: false, validate: false };
  }
  if (files) left.push(`files not committed:\n${files}`);
  const validate = flow && !files && commits > 0 && active.length === 0;
  if (commits > 0)
    left.push(`${commits} commits of ${branch || "no branch"} are not in ${into.join(" or ")}: ${flow ? "the person tries them and says where to merge them (end with **WAITING FOR VALIDATION**)" : "forklift land"}`);
  if (active.length > 0) left.push(`still running: ${active.join(", ")}`);
  const name = basename(here);
  const lane = names(p).includes(name) ? laneState(p, name) : null;
  if (lane?.branch && !files && commits === 0) left.push(`${lane.branch} still has its worktree: forklift give`);
  if (lane?.last && !lane.last.merged) left.push(`${lane.last.branch} was given back without being merged`);
  const steps = stepsIn(p, name);
  if (steps && steps.at < steps.steps.length - 1) left.push(`steps not done: ${steps.steps.slice(steps.at).join(", ")}`);
  const waiting = !files && (commits > 0 || lane?.last?.merged === false);
  return { left, notes, waiting, validate, merged: lane?.last?.merged === true };
}

export { save };
