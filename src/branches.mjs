// The branches of a project and what may be merged into what: `feature/*` and `fix/*` into a `release/x.y.z`, a release
// or a `fix/*` into the main branch, and `env/*` is what is deployed. `"flow": false` in forklift.json: any name, all into main.
import { execFileSync } from "node:child_process";
import { existsSync, realpathSync } from "node:fs";
import { basename, join } from "node:path";
import { baseNow, FULL, laneFolder, laneState } from "./lanes.mjs";
import { editedRules, git, openAt, readJson, Refused, tryGit, writeJson } from "./project.mjs";
import { keepBranch } from "./rescue.mjs";

const VERSION = /^(\d+)\.(\d+)\.(\d+)$/;
const numbers = (v) => VERSION.exec(v)?.slice(1).map(Number);
/** Which of two versions comes first, as a sort does. */
export const compare = (a, b) => {
  const [x, y] = [numbers(a), numbers(b)];
  return x[0] - y[0] || x[1] - y[1] || x[2] - y[2];
};
export const isVersion = (v) => VERSION.test(v);

/** `main`, `release`, `feature`, `fix`, `env`, or null for a name that isn't one of them. */
export function kind(p, name) {
  if (name === p.settings.main) return "main";
  const [, first, rest] = /^(release|feature|fix|env)\/(.+)$/.exec(name) ?? [];
  return first && (first !== "release" || isVersion(rest)) ? first : null;
}

const local = (p, under = "") => git(p.root, "for-each-ref", "--format=%(refname:lstrip=2)", `refs/heads/${under}`).split("\n").filter(Boolean);

/** The releases being prepared, the lowest version first. */
export const releases = (p) =>
  !p.settings.flow ? [] : local(p, "release/").filter((b) => kind(p, b) === "release").sort((a, b) => compare(a.slice(8), b.slice(8)));

/** Releases that are only on the server, as far as this computer knows, and not published: `{ branch, ref }`. */
export function releasesElsewhere(p) {
  if (!p.settings.flow) return [];
  const [here, done] = [releases(p), released(p)];
  return git(p.root, "for-each-ref", "--format=%(refname:lstrip=2)", "refs/remotes").split("\n")
    .map((ref) => ({ ref, branch: ref.replace(/^[^/]+\//, "") }))
    .filter(({ branch }, i, all) => kind(p, branch) === "release" && !here.includes(branch) && !done.includes(branch.slice(8)) && all.findIndex((o) => o.branch === branch) === i)
    .sort((a, b) => compare(a.branch.slice(8), b.branch.slice(8)));
}

/** The branches that tasks are merged into. */
export const targets = (p) => [p.settings.main, ...releases(p)];

/** The branch that work goes on from: the release open in the main checkout, or the highest one, or main. */
export function working(p) {
  const open = releases(p);
  const here = open.length > 0 ? git(p.root, "branch", "--show-current") : "";
  return open.includes(here) ? here : (open.at(-1) ?? p.settings.main);
}

export const contains = (p, branch, commit) => tryGit(p.root, "merge-base", "--is-ancestor", commit, branch) !== null;
/** The branch that holds all of `commit`: main, a release, or nothing. */
export const mergedInto = (p, commit) => targets(p).find((t) => contains(p, t, commit));
/** How many commits of `commit` are in none of the branches that tasks are merged into. */
export const ownCommits = (p, commit) => Number(git(p.root, "rev-list", "--count", commit, "--not", ...targets(p)));

/** The one of `among` that `commit` left last, the first of them when several are as close. */
export function closest(p, commit, among = targets(p)) {
  const far = (b) => Number(tryGit(p.root, "rev-list", "--count", `refs/heads/${b}..${commit}`) ?? Infinity);
  return among.map((b) => ({ b, far: far(b) })).sort((x, y) => x.far - y.far)[0].b;
}

/** The branch to compare the work in the checkout `at` with (FORKLIFT_BASE), to see what it changes. */
export function comparedWith(p, at) {
  // Within a task it is known: the landing worktree, for one, has no branch of its own.
  const given = process.env.FORKLIFT_RUN && process.env.FORKLIFT_BASE;
  if (given && tryGit(p.root, "rev-parse", "--verify", "-q", `refs/heads/${given}`) !== null) return given;
  const name = basename(at);
  if (at !== p.root && name === FULL) return p.settings.main;
  const lane = laneFolder(p, name);
  if (laneState(p, name).branch && existsSync(lane) && realpathSync(lane) === realpathSync(at)) return baseNow(p, name);
  const branch = git(at, "branch", "--show-current");
  return targets(p).includes(branch) ? branch : closest(p, git(at, "rev-parse", "HEAD"));
}

const NAMES = "feature/<name> or fix/<name>";

/** A refusal by the rules for branches. When they come from an edit that nobody committed, it says so: elsewhere they are others. */
const refusal = (p, why) => new Refused(`${why}${editedRules(p)}`);

/** Refuses a name that a task can't have. */
export function checkName(p, name) {
  const k = kind(p, name);
  if (!p.settings.flow || k === "feature" || k === "fix") return;
  const why = k ? `${name} is not the branch of a task` : `"${name}" is not a name for a branch here`;
  const there = !k && tryGit(p.root, "rev-parse", "--verify", "-q", `refs/heads/${name}`) !== null;
  throw refusal(p, `${why}: use ${NAMES}.${there ? ` To rename it: git branch -m ${name} feature/${name.replace(/^.*\//, "")}` : ""}`);
}

/** The next versions to propose, after the last one released or prepared. */
export function nextVersions(p) {
  const { main } = p.settings;
  let own;
  try {
    own = JSON.parse(tryGit(p.root, "show", `${main}:package.json`) ?? "{}").version;
  } catch {}
  const known = [...released(p), ...releases(p).map((r) => r.slice(8)), own].filter((v) => v && isVersion(v)).sort(compare);
  const [a, b, c] = numbers(known.at(-1) ?? "0.0.0");
  return [`${a}.${b}.${c + 1}`, `${a}.${b + 1}.0`, `${a + 1}.0.0`];
}
export const released = (p) => git(p.root, "tag", "--list", "v*").split("\n").map((t) => t.slice(1)).filter(isVersion).sort(compare);

const askForRelease = (p) =>
  `No release is open, and a feature is only merged into one. Ask the person whether to create it, and which version: ${nextVersions(p).join(", ")} or another.\nThen: forklift release new <version>`;

/** The branch that a new task starts from. */
export function baseOf(p, branch, from) {
  const { main, flow } = p.settings;
  if (!flow) {
    if (from) throw refusal(p, `--from needs "flow" in forklift.json: every task starts from ${main} here.`);
    return main;
  }
  const open = releases(p);
  const feature = kind(p, branch) === "feature";
  if (feature && open.length === 0) throw refusal(p, askForRelease(p));
  const can = feature ? open : [main, ...open];
  if (from && !can.includes(from)) throw refusal(p, `${branch} can't start from ${from}: there is ${can.join(", ")}.`);
  if (feature && !from && open.length > 1) throw refusal(p, `Several releases are open: ask the person for which one it is, then add --from=<release>. There are ${open.join(", ")}.`);
  return from ?? can[0];
}

/** Refuses a merge that the rules don't allow. */
export function checkMerge(p, branch, to) {
  const { main } = p.settings;
  if (!p.settings.flow) {
    if (to && to !== main) throw refusal(p, `Everything is merged into ${main} here ("flow" is off in forklift.json).`);
    return;
  }
  checkName(p, branch);
  const feature = kind(p, branch) === "feature";
  const can = feature ? releases(p) : targets(p);
  if (can.length === 0) throw refusal(p, askForRelease(p));
  const how = `forklift land --to=<${can.join("|")}>`;
  if (!to) throw refusal(p, `Nothing is merged before the person has tried it and agreed. Show them the result (forklift demo), ask where to merge ${branch}, then: ${how}`);
  if (!can.includes(to)) throw refusal(p, `${branch} can't be merged into ${to}${feature && to === main ? `: ${main} only receives releases and fixes` : ""}. Ask the person, then: ${how}`);
}

const DAY = 24 * 3600_000;
const OLD = 14 * DAY;

/** Whether every change of `branch` is in a target, also when its commits were made again there. */
function applied(p, branch) {
  if (mergedInto(p, branch)) return true;
  return targets(p).some((t) => {
    if (git(p.root, "rev-list", "--merges", "--count", `${t}..${branch}`) !== "0") return false;
    return git(p.root, "cherry", t, branch).split("\n").every((l) => l.startsWith("-"));
  });
}

/** The branches that aren't main, a release or deployed code: `{ name, kind, used, merged, at, commits }`. */
export function tasks(p) {
  const fixed = targets(p);
  const taken = new Set(Array.from({ length: p.settings.worktrees }, (_, i) => laneState(p, `lane-${i + 1}`).branch));
  return local(p).filter((b) => !fixed.includes(b) && kind(p, b) !== "env").map((name) => ({
    name,
    kind: kind(p, name),
    used: taken.has(name) || Boolean(openAt(p.root, name)),
    merged: applied(p, name),
    // When it was last moved here, which is later than its last commit after a rebase.
    at: 1000 * Math.max(Number(git(p.root, "log", "-1", "--format=%ct", name)), Number(/@\{(\d+)/.exec(tryGit(p.root, "log", "-g", "-1", "--date=unix", "--format=%gd", name) ?? "")?.[1] ?? 0)),
    commits: ownCommits(p, name),
  }));
}

/** The server that this project is pushed to, if any. */
export function remoteOf(p) {
  const all = git(p.root, "remote").split("\n").filter(Boolean);
  const own = tryGit(p.root, "config", `branch.${p.settings.main}.remote`);
  return all.includes(own) ? own : all.includes("origin") ? "origin" : all[0];
}

/** The server that has the task or release `name`, as far as this computer knows, or null. */
export function serverOf(p, name) {
  const remote = remoteOf(p);
  return remote && ["feature", "fix", "release"].includes(kind(p, name)) && tryGit(p.root, "rev-parse", "--verify", "-q", `refs/remotes/${remote}/${name}`) !== null ? remote : null;
}

/**
 * Removes a merged branch here. Returns what removes it on the server too, and says what happened there: apart, because
 * a server can be slow. It only goes there when the server has nothing that this computer didn't have in it or merge.
 */
export function removeBranch(p, name) {
  const remote = serverOf(p, name);
  // Every commit it was at: after a rebase, the server still has an earlier one. Git forgets them with the branch.
  const had = remote ? (tryGit(p.root, "log", "-g", "--format=%H", `refs/heads/${name}`) ?? "").split("\n") : [];
  git(p.root, "branch", "-q", "-D", name);
  return () => (remote ? removeThere(p, remote, name, had) : "");
}

function removeThere(p, remote, name, had) {
  const ref = `refs/heads/${name}`;
  const ask = (...args) =>
    execFileSync("git", args, { cwd: p.root, encoding: "utf8", timeout: 30_000, stdio: ["ignore", "pipe", "pipe"], env: { ...process.env, GIT_TERMINAL_PROMPT: "0" } }).trim();
  try {
    const at = ask("ls-remote", remote, ref).split("\t")[0];
    if (!at) {
      tryGit(p.root, "update-ref", "-d", `refs/remotes/${remote}/${name}`); // someone removed it already
      return "";
    }
    const merged = had.includes(at) || (tryGit(p.root, "cat-file", "-e", `${at}^{commit}`) !== null && applied(p, at));
    if (!merged) return `${name} stays on ${remote}: it has commits there that were not merged. Tell the person.`;
    // The lease: refused when someone pushed since it was looked at. No hooks: there is nothing to check in a removal.
    ask("push", "-q", "--no-verify", `--force-with-lease=${ref}:${at}`, remote, `:${ref}`);
    return `${name} is removed on ${remote} too.`;
  } catch (e) {
    const why = String(e.stderr || e.message).trim().split("\n")[0];
    return `${name} is still on ${remote} (${why}). Once that is solved: git push ${remote} --delete ${name}`;
  }
}

/** Merged branches that are still on the server, as far as this computer knows. */
function remote(p) {
  const known = git(p.root, "for-each-ref", "--format=%(refname:lstrip=2)", "refs/remotes").split("\n").filter(Boolean);
  return known.filter((r) => {
    const name = r.replace(/^[^/]+\//, "");
    return r.includes("/") && name !== "HEAD" && !["main", "env"].includes(kind(p, name)) && !targets(p).includes(name) && applied(p, `refs/remotes/${r}`);
  });
}

/** Removes the branches of tasks that are merged and that nobody used for a day. Returns their names, and what to say about the server. */
export function removeMerged(p, now = Date.now()) {
  const gone = tasks(p).filter((b) => b.kind && b.kind !== "release" && b.merged && !b.used && now - b.at > DAY);
  return { gone: gone.map((b) => b.name), there: gone.map((b) => removeBranch(p, b.name)()).filter(Boolean) };
}

/** What the person should decide about, a line for each. */
function toDecide(p, now = Date.now()) {
  const days = (b) => Math.floor((now - b.at) / DAY);
  return [
    ...tasks(p).filter((b) => !b.used).flatMap((b) => {
      const what = b.merged ? "all of it is merged" : `${b.commits} commits not merged, nothing for ${days(b)} days`;
      if (!b.kind) return [`${b.name}: not a name that is used here; ${what}`];
      return !b.merged && now - b.at > OLD ? [`${b.name}: ${what}`] : [];
    }),
    ...remote(p).map((r) => `${r}: merged, still on the server (git push ${r.replace("/", " --delete ")})`),
  ];
}

/** The list for `forklift branches`. */
export function list(p) {
  const { main } = p.settings;
  const open = releases(p).map((r) => {
    const behind = Number(git(p.root, "rev-list", "--count", `${r}..${main}`));
    return `  ${r}: ${git(p.root, "rev-list", "--count", `${main}..${r}`)} commits more than ${main}${behind > 0 ? `, ${behind} behind it (forklift release sync)` : ""}`;
  });
  const own = tasks(p).map((b) => `  ${b.name}: ${b.merged ? "merged" : `${b.commits} commits to merge`}${b.used ? ", in use" : ""}`);
  const ask = toDecide(p);
  const remote = remoteOf(p);
  // As git last saw them on the server.
  const envs = remote ? git(p.root, "for-each-ref", "--format=  %(refname:lstrip=3): at %(objectname:short) %(subject)", `refs/remotes/${remote}/env/`) : "";
  return [
    "Releases", ...(open.length > 0 ? open : ["  none is open"]), "", "Tasks", ...(own.length > 0 ? own : ["  none"]),
    ...(envs ? ["", "Deployed", envs] : []),
    ...(ask.length > 0 ? ["", "For the person to decide", ...ask.map((l) => `  ${l}`), "", "forklift branches drop <name>... removes local ones, after saving their commits (forklift rescue)."] : []),
  ].join("\n");
}

/** Removes branches that the person chose, after saving what is merged nowhere. */
export function dropBranches(p, names) {
  const all = tasks(p);
  for (const n of names) {
    const b = all.find((o) => o.name === n);
    if (!b) throw new Refused(`${n} is not a branch that can be removed here: see forklift branches.`);
    if (b.used) throw new Refused(`${n} is in use: finish that task first.`);
  }
  return names.map((n) => {
    const { merged } = all.find((o) => o.name === n);
    const id = mergedInto(p, n) ? null : keepBranch(p, n);
    let there = "";
    if (merged) there = removeBranch(p, n)();
    else git(p.root, "branch", "-q", "-D", n);
    return `Removed ${n}.${there && ` ${there}`}${id ? ` Its commits are saved: forklift rescue ${id} <branch>` : ""}`;
  }).join("\n");
}

/** Once a day, by whoever ran a command: cleans what is merged, and has the person asked about the rest. */
export function keepClean(p) {
  const file = join(p.state, "branches.json");
  if (!p.settings.flow || process.env.CI || Date.now() < (readJson(file)?.until ?? 0)) return;
  writeJson(file, { until: Date.now() + DAY });
  const { gone, there } = removeMerged(p);
  if (gone.length > 0) console.error(`Removed branches that were merged: ${[`${gone.join(", ")}.`, ...there].join("\n")}`);
  const ask = toDecide(p);
  if (ask.length > 0)
    console.error(`\nBranches to clean. When your task leaves room for it, ask the person what to do with each, and remove only what they choose
(forklift branches drop <name>... saves the commits first):\n${ask.map((l) => `- ${l}`).join("\n")}`);
}
