// What is known of the full runs: the last one of each branch, what failed there and was not repaired since, and how much
// came after the last one that passed. The run itself is in land.mjs. It comes before a release is published, or when the
// person asks for it: one that is old or never was is normal, one that failed counts until its repair lands.
import { basename } from "node:path";
import { events } from "./events.mjs";
import { FULL, laneState, save } from "./lanes.mjs";
import { git, tryGit } from "./project.mjs";

/** The last full run of each branch: `{ commit, ok, failed, at, tests, passed, repaired }`. */
function results(p) {
  const s = laneState(p, FULL);
  return s.results ?? (s.result ? { [p.settings.main]: s.result } : {}); // before there were releases
}
export const lastFull = (p, branch) => results(p)[branch];

/** The commit of the last full run that passed, as far as this result knows. */
const passedAt = (r) => (r?.ok ? r.commit : r?.passed);

/** Keeps the result of `branch`, and where everything last passed there, which a failure must not hide. */
export function keepFull(p, branch, result) {
  const all = results(p);
  const passed = passedAt(result) ?? passedAt(all[branch]);
  save(p, FULL, { result, results: { ...all, [branch]: { ...result, ...(passed ? { passed } : {}) } } });
}

/** The full runs that failed, on branches that are still there, and whose repair has not landed: `[branch, result]`. */
const failures = (p) => Object.entries(results(p)).filter(([b, r]) => r && !r.ok && !r.repaired && tryGit(p.root, "rev-parse", "--verify", "-q", `refs/heads/${b}`) !== null);

/** Whether `branch` only takes repairs now. */
export const failing = (p, branch) => {
  const r = lastFull(p, branch);
  return r && !r.ok && !r.repaired ? r : null;
};

/** The names of the tests that failed in these full runs. */
export const failedTests = (p) => [...new Set(failures(p).flatMap(([, r]) => r.tests ?? []))];

/** What failed here since `began` and had failed in the last full run already: said, so that nobody looks for the cause in this branch. */
export function failedBefore(p, began) {
  // A task that names no test is known by its own name.
  const mine = [...new Set(events(p, began).filter((e) => e.kind === "task" && !e.ok && e.where === basename(p.here)).flatMap((e) => (e.failed?.length > 0 ? e.failed : [e.name])))];
  const rows = (names) => names.map((n) => `  ${n}`).join("\n");
  return failures(p).flatMap(([b, r]) => {
    const there = [...(r.tests ?? []), ...(r.failed ?? "").split(", ")];
    const known = mine.filter((n) => there.includes(n));
    const own = mine.filter((n) => !there.includes(n));
    if (known.length === 0) return [];
    return [`These failed in the last full run of ${b} too (${r.commit.slice(0, 8)}), so this branch is most likely not the cause. Until they are repaired, ${b} only takes repairs: forklift land --fix.\n${rows(known)}${own.length > 0 ? `\nOnly here:\n${rows(own)}` : ""}`];
  }).join("\n");
}

/**
 * Notes that `branch` got the repair of its failed full run at `commit`, whose checks were given the tests that had failed.
 * `fix`: its author says that it is one. Without that, only when those tests have names, so that they did run. Returns what to say.
 */
export function repaired(p, branch, commit, { fix = false } = {}) {
  const r = failing(p, branch);
  if (!r || !(fix || r.tests?.length > 0)) return "";
  keepFull(p, branch, { ...r, repaired: commit });
  const how = r.tests?.length > 0 ? "" : ` No test of ${r.failed} had a name to run again, so only the next full run proves it.`;
  return `The failed full run of ${branch} counts as repaired: other tasks land there again.${how}`;
}

/** `{ commit, count }`: how many commits `branch`, with main brought in, has since the closest full run that passed. Null when none is known. */
export function sinceFull(p, branch) {
  const known = [...new Set(Object.values(results(p)).map(passedAt).filter(Boolean))].flatMap((commit) => {
    const count = tryGit(p.root, "rev-list", "--count", "--no-merges", `refs/heads/${branch}`, `refs/heads/${p.settings.main}`, "--not", commit);
    return count === null ? [] : [{ commit, count: Number(count) }];
  });
  return known.sort((a, b) => a.count - b.count)[0] ?? null;
}

const MANY = 20;
export const commits = (n) => `${n} commit${n === 1 ? "" : "s"}`;

/** What the person should know before everything runs on the release `branch`. */
export function beforePublish(p, branch) {
  const since = sinceFull(p, branch);
  const count = since?.count ?? Number(git(p.root, "rev-list", "--count", "--no-merges", `${p.settings.main}..${branch}`));
  if (since?.count === 0) return `Nothing came since the last full run that passed (${since.commit.slice(0, 8)}).`;
  const said = since ? `${commits(count)} since the last full run that passed (${since.commit.slice(0, 8)}).` : `No full run is known to have passed here. ${branch} has ${commits(count)} more than ${p.settings.main}.`;
  return `${said} Every check runs now, on the commit to publish.${count >= MANY ? " With so many, a failure is harder to place: for the next release, propose a forklift full to the person earlier. Never start one yourself." : ""}`;
}

/** The line of `forklift status` about `branch`. */
export function fullLine(p, branch) {
  const r = lastFull(p, branch);
  if (!r) return `never run${p.settings.flow ? ": release publish does it" : ""}`;
  const where = `on ${branch === p.settings.main ? "" : `${branch}, `}${r.commit.slice(0, 8)}, ${new Date(r.at).toLocaleString()}`;
  if (!r.ok) return `FAILED (${r.failed}) ${where}${r.repaired ? `; repaired since, in ${r.repaired.slice(0, 8)}` : ""}`;
  const count = Number(tryGit(p.root, "rev-list", "--count", "--no-merges", `${r.commit}..refs/heads/${branch}`) ?? 0);
  return `passed ${where}${count > 0 ? `; ${commits(count)} since` : ""}`;
}
