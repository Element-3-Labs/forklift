// Merges in turn. One branch at a time is put on top of its target, a release or the main branch, in a worktree of its
// own, checked there, and only then becomes that branch: none of them ever holds a version that wasn't checked.
import { closeSync, existsSync, mkdirSync, openSync, rmSync, writeSync } from "node:fs";
import { join } from "node:path";
import { checkMerge, contains, ownCommits, targets, working } from "./branches.mjs";
import { dirty, ensure, FULL, install, LANDING, save } from "./lanes.mjs";
import { programsIn } from "./programs.mjs";
import { git, openAt, readJson, Refused, Stopped, tryGit, withSettings, writeJson } from "./project.mjs";
import { events } from "./events.mjs";
import { failing, keepFull, lastFull, repaired } from "./full.mjs";
import { cameIn, tell } from "./news.mjs";
import { announce } from "./progress.mjs";
import { alive, line, turn } from "./queue.mjs";
import { leave, leftLine, settle, some, unleave, waiting, widest } from "./report.mjs";
import { runTasks } from "./results.mjs";

/** Moves the branch `to` to `commit`, also in the checkout that has it open, whose own changes are left alone. */
export function forward(p, to, commit, from) {
  const at = () => git(p.root, "rev-parse", `refs/heads/${to}`);
  if (at() !== from) return false;
  const dir = openAt(p.root, to);
  if (!dir) return tryGit(p.root, "update-ref", `refs/heads/${to}`, commit, from) !== null;
  try {
    git(dir, "merge", "-q", "--ff-only", commit);
    return true;
  } catch (e) {
    if (at() !== from) return false; // moved meanwhile: start again
    throw new Refused(`Checked, but ${dir} has changes of its own in the same files, so ${to} can't move:\n${String(e.stderr).trim()}`);
  }
}

/** What keeps the checkout of `to` from going on from `from` to `commit`: changes of its own in the same files. Git says it, and changes nothing. */
function inTheWay(p, to, commit, from) {
  const dir = openAt(p.root, to);
  if (!dir || git(dir, "rev-parse", "HEAD") !== from) return null;
  tryGit(dir, "update-index", "-q", "--refresh"); // a file that was only touched is no change
  try {
    git(dir, "read-tree", "--dry-run", "-m", "-u", from, commit);
    return null;
  } catch (e) {
    return `${dir} has changes of its own in the same files, so ${to} can't move:\n${String(e.stderr).trim()}`;
  }
}

/** Refuses before the checks what `forward` would refuse after them. */
function clear(p, to, commit, from) {
  const why = inTheWay(p, to, commit, from);
  if (why) throw new Refused(`Not checked yet: ${why}\nThose changes may be someone's work: commit or move them there, or ask whose they are. Then try again.`);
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

/** The landing worktree, on `commit`. */
function clean(dir, commit) {
  // What a stopped landing left there; nobody works in this worktree.
  tryGit(dir, "rebase", "--abort");
  tryGit(dir, "cherry-pick", "--abort"); // of an earlier version
  git(dir, "reset", "-q", "--hard");
  git(dir, "clean", "-qfd");
  git(dir, "switch", "-q", "--detach", commit);
}

/** A merge in the landing worktree. Returns the files in conflict, and then nothing changed. */
function merge(dir, what, message) {
  try {
    git(dir, "merge", "-q", "--no-ff", "-m", message, what);
    return null;
  } catch (e) {
    const files = tryGit(dir, "diff", "--name-only", "--diff-filter=U");
    git(dir, "reset", "-q", "--hard");
    if (!files) throw e;
    return files;
  }
}

/** Brings main into the release `to`, which is open in the landing worktree. Returns its new commit. */
function bringMain(p, dir, to) {
  const { main } = p.settings;
  if (to !== main && tryGit(dir, "merge-base", "--is-ancestor", main, "HEAD") === null) {
    const files = merge(dir, main, `chore: bring ${main} into ${to}`);
    if (files)
      throw new Refused(`${main} and ${to} conflict:\n${files}\nSolve it in a task: forklift take fix/${main}-into-${to.slice(8)} --from=${to}, then there: git merge ${main}, solve, commit, and land it into ${to}.`);
  }
  return git(dir, "rev-parse", "HEAD");
}

/** Where the commits of the task at `tip` begin, to put them on `onto`: without those of the branch it was started from. */
function start(p, dir, onto, tip) {
  const own = ownCommits(p, tip);
  return { own, from: Number(git(dir, "rev-list", "--count", `${onto}..${tip}`)) === own ? onto : `${tip}~${own}` };
}

const mergesIn = (p, dir, tip) => git(dir, "rev-list", "--merges", "--parents", tip, "--not", ...targets(p)).split("\n").filter(Boolean).map((l) => l.split(" ").slice(2));

/** The branch's commits on top of `to`, in the landing worktree. Only the files they change are written. */
function place(p, dir, tip, to) {
  const { main } = p.settings;
  const from = git(p.root, "rev-parse", `refs/heads/${to}`);
  clean(dir, from);
  const own = ownCommits(p, tip);
  if (own === 0) return { from, commit: from, commits: 0 };
  const merges = mergesIn(p, dir, tip);
  if (merges.length > 0) {
    // Only to bring main into a release, when that needed someone to solve conflicts.
    if (to === main || !merges.flat().every((c) => contains(p, main, c)))
      throw new Refused(`The branch holds merge commits: rebase it on ${to} first (git rebase ${to}).`);
    if (git(dir, "merge-base", from, tip) === from) git(dir, "switch", "-q", "--detach", tip);
    else {
      const files = merge(dir, tip, `chore: bring ${main} into ${to}`);
      if (files) throw new Refused(`Conflicts with ${to}: run "git merge ${to}" in your worktree, solve them, then land again.\n${files}`);
    }
    bringMain(p, dir, to);
  } else {
    const onto = bringMain(p, dir, to);
    const first = start(p, dir, onto, tip).from;
    if (first === onto && git(dir, "merge-base", onto, tip) === onto) git(dir, "switch", "-q", "--detach", tip);
    else {
      const failed = replay(dir, onto, first, tip);
      const how = first === onto ? `git rebase ${to}` : `git rebase --onto ${to} HEAD~${own}`;
      if (failed?.files) throw new Refused(`Conflicts with ${to}: run ${onto === from ? "" : '"forklift release sync", then '}"${how}" in your worktree, solve them, then land again.\n${failed.files}`);
      if (failed) throw failed.error;
    }
  }
  return { from, commit: git(dir, "rev-parse", "HEAD"), commits: own };
}

/** Puts another branch on top of what `place` made. False, and nothing changed, when it can't. */
function add(p, dir, tip) {
  const before = git(dir, "rev-parse", "HEAD");
  if (mergesIn(p, dir, tip).length > 0) return false;
  const { own, from } = start(p, dir, before, tip);
  if (own === 0) return false;
  if (!replay(dir, before, from, tip)) return git(dir, "rev-parse", "HEAD") !== before;
  git(dir, "reset", "-q", "--hard");
  git(dir, "switch", "-q", "--detach", before);
  return false;
}

/** Says of what was stopped that `to` is as it was. */
const unchanged = (to) => (e) => {
  if (e instanceof Stopped) e.message = e.message.replace(/$/m, ` ${to} did not change.`); // before what still runs
  throw e;
};

/** The task's branch follows its target, unless work went on there. */
function follow(here, tip, commit) {
  const same = git(here, "rev-parse", "HEAD") === tip && !dirty(here);
  if (same) git(here, "reset", "-q", "--keep", commit);
  return same;
}

/** Leaves word for the tasks that change the same files, and says so. */
function pass(p, news) {
  const told = tell(p, news);
  if (told.length > 0) console.log(`Told ${told.join(", ")}: the same files changed there.`);
}

/** The turn's worktree, once nothing runs there any more. */
async function ready(p) {
  const dir = ensure(p, LANDING);
  // The checks of a landing that was killed may still run there.
  for (let i = 0; programsIn(dir).length > 0; i++) {
    if (i === 60) throw new Refused(`Still running in ${dir}: ${programsIn(dir).join(", ")}. Stop them, then land again.`);
    await new Promise((r) => setTimeout(r, 1000));
  }
  return dir;
}

/**
 * How the checks of a merge into `to` run. Only a release has a time limit: everything runs before it is published. Nothing does so by
 * itself for main. `left(commit)` notes the tests that were left, `line()` says which, and which
 * changed file asked for too many.
 */
function checking(p, to) {
  const { landLimit, main, flow } = p.settings;
  const reports = new Map();
  const limited = landLimit !== null && flow && to !== main;
  if (landLimit !== null && !limited) console.log(`"landLimit" is only for merges into a release: nothing would run the tests that are left out before ${to} is used, so all of them run now.`);
  return {
    options: { base: to, ...(limited ? { limit: landLimit } : {}), heard: (name, r) => reports.set(name, r) },
    left: (commit) => leave(p, commit, [...reports].flatMap(([task, r]) => [...(r.report?.later.keys() ?? [])].map((test) => ({ task, test })))),
    line: () => [leftLine([...reports.values()].flatMap((r) => r.report ?? [])), widest(p, [...reports.values()], limited ? landLimit : null)].filter(Boolean).join("\n"),
  };
}

/** Waits for a turn, and says so to who follows: nothing else runs yet that would show it. */
async function shown(p, name, dir, { waiting, ...options }) {
  let news;
  try {
    return await turn(dir, { ...options, waiting: () => {
      news = announce(p, name, p.here, { waiting: true });
      waiting();
    } });
  } finally {
    news?.end();
  }
}

/** Lands the branch of the checkout at `here` into `to`. Returns the commit that `to` is now at. */
export async function land(p, here, { to: target, fix = false, wait = () => {} } = {}) {
  const branch = git(here, "branch", "--show-current");
  if (!branch || targets(p).includes(branch)) throw new Refused(`Land from the worktree of a task: ${here} is on ${branch || "no branch"}.`);
  checkMerge(p, branch, target);
  const to = target ?? p.settings.main;
  if (dirty(here)) throw new Refused(`Commit your work first:\n${dirty(here)}`);
  const tip = git(here, "rev-parse", "HEAD");
  const turns = join(p.state, "landing");
  // Who has the turn may land those that wait together with its own branch, and leaves them this.
  const answer = (pid) => join(turns, `landed-${pid}.json`);
  const alone = (pid) => join(turns, `alone-${pid}`);
  for (const f of [answer(process.pid), alone(process.pid)]) rmSync(f, { force: true });
  const asked = Date.now();
  const free = await shown(p, "landing", turns, { expected: 1, waiting: wait, about: { branch, tip, to, fix }, settled: () => existsSync(answer(process.pid)) });
  const waited = (Date.now() - asked) / 1000;
  if (!free) {
    const r = readJson(answer(process.pid));
    rmSync(answer(process.pid), { force: true });
    if (r.news) console.log(r.news);
    return { ...r, waited, same: follow(here, tip, r.commit) };
  }
  let together = true;
  let seen;
  try {
    const full = failing(p, to);
    if (full && !fix)
      throw new Refused(`The full checks fail on ${to} since ${full.commit.slice(0, 8)} (${full.failed}). Repair that first: land the repair with --fix.${full.tests ? `\nThese failed, and forklift check runs them too:\n${full.tests.map((n) => `  ${n}`).join("\n")}` : ""}`);
    const dir = await ready(p);
    for (let i = 0; i < 6; i++) {
      const own = place(p, dir, tip, to);
      const { from, commits } = own;
      if (commits === 0 || own.commit === from) throw new Refused(`${branch} has nothing that is not in ${contains(p, to, tip) ? to : targets(p).find((t) => contains(p, t, tip)) ?? to} already.`);
      clear(p, to, own.commit, from);
      const news = from !== seen && cameIn(p, tip, to, from);
      if (news) console.log(news);
      seen = from;
      const others = !together ? [] : line(turns).filter((t) => t.tip && t.to === to && !!t.fix === fix && !existsSync(alone(t.pid)) && add(p, dir, t.tip));
      const commit = git(dir, "rev-parse", "HEAD");
      if (others.length > 0 && inTheWay(p, to, commit, from)) {
        // Because of one of the others: each then hears it for itself.
        for (const t of others) writeJson(alone(t.pid), {});
        together = false;
        continue;
      }
      if (others.length > 0) console.log(`Checked together with ${others.map((t) => t.branch).join(", ")}.`);
      const counts = new Map(others.map((t) => [t.pid, ownCommits(p, t.tip)]));
      const mine = withSettings(p, dir);
      await install(mine, LANDING, dir);
      const checks = checking(mine, to);
      const failed = await runTasks(mine, mine.settings.check, dir, checks.options).catch(unchanged(to));
      if (others.length > 0 && (failed || dirty(dir))) {
        // One of them is wrong, or they don't fit together: each is then checked by itself.
        for (const t of others) writeJson(alone(t.pid), {});
        console.log(`Together they fail: checking ${branch} by itself.`);
        together = false;
        continue;
      }
      if (others.some((t) => !alive(t.pid))) continue; // given up meanwhile: not without its author
      if (failed) throw new Refused(`${branch} was not landed: "${failed}" fails once it is on top of ${to}. ${to} did not change.`);
      if (dirty(dir)) throw new Refused(`The checks changed files that git keeps: commit them in your worktree, then land again.\n${dirty(dir)}`);
      checks.left(commit); // before: a merge never goes without it
      if (!forward(p, to, commit, from)) {
        unleave(p, commit);
        console.log(`${to} moved meanwhile: checking again on top of it.`);
        continue;
      }
      const left = checks.line();
      for (const l of left.split("\n").filter(Boolean)) console.log(l);
      save(p, LANDING, { landed: { branch, commit, at: Date.now() } });
      const names = [branch, ...others.map((t) => t.branch)];
      for (const t of others) writeJson(answer(t.pid), { commit, commits: counts.get(t.pid), together: names.length, news: [cameIn(p, t.tip, to, from).replace("Checking", "Checked"), left].filter(Boolean).join("\n") });
      pass(p, { to, from, commit, landed: names });
      const over = repaired(p, to, commit, { fix });
      if (over) console.log(over);
      return { commit, commits, together: names.length, waited, same: follow(here, tip, commit) };
    }
    throw new Refused(`${to} keeps moving outside forklift: land everything with forklift.`);
  } finally {
    rmSync(alone(process.pid), { force: true });
    free();
  }
}

export const fullLog = (p) => join(p.state, "full.log");

/** Runs every check on `commit` of `branch`, in a worktree of its own, after everyone else's work: to publish it, or when the person asks. */
export async function full(p, { force = false, branch = working(p), commit: at } = {}) {
  const free = await shown(p, "full run", join(p.state, "full"), { expected: 1, waiting: () => console.log("Another full run is under way.") });
  try {
    const commit = at ?? git(p.root, "rev-parse", `refs/heads/${branch}`);
    const last = lastFull(p, branch);
    if (!force && last?.commit === commit && !(last.ok && waiting(p, commit).length > 0)) return { ...last, branch, reused: true };
    const dir = ensure(p, FULL);
    if (dirty(dir)) throw new Refused(`${dir} has changes: nobody should work there.\n${dirty(dir)}`);
    git(dir, "switch", "-q", "--detach", commit);
    const mine = withSettings(p, dir);
    await install(mine, FULL, dir);
    const names = mine.settings.full.length > 0 ? mine.settings.full : mine.settings.check;
    mkdirSync(p.state, { recursive: true });
    const file = openSync(fullLog(p), "w");
    const log = (text) => writeSync(file, text);
    const began = Date.now();
    // To the end, to know everything that has to be repaired.
    const passed = new Set();
    const heard = (_, r) => r.ok && r.report?.passed.forEach((_, n) => passed.add(n));
    const missing = () => waiting(p, commit).filter((t) => !passed.has(t.test));
    let failed;
    try {
      failed = await runTasks(mine, names, dir, { last: true, all: true, log, heard });
      // What merges left for later, and no report shows here: the command that left it runs it by name. Nothing else changed since `branch`.
      for (const task of failed ? [] : new Set(missing().map((t) => t.task)))
        if (mine.settings.tasks[task]) failed = (await runTasks(mine, [task], dir, { last: true, log, heard, base: branch, again: missing().filter((t) => t.task === task).map((t) => t.test) })) ?? failed;
    } finally {
      closeSync(file);
    }
    const unproven = failed ? [] : missing();
    if (unproven.length > 0)
      throw new Refused(`Merges left these tests for later, and nothing shows that they passed on ${commit.slice(0, 8)}: ${some(unproven.map((t) => `${t.test} (${t.task})`), 20)}. The command that left them gets their names in FORKLIFT_FAILED: it has to run them, and write "passed" for each to FORKLIFT_REPORT (forklift guide choosing-tests). See ${fullLog(p)}.`);
    if (!failed) settle(p, commit);
    // Each task that follows runs these too, until a repair lands.
    const tests = events(p, began).filter((e) => e.kind === "task" && e.where === FULL && !e.ok).flatMap((e) => e.failed ?? []);
    const result = { commit, ok: !failed, failed, at: Date.now(), ...(tests.length > 0 ? { tests } : {}) };
    keepFull(p, branch, result);
    save(p, FULL, { givenAt: Date.now() });
    return { ...result, branch };
  } finally {
    free();
  }
}

const inTurn = (p, wait, about) => shown(p, "landing", join(p.state, "landing"), { expected: 1, waiting: wait, about });

/** Brings main into the release `to`, checked. Returns its commit, or null when it had everything. */
export async function sync(p, to, { wait = () => {} } = {}) {
  const free = await inTurn(p, wait, { branch: p.settings.main, to });
  try {
    const dir = await ready(p);
    for (let i = 0; i < 6; i++) {
      const from = git(p.root, "rev-parse", `refs/heads/${to}`);
      clean(dir, from);
      const commit = bringMain(p, dir, to);
      if (commit === from) return null;
      clear(p, to, commit, from);
      const mine = withSettings(p, dir);
      await install(mine, LANDING, dir);
      const checks = checking(mine, to);
      const failed = await runTasks(mine, mine.settings.check, dir, checks.options).catch(unchanged(to));
      if (failed) throw new Refused(`"${failed}" fails once ${p.settings.main} is in ${to}. ${to} did not change. Repair it in a fix/* that starts from ${to}, after git merge ${p.settings.main} there.`);
      checks.left(commit);
      if (!forward(p, to, commit, from)) {
        unleave(p, commit);
        continue;
      }
      const left = checks.line();
      for (const l of left.split("\n").filter(Boolean)) console.log(l);
      pass(p, { to, from, commit, landed: [p.settings.main] });
      const over = repaired(p, to, commit);
      if (over) console.log(over);
      return commit;
    }
    throw new Refused(`${to} keeps moving outside forklift.`);
  } finally {
    free();
  }
}

/** Moves main to the release `to`, once main is in it and everything passed on that commit. Returns the commit. */
export async function promote(p, to, { wait = () => {} } = {}) {
  const { main } = p.settings;
  const free = await inTurn(p, wait, { branch: to, to: main });
  try {
    const dir = await ready(p);
    for (let i = 0; i < 6; i++) {
      const [from, before] = [to, main].map((b) => git(p.root, "rev-parse", `refs/heads/${b}`));
      clean(dir, from);
      const commit = bringMain(p, dir, to);
      if (commit === before) throw new Refused(`${to} has nothing that is not in ${main} already.`);
      clear(p, to, commit, from);
      clear(p, main, commit, before);
      const r = await full(p, { branch: to, commit });
      if (!r.ok) throw new Refused(`${to} was not published: the full checks fail (${r.failed}), see ${fullLog(p)}. Repair it in a fix/* and land that with --to=${to} --fix, then publish again.`);
      if (git(p.root, "rev-parse", `refs/heads/${main}`) !== before) continue;
      // The release first: when its checkout is in the way, main didn't move yet.
      if (!forward(p, to, commit, from) || !forward(p, main, commit, before)) continue;
      keepFull(p, main, { commit, ok: true, failed: null, at: r.at });
      return commit;
    }
    throw new Refused(`${main} or ${to} keeps moving outside forklift.`);
  } finally {
    free();
  }
}
