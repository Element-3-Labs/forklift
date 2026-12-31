// How far things are: what runs now, in every worktree, and the steps of a task. Kept in files, so that a
// command running in the background can be followed from anywhere.
import { mkdirSync, readdirSync, rmSync } from "node:fs";
import { basename, join } from "node:path";
import { readJson, Refused, writeJson } from "./project.mjs";
import { alive } from "./queue.mjs";
import { lasted } from "./events.mjs";
import { aboutNow, SIGN } from "./say.mjs";

// What test programs print. `total` announces tests to come, `done` is a line for each that ended (or for
// several: the number it captures), `percent` is their own percentage.
const KNOWN = [
  { total: /^Running (\d+) tests? using /, done: /^\s+(?:✓|✘|ok|x|-)\s+\d+ .*›/, failed: /^\s+(?:✘|x)\s+\d+ (.*›.*)$/, passed: /^\s+(?:✓|ok)\s+\d+ (.*›.*)$/ }, // Playwright
  { total: /^running (\d+) tests?$/, done: /^test .+ \.\.\. /, failed: /^test (.+) \.\.\. FAILED/ }, // cargo
  { done: /^(?:\S+ \S+: )?\s*[✓❯×] .*\((\d+) tests?\b/, failed: /^(?:\S+ \S+: )?\s+× (?!.*\(\d+ tests?\b)(.+)$/ }, // Vitest
  { percent: /\[\s*(\d+)%\]\s*$/, failed: /^FAILED (\S+)/ }, // pytest
  { done: /^\s*[✔✖] .+ \([\d.]+ms\)$/, failed: /^\s*✖ (.+ \([\d.]+ms\))$/ }, // Node
];
// biome-ignore lint/suspicious/noControlCharactersInRegex: the colors of the terminal
const COLORS = /\x1b\[[0-9;]*[A-Za-z]/g;

const TOOK = /[\s(]([\d.]+)(ms|s|m)\)?\s*$/;
/** The name of a test, without its time and its number of tries. */
const bare = (name) => name.replace(/\s*\(?[\d.]+(?:ms|s|m)\)?\s*$/, "").replace(/ \(retry #\d+\)/, "").trim().slice(0, 160);

/** Counts tests in the output of a command, given to `read` piece by piece. */
export function counter(own) {
  const patterns = own ? [Object.fromEntries(Object.entries(own).map(([k, v]) => [k, new RegExp(v)]))] : KNOWN;
  const seen = { total: 0, done: 0, percent: null };
  const failed = new Set();
  const retried = new Set();
  const slow = new Map();
  let rest = "";
  return {
    seen,
    /** The tests that failed, those that then passed when tried again, and the slowest. */
    named: () => ({
      failed: [...failed].slice(0, 50),
      retried: [...retried],
      slow: [...slow].sort((a, b) => b[1] - a[1]).slice(0, 5),
    }),
    read(text) {
      const lines = (rest + text).split(/\r?\n|\r/);
      rest = lines.pop().slice(-2000);
      for (const raw of lines) {
        const l = raw.replace(COLORS, "");
        for (const p of patterns) {
          const wrong = p.failed?.exec(l);
          const right = !wrong && failed.size > 0 && p.passed?.exec(l);
          if (wrong) failed.add(bare(wrong[1]));
          if (right && failed.has(bare(right[1]))) retried.add(bare(right[1]));
          const total = p.total?.exec(l);
          const done = !total && p.done?.exec(l);
          const percent = p.percent?.exec(l);
          if (total) seen.total += Number(total[1]);
          if (done) seen.done += Number(done[1] ?? 1);
          const took = done && TOOK.exec(l);
          if (took) {
            slow.set(bare(l.replace(/^(?:\S+ \S+: )?\s*\S+\s+(?:\d+ )?/, "")), Number(took[1]) * { ms: 0.001, s: 1, m: 60 }[took[2]]);
            if (slow.size > 200) for (const [n] of [...slow].sort((a, b) => b[1] - a[1]).slice(20)) slow.delete(n);
          }
          if (percent) seen.percent = Number(percent[1]);
          if (total || done || percent) break;
        }
      }
    },
  };
}

const folder = (p) => join(p.state, "progress");

/** Says that `name` runs in the folder `at`, until `end()`. `update` changes what is said of it. */
export function announce(p, name, at, first = {}) {
  mkdirSync(folder(p), { recursive: true });
  const file = join(folder(p), `run-${process.pid}-${name.replace(/[^\w-]+/g, "_").slice(0, 60)}.json`);
  const state = { pid: process.pid, name, at, from: p.here, branch: aboutNow(), run: process.env.FORKLIFT_RUN ?? null, startedAt: Date.now(), ...first };
  let written = 0;
  let later;
  const write = () => {
    clearTimeout(later);
    later = undefined;
    written = Date.now();
    writeJson(file, state);
  };
  const gone = () => rmSync(file, { force: true });
  process.on("exit", gone);
  write();
  return {
    update(change, now = false) {
      Object.assign(state, change);
      if (now || Date.now() - written > 1000) write();
      else later ??= setTimeout(write, 1000).unref();
    },
    end() {
      clearTimeout(later);
      process.off("exit", gone);
      gone();
    },
  };
}

/** What runs now, in every worktree. What a killed command left is removed. */
export function running(p) {
  let files = [];
  try {
    files = readdirSync(folder(p)).filter((f) => {
      // Killed between writing a file and renaming it.
      const part = /^run-.*\.json\.(\d+)$/.exec(f);
      if (part && !alive(Number(part[1]))) rmSync(join(folder(p), f), { force: true });
      return /^run-.*\.json$/.test(f);
    });
  } catch {}
  const all = [];
  for (const f of files) {
    const r = readJson(join(folder(p), f));
    if (r && alive(r.pid)) all.push(r);
    else if (r) rmSync(join(folder(p), f), { force: true });
  }
  // A command that waits in the queue by itself knows better than the task it belongs to.
  const inner = new Map(all.filter((r) => r.run).map((r) => [r.run, r]));
  return all
    .filter((r) => !r.run || !all.some((o) => o.id === r.run))
    .map((r) => {
      const i = inner.get(r.id);
      return i ? { ...r, waiting: i.waiting, startedAt: i.startedAt, expected: i.expected ?? r.expected } : r;
    })
    .sort((a, b) => a.startedAt - b.startedAt);
}

/** What is said of the time left, with that of the tasks that follow in the same command. */
const rest = (r, e) => e.left && `${e.left} left${r.then >= 30 ? `, then ${left(r.then)} for what follows` : ""}${r.unknown?.length > 0 ? `, then ${r.unknown.join(", ")}, time not known` : ""}`;
const left = (s) => (s < 60 ? "less than a minute" : `about ${Math.round(s / 60)} min`);

const UNKNOWN = "time left not known";
const GUESS = 90; // a time alone never says that something is almost done
const PACE = 10; // tests that ended before their pace says something: the first ones start together

/**
 * How far `r` is: `{ percent, said, left }`. `percent` is null when nothing tells it. The time left comes from the tests that run now, when the
 * command names them, or their pace; from the last run only when that did the same. `r.varies`: it chooses its tests, so it didn't.
 */
export function estimate(r, now = Date.now()) {
  const spent = (now - r.startedAt) / 1000;
  const cap = (n, most = 99) => Math.max(0, Math.min(most, Math.floor(n)));
  if (r.waiting) return { percent: 0, said: `waiting for its turn for ${lasted(spent)}`, left: null };
  if (r.tests) {
    const { total, done, part, all, rest: more, since } = r.tests;
    const time = all === null ? 0 : Math.min(all - (now - since) / 1000, more);
    const over = done < total && time <= 0;
    return { percent: cap(part * 100), said: `${done} of ${total} tests${over ? `, ${UNKNOWN}` : ""}`, left: done < total && !over ? left(time) : null };
  }
  // Several programs in a row each announce their own tests: the last run knows how many there are in all.
  const total = Math.max(r.total ?? 0, r.before ?? 0);
  const done = r.done ?? 0;
  if (total > 0 && (done > 0 || !r.expected)) {
    const part = Math.min(1, done / total);
    const since = (now - (r.firstAt ?? r.startedAt)) / 1000;
    const more = done >= PACE && part >= 0.05 && part < 1 ? left((since * (1 - part)) / part) : null;
    return { percent: cap(part * 100, total > (r.total ?? 0) ? GUESS : 99), said: `${Math.min(done, total)} of ${total} tests${more || part === 1 ? "" : `, ${UNKNOWN}`}`, left: more };
  }
  if (r.percent != null) return { percent: cap(r.percent), said: UNKNOWN, left: null };
  if (!r.expected) return { percent: null, said: `for ${lasted(spent)}, ${UNKNOWN}${r.varies ? "" : ": first run"}`, left: null };
  if (spent >= r.expected) return { percent: null, said: `${lasted(spent)} so far, longer than last time (${lasted(r.expected)}), ${UNKNOWN}`, left: null };
  return { percent: cap((spent / r.expected) * 100, GUESS), said: null, left: left(r.expected - spent) };
}

const BAR = 20;
const bar = (percent) => "█".repeat(Math.round((percent / 100) * BAR)).padEnd(BAR, "░");

/** What every progress line looks like: the sign, a bar, the percentage and `what`, with `far` below it. */
const barred = (percent, what, far, below) => `${SIGN} ${bar(percent)}  ${`${percent}%`.padStart(3)}  ${what}${far ? `${below}${far}` : ""}`;

/** Between the two lines in a message: the spaces keep Markdown from joining them. */
export const BREAK = "  \n";

/**
 * How far what runs is, the same everywhere. One line without a bar when nothing tells the percentage. `branch` is named
 * when given. `below` comes before how far it is: `BREAK` in a message, a plain new line where text is shown as it is.
 */
export function drawn(r, { now, branch, below = BREAK } = {}) {
  const e = estimate(r, now);
  const what = `${[r.name, r.of?.replace(" of ", "/")].filter(Boolean).join(" ")}${branch ? ` (${branch})` : ""}`;
  const far = [e.said, rest(r, e)].filter(Boolean).join(" · ");
  return e.percent === null || r.waiting ? `${SIGN} ${what}: ${far}` : barred(e.percent, what, far, below);
}

/** The same in one line and without the sign, for a list of what runs. */
export const listed = (r, branch) => drawn(r, { branch, below: " · " }).slice(SIGN.length + 1);

/** Notes that `forklift follow`, or `wait`, shows the person what runs in the checkout `p.here`, for as long as this process lives. */
export function showing(p, by = "follow") {
  const file = join(folder(p), `${by}-${process.pid}.json`);
  writeJson(file, { pid: process.pid, here: p.here });
  process.on("exit", () => rmSync(file, { force: true }));
}

/** Whether a `forklift follow`, or `wait`, does so, from there or from the main checkout. */
export function isShown(p, by = "follow") {
  let files = [];
  try {
    files = readdirSync(folder(p)).filter((f) => f.startsWith(`${by}-`) && /-\d+\.json$/.test(f));
  } catch {}
  return files.some((f) => {
    const s = readJson(join(folder(p), f));
    if (s && alive(s.pid)) return s.here === p.here || s.here === p.root;
    if (s) rmSync(join(folder(p), f), { force: true });
    return false;
  });
}

/** Those of `ids` that weren't given here before: what is said once is not said again. */
export function firstTold(p, ids) {
  const file = join(folder(p), "told.json");
  const before = readJson(file) ?? [];
  const fresh = new Set(ids.filter((id) => !before.includes(id)));
  if (fresh.size > 0) {
    mkdirSync(folder(p), { recursive: true });
    writeJson(file, [...before, ...fresh].slice(-200));
  }
  return fresh;
}

// The steps of a task, for each worktree.
const plan = (p, name) => join(folder(p), `steps-${name}.json`);
export const stepsIn = (p, name) => readJson(plan(p, name));
export const forget = (p, name) => rmSync(plan(p, name), { force: true });

export function setSteps(p, name, steps) {
  if (steps.length === 0) throw new Refused('Name the steps: forklift steps "Read the code" "Server" "App" "Land"');
  const s = { steps, at: 0, part: 0, since: Date.now() };
  writeJson(plan(p, name), s);
  return s;
}

/** Goes to the next step, or notes how far this one is (`part`, in percent). */
export function step(p, name, part) {
  const s = stepsIn(p, name);
  if (!s) throw new Refused('No steps here yet: forklift steps "Read the code" "Server" "App" "Land"');
  if (part === undefined) {
    if (s.at === s.steps.length - 1) throw new Refused(`"${s.steps[s.at]}" is the last step. When it is done: forklift done`);
    Object.assign(s, { took: s.since ? (Date.now() - s.since) / 1000 : null, since: Date.now(), at: s.at + 1, part: 0 });
  } else {
    const n = /^\d{1,3}%?$/.test(part) ? Number.parseInt(part, 10) : Number.NaN;
    if (!(n >= 0 && n <= 100)) throw new Refused(`"${part}" is not a percentage: forklift step 40%, or forklift step for the next one.`);
    s.part = n;
  }
  writeJson(plan(p, name), s);
  return s;
}

export const overall = (s) => Math.min(99, Math.floor(((s.at + s.part / 100) / s.steps.length) * 100));
export const overallLine = (s, branch) => barred(overall(s), `OVERALL${branch ? ` (${branch})` : ""}`, `step ${s.at + 1} of ${s.steps.length}: ${s.steps[s.at]}`, BREAK);
export const place = (r) => basename(r.at);
