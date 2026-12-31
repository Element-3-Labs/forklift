// What a project's own test command says of its tests, in the file FORKLIFT_REPORT: which ones it runs, which it leaves for
// later, which passed. One fact on a line, its parts separated by tabs, so that any language can write it:
//   run <test> [changed file]...     later <test> [changed file]...     passed <test> [seconds]     failed <test> [seconds]
// And what follows from it: how long each test usually takes, and the tests that a merge left for the next full run.
import { randomUUID } from "node:crypto";
import { mkdirSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { costliest, lasted, median } from "./events.mjs";
import { readJson, tryGit, writeJson } from "./project.mjs";

const DAY = 24 * 3600_000;
const ONE_RUN = 5; // the last durations of a test that are kept

/** What the text of a report says: `run` and `later` are `Map(test -> changed files)`, `passed` and `failed` are `Map(test -> seconds or null)`. */
export function parse(text) {
  const r = { run: new Map(), later: new Map(), passed: new Map(), failed: new Map() };
  for (const l of text.split(/\r?\n/)) {
    const [what, name, ...more] = l.split("\t").map((x) => x.trim());
    if (!name || !Object.hasOwn(r, what)) continue;
    if (what === "run" || what === "later") r[what].set(name, [...new Set([...(r[what].get(name) ?? []), ...more.filter(Boolean)])]);
    else r[what].set(name, more[0] && Number(more[0]) >= 0 ? Number(more[0]) : null);
  }
  for (const n of r.failed.keys()) r.passed.delete(n);
  // It ran after all.
  for (const n of [...r.passed.keys(), ...r.failed.keys()]) r.later.delete(n);
  return r;
}

const timesFile = (p) => join(p.state, "test-times.json");

/** How long each test usually takes, in seconds: `Map(test -> seconds)`. */
export const usualTimes = (p) => new Map(Object.entries(readJson(timesFile(p)) ?? {}).map(([n, list]) => [n, median(list)]));

function learn(p, { passed }) {
  const timed = [...passed].filter(([, s]) => s !== null);
  if (timed.length === 0) return;
  const all = new Map(Object.entries(readJson(timesFile(p)) ?? {}));
  for (const [n, s] of timed) {
    const list = [...(all.get(n) ?? []), s].slice(-ONE_RUN);
    all.delete(n); // those seen last stay longest
    all.set(n, list);
  }
  writeJson(timesFile(p), Object.fromEntries([...all].slice(-5000)));
}

/** The files for one run of a command: `env` names them, `read()` says what was reported so far, `end()` learns from it and removes them. */
export function reporting(p) {
  const folder = join(p.state, "reports");
  mkdirSync(folder, { recursive: true });
  // What a killed command left.
  for (const f of readdirSync(folder)) if (Date.now() - (statSync(join(folder, f), { throwIfNoEntry: false })?.mtimeMs ?? Date.now()) > DAY) rmSync(join(folder, f), { force: true });
  const file = join(folder, randomUUID());
  const times = `${file}.times`;
  writeFileSync(file, "");
  writeFileSync(times, [...usualTimes(p)].map(([n, s]) => `${n}\t${s}\n`).join(""));
  const read = () => {
    try {
      return parse(readFileSync(file, "utf8"));
    } catch {
      return parse("");
    }
  };
  return {
    env: { FORKLIFT_REPORT: file, FORKLIFT_TIMES: times },
    read,
    end() {
      learn(p, read());
      for (const f of [file, times]) rmSync(f, { force: true });
    },
  };
}

// The tests that merges left for later: a file for each merge commit, so that a merge and a full run never write the same one.
const leftFolder = (p) => join(p.state, "left");

/** Notes the tests that the merge `commit` left: `[{ task, test }]`. */
export function leave(p, commit, tests) {
  if (tests.length > 0) writeJson(join(leftFolder(p), `${commit}.json`), { at: Date.now(), tests });
}
export const unleave = (p, commit) => rmSync(join(leftFolder(p), `${commit}.json`), { force: true });

const merges = (p, ref) => {
  let files = [];
  try {
    files = readdirSync(leftFolder(p)).filter((f) => /^[0-9a-f]+\.json$/.test(f));
  } catch {}
  return files.map((f) => f.slice(0, -5)).filter((c) => tryGit(p.root, "merge-base", "--is-ancestor", c, ref) !== null);
};

/** The tests that wait in what `ref` contains: `[{ task, test }]`, each once. */
export function waiting(p, ref) {
  const all = merges(p, ref).flatMap((c) => readJson(join(leftFolder(p), `${c}.json`))?.tests ?? []);
  return [...new Map(all.map((t) => [`${t.task}\t${t.test}`, t])).values()];
}

/** All that waited in what `commit` contains has passed on it. */
export const settle = (p, commit) => merges(p, commit).forEach((c) => unleave(p, c));

/** `queue, radio, search, …`: the first names of a list. */
export const some = (names, most = 8) => names.slice(0, most).join(", ") + (names.length > most ? ", …" : "");
export const testsOf = (n) => `${n} test${n === 1 ? "" : "s"}`;

/**
 * How much test time each changed file asked for: `[file, tests, seconds]`, the most first. `later`: also in the tests that were left. A
 * test that several files asked for counts for each. What nobody measured has no time.
 */
export function askedBy({ run, later, passed, failed }, usual, { left = false } = {}) {
  const each = [...run, ...(left ? later : [])].flatMap(([test, files]) => files.map((f) => [f, 1, passed.get(test) ?? failed.get(test) ?? usual.get(test) ?? 0]));
  return costliest(each);
}

const LONG = 120;
/**
 * Which changed file asked for the most test time, when the tests of a merge took longer than `limit`, or than two minutes without one, or
 * when some were left. Nothing when the command gives no reasons, or when that file asks for a single test: that is no wide mapping.
 */
export function widest(p, results, limit) {
  const told = results.filter((r) => r.report && (r.report.run.size > 0 || r.report.later.size > 0));
  const took = told.reduce((n, r) => n + r.seconds, 0);
  if (took <= (limit ?? LONG) && !told.some((r) => r.report.later.size > 0)) return "";
  const usual = usualTimes(p);
  const [top] = costliest(told.flatMap((r) => askedBy(r.report, usual, { left: true })));
  if (!top || top[1] < 2 || top[2] < 1) return "";
  return `${top[0]} asks for ${testsOf(top[1])}, ${lasted(top[2])} of test time. If most are not about it, its mapping is too wide: forklift guide choosing-tests`;
}

/** What a merge says of its choice, or nothing when no test was left. */
export function leftLine(reports) {
  const later = new Set(reports.flatMap((r) => [...r.later.keys()]));
  if (later.size === 0) return "";
  const run = new Set(reports.flatMap((r) => [...r.run.keys(), ...r.passed.keys()]));
  return `${testsOf(run.size + later.size)} picked, ${run.size} run, ${later.size} left for the release: ${some([...later])}`;
}
