// Permanent worktrees ("lanes"). An agent takes one for a task and gives it back; the folder stays, with
// its builds. Switching branch only rewrites the files that differ, and dates them now, so build
// tools see exactly what changed.
import { execFileSync } from "node:child_process";
import { existsSync, realpathSync, rmSync, statSync } from "node:fs";
import { basename, join } from "node:path";
import { git, readJson, Refused, tryGit, writeJson } from "./project.mjs";
import { forget, overall, stepsIn } from "./progress.mjs";
import { alive, busy, turn } from "./queue.mjs";
import { hashOf, shell } from "./results.mjs";
import { reuseBuilds } from "./reuse.mjs";

export const LANDING = "landing";
export const FULL = "full";

export const laneFolder = (p, name) => join(p.root, p.settings.folder, name);
const record = (p, name) => join(p.state, "lanes", `${name}.json`);
export const laneState = (p, name) => readJson(record(p, name)) ?? {};
const save = (p, name, change) => writeJson(record(p, name), { ...laneState(p, name), ...change });
const names = (p) => Array.from({ length: p.settings.worktrees }, (_, i) => `lane-${i + 1}`);

export const dirty = (dir) => git(dir, "status", "--porcelain");
const contains = (dir, commit, of) => tryGit(dir, "merge-base", "--is-ancestor", of, commit) !== null;

/** Programs whose current folder is in `dir`, without those that started this one or are part of the same command (`… | tail`). */
export function programsIn(dir) {
  let out;
  try {
    out = execFileSync("lsof", ["-w", "-d", "cwd", "-Fpgcn"], { encoding: "utf8", maxBuffer: 1 << 26, stdio: ["ignore", "pipe", "ignore"] });
  } catch (e) {
    out = String(e.stdout ?? "");
  }
  const parents = new Set([process.pid]);
  for (let pid = process.ppid; pid > 1; ) {
    parents.add(pid);
    try {
      pid = Number(execFileSync("ps", ["-o", "ppid=", "-p", String(pid)], { encoding: "utf8" }));
    } catch {
      break;
    }
  }
  const group = Number(execFileSync("ps", ["-o", "pgid=", "-p", String(process.pid)], { encoding: "utf8" }));
  const found = [];
  let pid;
  let ours;
  let command;
  for (const l of out.split("\n")) {
    if (l[0] === "p") pid = Number(l.slice(1));
    if (l[0] === "g") ours = Number(l.slice(1)) === group;
    if (l[0] === "c") command = l.slice(1);
    if (l[0] === "n" && (l.slice(1) === dir || l.slice(1).startsWith(`${dir}/`)) && !parents.has(pid) && !ours) found.push({ pid, command });
  }
  // What only lived for a moment, such as the start of another command, doesn't count.
  if (found.length > 0) execFileSync("sleep", ["0.3"]);
  return found.filter((f) => alive(f.pid)).map((f) => `${f.command} (${f.pid})`);
}

/** Runs the install commands whose files changed since the last time in this lane. */
export async function install(p, name, dir) {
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
}

/** The worktree `name`, made if it doesn't exist, without a branch. */
export function ensure(p, name) {
  const dir = laneFolder(p, name);
  git(p.root, "worktree", "prune");
  if (!existsSync(join(dir, ".git"))) {
    if (existsSync(dir)) throw new Refused(`${dir} exists but is not a worktree: move it away first.`);
    git(p.root, "worktree", "add", "--detach", dir, p.settings.main);
    save(p, name, { installed: {}, branch: null });
  }
  return realpathSync(dir);
}

const only = (p) => turn(join(p.state, "lanes", "lock"), { expected: 1, every: 50 });

/** Takes a free lane for `branch`, made from the main branch unless it exists. Returns its folder. */
export async function take(p, branch) {
  const { main } = p.settings;
  if (tryGit(p.root, "check-ref-format", "--branch", branch) === null || branch === main)
    throw new Refused(`"${branch}" can't be the name of a task's branch.`);
  let name;
  let dir;
  const free = await only(p);
  try {
    const used = git(p.root, "worktree", "list", "--porcelain").split("\n\n").find((w) => w.split("\n").includes(`branch refs/heads/${branch}`));
    if (used) throw new Refused(`${branch} is already open in ${used.split("\n")[0].slice("worktree ".length)}.`);
    const open = names(p).filter((n) => !laneState(p, n).branch);
    // The one given back last has the freshest builds; a new one is made when none is left.
    const at = (n) => (existsSync(laneFolder(p, n)) ? (laneState(p, n).givenAt ?? 0) : -1);
    const problems = [];
    for (const n of open.sort((a, b) => at(b) - at(a))) {
      const d = ensure(p, n);
      // Someone worked in it without taking it: that work is not ours to touch.
      if (dirty(d)) problems.push(`${n}: has uncommitted work, though nobody took it`);
      else if (!git(d, "for-each-ref", "--contains", "HEAD", "--count=1", "refs/heads")) problems.push(`${n}: has commits that no branch holds`);
      else {
        name = n;
        dir = d;
        break;
      }
    }
    if (!name) throw new Refused([`No free worktree (${p.settings.worktrees} in all).`, ...problems, ...describe(p)].join("\n  "));
    const exists = tryGit(dir, "rev-parse", "--verify", "-q", `refs/heads/${branch}`) !== null;
    if (exists) git(dir, "switch", "-q", branch);
    else git(dir, "switch", "-q", "--no-track", "-c", branch, main);
    save(p, name, { branch, takenAt: Date.now(), last: null });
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

/** Gives a lane back. `keep`: leaves a branch that isn't merged, with its commits. */
export async function give(p, name, { keep = false } = {}) {
  const dir = realpathSync(laneFolder(p, name));
  const free = await only(p);
  try {
    if (dirty(dir)) throw new Refused(`${name} has uncommitted work: commit it, or remove what isn't needed.\n${dirty(dir)}`);
    const branch = git(dir, "branch", "--show-current");
    const merged = contains(dir, p.settings.main, "HEAD");
    if (!merged && !(keep && branch))
      throw new Refused(`${branch || name} has commits that are not in ${p.settings.main}: land it, or give it back with --keep, which leaves the branch.`);
    const programs = programsIn(dir);
    if (programs.length > 0) throw new Refused(`Still running in ${name}: ${programs.join(", ")}. Stop what you started there first.`);
    if (branch) {
      git(dir, "switch", "-q", "--detach");
      if (merged) git(p.root, "branch", "-q", "-D", branch); // its commits are in main: checked just above
    }
    save(p, name, { branch: null, givenAt: Date.now(), last: branch ? { branch, merged } : null });
    return { branch, kept: !merged };
  } finally {
    free();
  }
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
    const commits = git(dir, "rev-list", "--count", `${p.settings.main}..HEAD`);
    const changes = dirty(dir).split("\n").filter(Boolean).length;
    const touched = Math.max(s.takenAt, Number(git(dir, "log", "-1", "--format=%ct")) * 1000 * (commits > 0), statSync(git(dir, "rev-parse", "--path-format=absolute", "--git-path", "index")).mtimeMs);
    const old = Date.now() - touched > 24 * 3600_000 ? `; nothing for ${ago(touched)}, maybe forgotten` : "";
    const steps = stepsIn(p, n);
    const far = steps ? `; ${overall(steps)}%, step ${steps.at + 1} of ${steps.steps.length}: ${steps.steps[steps.at]}` : "";
    return `${n}  ${s.branch}, for ${ago(s.takenAt)}: ${commits} commits to land, ${changes} files not committed${far}${old}`;
  });
}

/** Empties the build folders of the lanes nobody has, the oldest first, until `enough()`. */
export function empty(p, enough) {
  const removed = [];
  const open = [...names(p), FULL]
    .filter((n) => existsSync(laneFolder(p, n)) && !laneState(p, n).branch)
    .sort((a, b) => (laneState(p, a).givenAt ?? 0) - (laneState(p, b).givenAt ?? 0));
  for (const n of open) {
    if (enough()) break;
    const dir = realpathSync(laneFolder(p, n));
    if (programsIn(dir).length > 0) continue;
    for (const w of p.settings.warm) {
      // Only what git ignores can be made again.
      if (!existsSync(join(dir, w)) || tryGit(dir, "check-ignore", "-q", w) === null) continue;
      rmSync(join(dir, w), { recursive: true, force: true });
      removed.push(`${n}/${w}`);
    }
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

/** What would be lost or forgotten if the work at `here` ended now: `{ left, merged, waiting, notes }`. */
export function unfinished(p, here, active) {
  const { main } = p.settings;
  const left = [];
  const notes = [];
  const branch = git(here, "branch", "--show-current");
  const files = dirty(here);
  const commits = Number(git(here, "rev-list", "--count", `${main}..HEAD`));
  if (branch === main) {
    if (files) notes.push(`Files not committed in the main checkout. Commit those that are yours:\n${files}`);
    if (active.length > 0) left.push(`still running: ${active.join(", ")}`);
    return { left, notes, merged: false, waiting: false };
  }
  if (files) left.push(`files not committed:\n${files}`);
  if (commits > 0) left.push(`${commits} commits of ${branch || "no branch"} are not in ${main}: forklift land`);
  if (active.length > 0) left.push(`still running: ${active.join(", ")}`);
  const name = basename(here);
  const lane = names(p).includes(name) ? laneState(p, name) : null;
  if (lane?.branch && !files && commits === 0) left.push(`${lane.branch} still has its worktree: forklift give`);
  if (lane?.last && !lane.last.merged) left.push(`${lane.last.branch} was given back without being merged`);
  const steps = stepsIn(p, name);
  if (steps && steps.at < steps.steps.length - 1) left.push(`steps not done: ${steps.steps.slice(steps.at).join(", ")}`);
  const waiting = !files && (commits > 0 || lane?.last?.merged === false);
  return { left, notes, waiting, merged: lane?.last?.merged === true };
}

export { save };
