// `npm run test:related`: the tests about what this branch changes, those that failed in the last full run, and no other.
//   --list    what would run, and why        --force   also what passed on the same files
// The whole suite (`npm test`) runs in the full run and before a release. A change that can't be placed runs the guards.
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readdirSync, readFileSync, statSync, rmSync, writeFileSync } from "node:fs";
import { basename, dirname, join } from "node:path";
import { run } from "node:test";
import { spec } from "node:test/reporters";
import { fileURLToPath } from "node:url";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");

/** What goes through forklift from one end to the other: for what everything stands on. */
export const GUARDS = ["help", "lanes", "land", "tasks"];

/** The tests about a module, besides those with its name (`release`: also `release-publish`). */
export const ABOUT = {
  branches: ["base", "merged-branches", "merged-branches-server", "other-tasks", "release", "release-deploy", "release-publish", "release-sync"],
  ci: ["release-ci"],
  events: ["learn", "reporting", "stats", "times"],
  guide: ["small", "hook", "init", "rules", "update"],
  demo: ["look", "demo", "demo-pause", "tasks"],
  doctor: ["deploys-unmade", "doctor", "chosen-tests", "demo"],
  hook: ["small", "release", "release-deploy", "rules"],
  init: ["doctor", "hook", "rules", "update"],
  full: ["chosen-tests", "doctor", "release-publish"],
  land: ["base", "chosen-tests", "follow-in-the-way", "full", "release-publish", "release-sync", "stopped"],
  lanes: ["base", "clean", "follow-in-the-way", "land", "learn", "other-tasks", "prepare", "remove", "reporting", "shells-in-the-way", "small"],
  news: ["coordinate", "hook", "land", "land-together"],
  presets: ["init", "land", "reuse"],
  path: ["hook", "init", "rules"],
  programs: ["demo", "wait-program", "follow-in-the-way", "lanes", "remove", "shells-in-the-way", "still-running", "stopped"],
  progress: ["follow", "wait", "reporting", "stats"],
  project: [...GUARDS, "branches", "init", "prepare", "queue"],
  queue: ["land-together", "tasks"],
  rescue: ["branches", "remove", "transfer"],
  results: ["base", "chosen-tests", "demo-pause", "full", "prepare", "queue", "stats", "still-running", "stopped", "tasks"],
  say: ["reporting", "follow", "hook"],
  shell: ["hook"],
  space: ["clean"],
  move: ["transfer"],
  parcel: ["transfer", "transfer-safe"],
  technologies: ["transfer", "transfer-undecided"],
  transfer: ["doctor", "init", "update"],
  speed: ["doctor", "doctor-speed"],
};

/** `{ tests: Map(test -> the file that asks for it), unknown }` for these changed files. `all`: the names of the tests. */
export function related(changed, all) {
  const tests = new Map();
  const unknown = [];
  const add = (names, file) => names.filter((n) => all.includes(n) && !tests.has(n)).forEach((n) => tests.set(n, file));
  for (const file of changed) {
    const name = basename(file).replace(/(\.test)?\.mjs$/, "");
    if (/^test\/.*\.test\.mjs$/.test(file)) add([name], file);
    else if (file === "test/demos.mjs") add(["demo", "demo-pause"], file);
    else if (file === "site/look.mjs" || file === "src/look-probe.js") add(["look"], file);
    else if (/^src\/.*\.mjs$/.test(file)) {
      const own = [...all.filter((t) => t === name || t.startsWith(`${name}-`)), ...(ABOUT[name] ?? [])];
      if (own.length === 0) unknown.push(file);
      add(own.length > 0 ? own : GUARDS, file);
    } else if (file === "DOCUMENTATION.md" || file.startsWith("site/")) add(["guide"], file); // the guides are parts of it; the site has tests of its own
    else if (/\.md$|^assets\/|^\.github\/|^\.claude\/|^\.gitignore$/.test(file)) continue;
    else {
      if (!/^(bin\/forklift\.mjs|test\/helpers\.mjs|package\.json|forklift\.json|scripts\/related\.mjs)$/.test(file)) unknown.push(file);
      add(file.startsWith("scripts/") ? ["related"] : GUARDS, file);
    }
  }
  return { tests, unknown };
}

/** The test files that hold these tests, by the names that a run printed. */
export const holding = (names, texts) => Object.keys(texts).filter((t) => names.some((n) => texts[t].includes(n)));

const git = (...args) => execFileSync("git", args, { cwd: ROOT, encoding: "utf8", maxBuffer: 1 << 28 }).trim();
const lines = (text) => text.split("\n").filter(Boolean);

/** What changed since this branch left the one it came from (FORKLIFT_BASE), or main or a release, whichever is closest; also what isn't committed. */
function changedFiles() {
  const [base] = lines(git("for-each-ref", "--format=%(refname)", ...(process.env.FORKLIFT_BASE ? [`refs/heads/${process.env.FORKLIFT_BASE}`] : ["refs/heads/main", "refs/heads/release"])))
    .map((ref) => git("merge-base", "HEAD", ref))
    .map((at) => ({ at, far: Number(git("rev-list", "--count", `${at}..HEAD`)) }))
    .sort((a, b) => a.far - b.far);
  if (!base) throw new Error("No main or release branch here to compare with.");
  return [...new Set([...lines(git("diff", "--name-only", "--no-renames", base.at)), ...lines(git("ls-files", "-o", "--exclude-standard"))])];
}

/** What passed, for every worktree: a test runs again once a file that asks for it differs. */
function memory(all) {
  const dir = join(git("rev-parse", "--path-format=absolute", "--git-common-dir"), "forklift-tests");
  const files = lines(git("ls-files", "-co", "--exclude-standard")).filter((f) => existsSync(join(ROOT, f)));
  const asks = files.map((f) => [f, related([f], all).tests]);
  const keyOf = (test, failed = "") => {
    const hash = createHash("sha256").update(process.version).update(failed);
    for (const [f, tests] of asks) if (tests.has(test)) hash.update(`\0${f}\0`).update(readFileSync(join(ROOT, f)));
    return join(dir, `${test}-${hash.digest("hex").slice(0, 20)}`);
  };
  return {
    keyOf,
    keep(marks) {
      mkdirSync(dir, { recursive: true });
      for (const m of marks) writeFileSync(m, "");
      const old = readdirSync(dir).map((f) => ({ f, at: statSync(join(dir, f), { throwIfNoEntry: false })?.mtimeMs ?? 0 })).sort((a, b) => b.at - a.at);
      for (const { f } of old.slice(1000)) rmSync(join(dir, f), { force: true });
    },
  };
}

async function main(args) {
  const all = readdirSync(join(ROOT, "test")).filter((f) => f.endsWith(".test.mjs")).map((f) => f.replace(".test.mjs", ""));
  const fileOf = (t) => join(ROOT, "test", `${t}.test.mjs`);
  const { tests, unknown } = related(changedFiles(), all);
  for (const f of unknown) console.log(`Nothing says which tests are about ${f}: the general ones run. Place it in scripts/related.mjs.`);
  const { keyOf, keep } = memory(all);
  // Those that failed in a full run: what passed before that doesn't count for them, what passed since does.
  const failed = process.env.FORKLIFT_FAILED ?? "";
  const again = new Set(holding(lines(failed), Object.fromEntries(all.map((n) => [n, readFileSync(fileOf(n), "utf8")]))));
  for (const t of again) tests.set(t, "failed in the last full run");
  const mark = (t) => keyOf(t, again.has(t) ? failed : "");
  const passed = args.includes("--force") ? [] : [...tests.keys()].filter((t) => existsSync(mark(t)));
  for (const t of passed) tests.delete(t);
  if (passed.length > 0) console.log(`Passed already on the same files: ${passed.join(", ")}.`);
  for (const [t, why] of tests) console.log(`  ${t.padEnd(24)} ${why}`);
  console.log(`${tests.size} of ${all.length} test files.`);
  if (tests.size === 0 || args.includes("--list")) return;

  const before = new Map([...tests.keys()].map((t) => [t, mark(t)]));
  const [good, bad] = [new Set(), new Set()];
  const nameOf = (e) => basename(e.file ?? "").replace(".test.mjs", "");
  const stream = run({ files: [...tests.keys()].map(fileOf), concurrency: true });
  stream.on("test:pass", (e) => good.add(nameOf(e)));
  stream.on("test:fail", (e) => bad.add(nameOf(e)));
  stream.compose(spec).pipe(process.stdout);
  await new Promise((resolve, reject) => stream.on("end", resolve).on("error", reject));
  // Not those edited meanwhile: what passed isn't what is there.
  keep([...before].filter(([t, key]) => good.has(t) && !bad.has(t) && mark(t) === key).map(([, key]) => key));
  const silent = [...tests.keys()].filter((t) => !good.has(t) && !bad.has(t));
  if (silent.length > 0) console.error(`No test ran in ${silent.join(", ")}.`);
  if (bad.size > 0 || silent.length > 0) process.exitCode = 1;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) await main(process.argv.slice(2));
