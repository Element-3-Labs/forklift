// The project around a folder: its main checkout, its settings (`forklift.json`), and where its state is.
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { closeSync, existsSync, fstatSync, mkdirSync, openSync, readFileSync, readSync, realpathSync, renameSync, writeFileSync } from "node:fs";
import { availableParallelism, homedir } from "node:os";
import { basename, dirname, join } from "node:path";
import { KINDS } from "./notify.mjs";
import { BUILDS, withPresets } from "./presets.mjs";

/** An error that says what to do: shown without its stack. */
export class Refused extends Error {}
/** Something was stopped before it ended: neither passed nor failed. */
export class Stopped extends Refused {}

export function git(cwd, ...args) {
  return execFileSync("git", args, { cwd, encoding: "utf8", maxBuffer: 1 << 28, stdio: ["ignore", "pipe", "pipe"] }).trimEnd();
}
/** The same, or null when git refuses. */
export function tryGit(cwd, ...args) {
  try {
    return git(cwd, ...args);
  } catch {
    return null;
  }
}

/** The worktrees of the repository, the main checkout first: `{ dir, locked }`. */
export function worktrees(root) {
  return git(root, "worktree", "list", "--porcelain").split("\n\n").filter(Boolean).map((w) => {
    const lines = w.split("\n");
    return { dir: lines[0].slice("worktree ".length), locked: lines.some((l) => /^locked\b/.test(l)) };
  });
}

/** The folder of the checkout that has `branch` open, if any. */
export const openAt = (root, branch) =>
  git(root, "worktree", "list", "--porcelain").split("\n\n").find((w) => w.split("\n").includes(`branch refs/heads/${branch}`))?.split("\n")[0].slice("worktree ".length);

export const readJson = (file) => {
  try {
    return JSON.parse(readFileSync(file, "utf8"));
  } catch {
    return null;
  }
};
/** The end of a file, which may be very long. */
export function tail(file, size = 256 << 10) {
  const fd = openSync(file, "r");
  try {
    const all = fstatSync(fd).size;
    const buffer = Buffer.alloc(Math.min(size, all));
    readSync(fd, buffer, 0, buffer.length, all - buffer.length);
    return buffer.toString("utf8");
  } finally {
    closeSync(fd);
  }
}

/** Written whole or not at all: other processes read it meanwhile. */
export function writeJson(file, value) {
  mkdirSync(dirname(file), { recursive: true });
  const part = `${file}.${process.pid}`;
  writeFileSync(part, `${JSON.stringify(value, null, 1)}\n`);
  renameSync(part, file);
}

const DEFAULTS = {
  main: "main",
  flow: true,
  folder: ".worktrees",
  worktrees: 4,
  places: 2,
  keepFree: 20,
  presets: [],
  install: [],
  warm: [],
  cores: [],
  checkEnv: {},
  builds: [],
  tasks: {},
  check: [],
  full: [],
  prepare: [],
  notify: true,
  progress: null,
  landLimit: null,
  hooks: true,
  ports: null,
  demo: null,
  transfer: null,
};

const LIMIT = 60;
const SHORTEST = 30;
const isLimit = (v) => v === false || (typeof v === "number" && Number.isFinite(v) && v >= SHORTEST);

/** What FORKLIFT_PROGRESS says, for one person: seconds, false for "off", null when it isn't set, undefined when it can't be read. */
export function ownLimit(env = process.env) {
  const own = env.FORKLIFT_PROGRESS?.trim();
  if (!own) return null;
  const v = own === "off" || own === "false" ? false : Number(own);
  return isLimit(v) ? v : undefined;
}

/**
 * How long the person may hear nothing, and what follows from it: `limit` and `remind` (the agent) in seconds, `background` (a
 * command goes there) and `line` (of `forklift follow`) in ms. `forklift wait` speaks after `limit`, then ever less often. All but `line` are null when it is turned off.
 * What can't be read counts as not set: an error here would silence every hook.
 */
export function pace({ progress } = {}, env = process.env) {
  const limit = [ownLimit(env), progress].find(isLimit) ?? LIMIT;
  const part = (s) => Math.round((s * 1000 * 25) / 60);
  return limit === false ? { limit: null, remind: null, background: null, line: part(LIMIT) } : { limit, remind: limit / 2, background: part(limit), line: part(limit) };
}

/** Reads the settings of the checkout at `root`. */
export function settings(root) {
  const file = join(root, "forklift.json");
  if (!existsSync(file)) throw new Refused(`No forklift.json in ${root}: write one first (see forklift guide settings).`);
  let own;
  try {
    own = JSON.parse(readFileSync(file, "utf8"));
  } catch (e) {
    throw new Refused(`${file} is not valid JSON: ${e.message}`);
  }
  const unknown = Object.keys(own).filter((k) => !(k in DEFAULTS) && k !== "$schema");
  if (unknown.length > 0) throw new Refused(`Unknown settings in ${file}: ${unknown.join(", ")}`);
  const all = withPresets({ ...DEFAULTS, ...own });
  const odd = typeof all.notify === "boolean" ? [] : Object.keys(all.notify ?? {}).filter((k) => !KINDS[k]);
  if (odd.length > 0) throw new Refused(`${file}: "notify" names ${odd.join(", ")}: there are ${Object.keys(KINDS).join(", ")}.`);
  if (all.progress !== null && !isLimit(all.progress)) throw new Refused(`${file}: "progress" is the most seconds without a word to the person, ${SHORTEST} or more, or false.`);
  if (all.landLimit !== null && !(typeof all.landLimit === "number" && all.landLimit > 0 && Number.isFinite(all.landLimit))) throw new Refused(`${file}: "landLimit" is how many seconds the checks of a merge may take, such as 120.`);
  for (const list of ["check", "full", "prepare"])
    for (const name of all[list])
      if (!all.tasks[name]) throw new Refused(`${file}: "${list}" names the task "${name}", which doesn't exist.`);
  if (all.demo !== null && typeof all.demo?.run !== "string") throw new Refused(`${file}: "demo" needs a command: { "run": "npm run dev -- --port $FORKLIFT_PORT" }.`);
  if (all.demo) {
    const { run, url, clean, wait, pause, look, ...more } = all.demo;
    if (Object.keys(more).length > 0) throw new Refused(`${file}: "demo" has ${Object.keys(more).join(", ")}: there are run, url, clean, wait, pause, look.`);
    if (look !== undefined && (typeof look !== "string" || !look)) throw new Refused(`${file}: "look" of "demo" is a command.`);
    if (clean !== undefined && typeof clean !== "string") throw new Refused(`${file}: "clean" of "demo" is a command.`);
    if (wait !== undefined && !(wait > 0)) throw new Refused(`${file}: "wait" of "demo" is a number of seconds.`);
    if (pause !== undefined && !Array.isArray(pause)) throw new Refused(`${file}: "pause" of "demo" is a list of tasks.`);
    for (const name of pause ?? []) if (!all.tasks[name]) throw new Refused(`${file}: "pause" of "demo" names the task "${name}", which doesn't exist.`);
  }
  all.transfer = transferOf(all.transfer, file);
  for (const b of all.builds)
    if (!BUILDS[b.kind]) throw new Refused(`${file}: "builds" has the kind "${b.kind}": there are ${Object.keys(BUILDS).join(", ")}.`);
  return all;
}

/** What the project says about `forklift export`, checked and whole. */
function transferOf(own, file) {
  const wrong = (what) => new Refused(`${file}: "transfer" ${what} (forklift guide transfer).`);
  if (own !== null && (typeof own !== "object" || Array.isArray(own))) throw wrong("holds files, keep, skip, secrets, own");
  const { files = [], keep = [], skip = [], secrets = {}, own: theirs, ...more } = own ?? {};
  if (Object.keys(more).length > 0) throw wrong(`has ${Object.keys(more).join(", ")}: there are files, keep, skip, secrets, own`);
  for (const [name, list] of Object.entries({ files, keep, skip })) if (!Array.isArray(list) || list.some((f) => typeof f !== "string" || !f || f.split("/").includes(".."))) throw wrong(`needs a list of paths in "${name}"`);
  const outside = files.find((f) => !/^~\/./.test(f));
  if (outside) throw wrong(`names "${outside}" in "files": those are outside the project, as ~/<path>. What git ignores in the project goes along by itself`);
  if (typeof secrets !== "object" || secrets === null || Object.values(secrets).some((v) => typeof v !== "string" || !v)) throw wrong('says in "secrets" where each one comes from: { "NAME": "~/<file>, or words" }. Never its value');
  if (theirs !== undefined && theirs !== false && (typeof theirs !== "string" || !theirs)) throw wrong('has in "own" the project\'s own command, or false');
  return { files: files.map((f) => f.replace(/\/+$/, "")), keep, skip, secrets, own: theirs, set: own !== null };
}

/** What an edit of forklift.json in the main checkout, not committed, changes in what decides about branches; or nothing. */
export function editedRules(p) {
  const last = tryGit(p.root, "show", "HEAD:forklift.json");
  if (last === null) return "";
  let own;
  try {
    own = JSON.parse(last);
  } catch {
    return "";
  }
  const other = ["flow", "main"].filter((k) => p.settings[k] !== (own[k] ?? DEFAULTS[k]));
  const each = other.map((k) => `"${k}" is ${JSON.stringify(p.settings[k])} in ${join(p.root, "forklift.json")}, and ${JSON.stringify(own[k] ?? DEFAULTS[k])} in its last commit`);
  return each.length > 0 ? `\n${each.join("; ")}: that edit is not committed. Ask whose it is before changing it.` : "";
}

/** Where what can be made again is kept, for every project. */
export const cacheBase = () => process.env.FORKLIFT_CACHE ?? join(homedir(), ".cache", "forklift");

/** The project that `cwd` is in. */
export function project(cwd = process.cwd()) {
  const here = tryGit(cwd, "rev-parse", "--show-toplevel");
  if (!here) throw new Refused(`${cwd} is not in a git repository.`);
  const common = realpathSync(git(cwd, "rev-parse", "--path-format=absolute", "--git-common-dir"));
  const root = dirname(common);
  const id = `${basename(root)}-${createHash("sha256").update(root).digest("hex").slice(0, 6)}`;
  const base = cacheBase();
  return {
    here: realpathSync(here),
    root,
    /** Who has which worktree, and whose turn it is. In .git: never committed, shared by every worktree. */
    state: join(common, "forklift"),
    /** Finished results, which can all be made again. */
    cache: join(base, id),
    // The first time, they are only in the branch that brings them.
    settings: settings(existsSync(join(root, "forklift.json")) ? root : realpathSync(here)),
  };
}

/**
 * The project with the tasks and checks that the checkout `dir` brings: a new check applies to the change that adds it. What the
 * worktrees share stays that of the project: where they are, how many, their ports and the places of the one queue.
 */
export function withSettings(p, dir) {
  const { folder, worktrees, ports, places } = p.settings;
  return { ...p, settings: { ...settings(dir), folder, worktrees, ports, places } };
}

/** The project as this checkout describes it, as landing will. A branch from before the project had settings brings none. */
export const asHere = (p) => (existsSync(join(p.here, "forklift.json")) ? withSettings(p, p.here) : p);

/** What a program needs to run beside the others: the name of its worktree, ports of its own, a database name. */
export function placeOf(p, dir) {
  const { folder, worktrees, ports } = p.settings;
  const name = dirname(dir) === join(p.root, folder) ? basename(dir) : "main";
  const lane = Number(name.match(/^lane-(\d+)$/)?.[1]);
  const slot = lane || { landing: worktrees + 1, full: worktrees + 2 }[name] || 0;
  // Below those that systems give out by themselves, 20 for each worktree.
  const first = ports ?? 10_000 + (Number.parseInt(createHash("sha256").update(p.root).digest("hex").slice(0, 8), 16) % 100) * 200;
  return {
    FORKLIFT_LANE: name,
    FORKLIFT_PORT: String(first + slot * 20),
    FORKLIFT_DB: `${basename(p.root)}_${name}`.toLowerCase().replace(/\W+/g, "_"),
  };
}

/** The processors of one build, so that a build in every place fills the computer just once. */
export const share = (places, cores = availableParallelism()) => Math.max(2, Math.floor(cores / Math.max(1, places)));
