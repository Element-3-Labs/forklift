// Merges in turn. One branch at a time is put on top of the main branch in a worktree of its own, checked
// there, and only then becomes the main branch: main never holds a version that wasn't checked.
import { closeSync, existsSync, mkdirSync, openSync, rmSync, writeSync } from "node:fs";
import { join } from "node:path";
import { dirty, ensure, FULL, install, LANDING, laneState, save } from "./lanes.mjs";
import { programsIn } from "./programs.mjs";
import { git, readJson, Refused, settings, tryGit, writeJson } from "./project.mjs";
import { alive, line, turn } from "./queue.mjs";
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

/**
 * Puts the commits `from..tip` on top of `onto`, without those that change nothing there any more. A rebase and not
 * a cherry-pick: that one only drops empty commits since Git 2.45. The settings are those that would touch other branches
 * or hide work. Returns nothing, or `{ error, files }`, where `files` are those in conflict.
 */
function replay(dir, onto, from, tip) {
  try {
    git(dir, "switch", "-q", "--detach", tip);
    git(dir, "-c", "rebase.updateRefs=false", "-c", "rebase.autoStash=false", "rebase", "-q", "--empty=drop", "--onto", onto, from);
  } catch (error) {
    const files = tryGit(dir, "diff", "--name-only", "--diff-filter=U");
    tryGit(dir, "rebase", "--abort");
    return { error, files };
  }
}

/** The branch's commits on top of main, in the landing worktree. Only the files they change are written. */
function place(p, dir, tip) {
  const { main } = p.settings;
  const from = git(p.root, "rev-parse", main);
  // What a stopped landing left there; nobody works in this worktree.
  tryGit(dir, "rebase", "--abort");
  tryGit(dir, "cherry-pick", "--abort"); // of an earlier version
  git(dir, "reset", "-q", "--hard");
  git(dir, "clean", "-qfd");
  git(dir, "switch", "-q", "--detach", from);
  const commits = git(dir, "rev-list", "--count", `${from}..${tip}`);
  if (commits === "0") return { from, commit: from, commits: 0 };
  if (git(dir, "rev-list", "--merges", `${from}..${tip}`))
    throw new Refused(`The branch holds merge commits: rebase it on ${main} first (git rebase ${main}).`);
  if (git(dir, "merge-base", from, tip) === from) git(dir, "switch", "-q", "--detach", tip);
  else {
    const failed = replay(dir, from, from, tip);
    if (failed?.files) throw new Refused(`Conflicts with ${main}: run "git rebase ${main}" in your worktree, solve them, then land again.\n${failed.files}`);
    if (failed) throw failed.error;
  }
  return { from, commit: git(dir, "rev-parse", "HEAD"), commits: Number(commits) };
}

/** Puts another branch on top of what `place` made. False, and nothing changed, when it can't. */
function add(dir, from, tip) {
  const before = git(dir, "rev-parse", "HEAD");
  if (tryGit(dir, "rev-list", "--count", `${from}..${tip}`) === "0" || git(dir, "rev-list", "--merges", `${from}..${tip}`)) return false;
  if (!replay(dir, before, from, tip)) return git(dir, "rev-parse", "HEAD") !== before;
  git(dir, "reset", "-q", "--hard");
  git(dir, "switch", "-q", "--detach", before);
  return false;
}

/** The task's branch follows main, unless work went on there. */
function follow(here, tip, commit) {
  const same = git(here, "rev-parse", "HEAD") === tip && !dirty(here);
  if (same) git(here, "reset", "-q", "--keep", commit);
  return same;
}

/** Lands the branch of the checkout at `here`. Returns the commit that main is now at. */
export async function land(p, here, { fix = false, wait = () => {} } = {}) {
  const { main } = p.settings;
  const branch = git(here, "branch", "--show-current");
  if (!branch || branch === main) throw new Refused(`Land from the worktree of a task: ${here} is on ${branch || "no branch"}.`);
  if (dirty(here)) throw new Refused(`Commit your work first:\n${dirty(here)}`);
  const tip = git(here, "rev-parse", "HEAD");
  const turns = join(p.state, "landing");
  // Who has the turn may land those that wait together with its own branch, and leaves them this.
  const answer = (pid) => join(turns, `landed-${pid}.json`);
  const alone = (pid) => join(turns, `alone-${pid}`);
  for (const f of [answer(process.pid), alone(process.pid)]) rmSync(f, { force: true });
  const asked = Date.now();
  const free = await turn(turns, { expected: 1, waiting: wait, about: { branch, tip, fix }, settled: () => existsSync(answer(process.pid)) });
  const waited = (Date.now() - asked) / 1000;
  if (!free) {
    const r = readJson(answer(process.pid));
    rmSync(answer(process.pid), { force: true });
    return { ...r, waited, same: follow(here, tip, r.commit) };
  }
  let together = true;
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
    for (let i = 0; i < 6; i++) {
      const own = place(p, dir, tip);
      const { from, commits } = own;
      if (commits === 0 || own.commit === from) throw new Refused(`${branch} has nothing that is not in ${main} already.`);
      const others = !together ? [] : line(turns).filter((t) => t.tip && !!t.fix === fix && !existsSync(alone(t.pid)) && add(dir, from, t.tip));
      if (others.length > 0) console.log(`Checked together with ${others.map((t) => t.branch).join(", ")}.`);
      const commit = git(dir, "rev-parse", "HEAD");
      // The settings that the branch brings: a new check applies to the change that adds it.
      const mine = { ...p, settings: { ...settings(dir), folder: p.settings.folder } };
      await install(mine, LANDING, dir);
      const failed = await runTasks(mine, mine.settings.check, dir);
      if (others.length > 0 && (failed || dirty(dir))) {
        // One of them is wrong, or they don't fit together: each is then checked by itself.
        for (const t of others) writeJson(alone(t.pid), {});
        console.log(`Together they fail: checking ${branch} by itself.`);
        together = false;
        continue;
      }
      if (others.some((t) => !alive(t.pid))) continue; // given up meanwhile: not without its author
      if (failed) throw new Refused(`${branch} was not landed: "${failed}" fails once it is on top of ${main}. ${main} did not change.`);
      if (dirty(dir)) throw new Refused(`The checks changed files that git keeps: commit them in your worktree, then land again.\n${dirty(dir)}`);
      if (!forward(p, commit, from)) {
        console.log(`${main} moved meanwhile: checking again on top of it.`);
        continue;
      }
      save(p, LANDING, { landed: { branch, commit, at: Date.now() } });
      const names = [branch, ...others.map((t) => t.branch)];
      for (const t of others) writeJson(answer(t.pid), { commit, commits: Number(git(dir, "rev-list", "--count", `${from}..${t.tip}`)), together: names.length });
      return { commit, commits, together: names.length, waited, same: follow(here, tip, commit) };
    }
    throw new Refused(`${main} keeps moving outside forklift: land everything with forklift.`);
  } finally {
    rmSync(alone(process.pid), { force: true });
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
