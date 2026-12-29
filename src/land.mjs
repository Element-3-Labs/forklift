// Merges in turn. One branch at a time is put on top of the main branch in a worktree of its own, checked
// there, and only then becomes the main branch: main never holds a version that wasn't checked.
import { closeSync, mkdirSync, openSync, writeSync } from "node:fs";
import { join } from "node:path";
import { dirty, ensure, FULL, install, LANDING, laneState, programsIn, save } from "./lanes.mjs";
import { git, Refused, settings, tryGit } from "./project.mjs";
import { turn } from "./queue.mjs";
import { runTasks } from "./results.mjs";

/** Moves main to `commit`, also in the checkout that has it open, whose own changes are left alone. */
function forward(p, commit, from) {
  const { main } = p.settings;
  const open = git(p.root, "worktree", "list", "--porcelain").split("\n\n").find((w) => w.split("\n").includes(`branch refs/heads/${main}`));
  if (git(p.root, "rev-parse", main) !== from) return false;
  if (!open) return tryGit(p.root, "update-ref", `refs/heads/${main}`, commit, from) !== null;
  const dir = open.split("\n")[0].slice("worktree ".length);
  try {
    git(dir, "merge", "-q", "--ff-only", commit);
    return true;
  } catch (e) {
    if (git(p.root, "rev-parse", main) !== from) return false; // moved meanwhile: start again
    throw new Refused(`Checked, but ${dir} has changes of its own in the same files, so ${main} can't move:\n${String(e.stderr).trim()}`);
  }
}

/** The branch's commits on top of main, in the landing worktree. Only the files they change are written. */
function place(p, dir, tip) {
  const { main } = p.settings;
  const from = git(p.root, "rev-parse", main);
  // What a stopped landing left there; nobody works in this worktree.
  tryGit(dir, "cherry-pick", "--abort");
  git(dir, "reset", "-q", "--hard");
  git(dir, "clean", "-qfd");
  git(dir, "switch", "-q", "--detach", from);
  const commits = git(dir, "rev-list", "--count", `${from}..${tip}`);
  if (commits === "0") return { from, commit: from, commits: 0 };
  if (git(dir, "rev-list", "--merges", `${from}..${tip}`))
    throw new Refused(`The branch holds merge commits: rebase it on ${main} first (git rebase ${main}).`);
  if (git(dir, "merge-base", from, tip) === from) git(dir, "switch", "-q", "--detach", tip);
  else {
    try {
      git(dir, "cherry-pick", "--empty=drop", `${from}..${tip}`);
    } catch {
      const files = git(dir, "diff", "--name-only", "--diff-filter=U");
      tryGit(dir, "cherry-pick", "--abort");
      throw new Refused(`Conflicts with ${main}: run "git rebase ${main}" in your worktree, solve them, then land again.\n${files}`);
    }
  }
  return { from, commit: git(dir, "rev-parse", "HEAD"), commits: Number(commits) };
}

/** Lands the branch of the checkout at `here`. Returns the commit that main is now at. */
export async function land(p, here, { fix = false, wait = () => {} } = {}) {
  const { main } = p.settings;
  const branch = git(here, "branch", "--show-current");
  if (!branch || branch === main) throw new Refused(`Land from the worktree of a task: ${here} is on ${branch || "no branch"}.`);
  if (dirty(here)) throw new Refused(`Commit your work first:\n${dirty(here)}`);
  const tip = git(here, "rev-parse", "HEAD");
  const free = await turn(join(p.state, "landing"), { expected: 1, waiting: wait });
  try {
    const full = laneState(p, FULL).result;
    if (full && !full.ok && !fix)
      throw new Refused(`The full checks fail on ${main} since ${full.commit.slice(0, 8)} (${full.failed}). Repair that first: land the repair with --fix.`);
    const dir = ensure(p, LANDING);
    // The checks of a landing that was killed may still run there.
    for (let i = 0; programsIn(dir).length > 0; i++) {
      if (i === 60) throw new Refused(`Still running in ${dir}: ${programsIn(dir).join(", ")}. Stop them, then land again.`);
      await new Promise((r) => setTimeout(r, 1000));
    }
    for (let i = 0; i < 5; i++) {
      const { from, commit, commits } = place(p, dir, tip);
      if (commits === 0 || commit === from) throw new Refused(`${branch} has nothing that is not in ${main} already.`);
      // The settings that the branch brings: a new check applies to the change that adds it.
      const mine = { ...p, settings: { ...settings(dir), folder: p.settings.folder } };
      await install(mine, LANDING, dir);
      const failed = await runTasks(mine, mine.settings.check, dir);
      if (failed) throw new Refused(`${branch} was not landed: "${failed}" fails once it is on top of ${main}. ${main} did not change.`);
      if (dirty(dir)) throw new Refused(`The checks changed files that git keeps: commit them in your worktree, then land again.\n${dirty(dir)}`);
      if (!forward(p, commit, from)) {
        console.log(`${main} moved meanwhile: checking again on top of it.`);
        continue;
      }
      save(p, LANDING, { landed: { branch, commit, at: Date.now() } });
      // The task's branch follows, unless work went on there.
      const same = git(here, "rev-parse", "HEAD") === tip && !dirty(here);
      if (same) git(here, "reset", "-q", "--keep", commit);
      return { commit, commits, same };
    }
    throw new Refused(`${main} keeps moving outside worklane: land everything with worklane.`);
  } finally {
    free();
  }
}

export const fullLog = (p) => join(p.state, "full.log");

/** Whether everything has to run again: main moved, and the last run failed or is a day old. */
export const fullIsDue = (last, commit, now = Date.now()) =>
  !last || (last.commit !== commit && (!last.ok || now - last.at >= 24 * 3600_000));

/** Runs every check on main as it is now, in a worktree of its own, after everyone else's work. */
export async function full(p, { force = false, due = false } = {}) {
  const free = await turn(join(p.state, "full"), { expected: 1, waiting: () => console.log("Another full run is under way.") });
  try {
    const commit = git(p.root, "rev-parse", p.settings.main);
    const last = laneState(p, FULL).result;
    if (!force && (last?.commit === commit || (due && !fullIsDue(last, commit)))) return { ...last, reused: true };
    const dir = ensure(p, FULL);
    if (dirty(dir)) throw new Refused(`${dir} has changes: nobody should work there.\n${dirty(dir)}`);
    git(dir, "switch", "-q", "--detach", commit);
    const mine = { ...p, settings: { ...settings(dir), folder: p.settings.folder } };
    await install(mine, FULL, dir);
    const names = mine.settings.full.length > 0 ? mine.settings.full : mine.settings.check;
    mkdirSync(p.state, { recursive: true });
    const file = openSync(fullLog(p), "w");
    const log = (text) => writeSync(file, text);
    // To the end, to know everything that has to be repaired.
    const failed = await runTasks(mine, names, dir, { last: true, all: true, log }).finally(() => closeSync(file));
    const result = { commit, ok: !failed, failed, at: Date.now() };
    save(p, FULL, { result, givenAt: Date.now() });
    return result;
  } finally {
    free();
  }
}
