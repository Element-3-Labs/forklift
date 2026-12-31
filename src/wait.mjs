// Waiting for what this computer doesn't decide: a machine of the server, a deploy, a device. The one who waits hears how it
// goes, and after some minutes that it takes too long: then another way to the same result is worth looking for.
import { spawnSync } from "node:child_process";
import { existsSync } from "node:fs";
import { resolve } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import { lasted } from "./events.mjs";
import { ancestry, born, ended, writers } from "./programs.mjs";
import { Refused, tail } from "./project.mjs";

export const LIMIT = 5; // minutes
const FIRST = 60; // seconds, unless the project says otherwise
const TRIES = 5;

/** The line that says so. What shows it to the person doesn't draw bold letters. */
export const tooLong = (what, seconds) => `⏳ WAITING TOO LONG - try to find another way: ${what}, for ${lasted(seconds)} already (forklift guide waiting)`;

/** Says when something waits past the limit, then each time that its wait has doubled: `late(name, seconds)`. */
export function patience(limit) {
  const next = new Map();
  return (name, seconds) => {
    if (seconds < (next.get(name) ?? limit)) return false;
    next.set(name, seconds * 2);
    return true;
  };
}

/**
 * When a wait speaks: at the start, after `first` seconds, then each time that it lasted twice as long as when it last spoke. At once
 * when what it sees (`key`) changed, or when it `must`. Each line wakes an agent, which then writes one more to the person.
 */
export function rhythm(first = FIRST) {
  let next = 0;
  let before;
  return (seconds, key, must = false) => {
    const changed = before !== undefined && key !== before;
    before = key;
    if (!must && !changed && seconds < next) return false;
    next = Math.max(first, seconds * 2);
    return true;
  };
}

/** What a run on GitHub is at: `{ waits: [{ name, what, seconds }], said, key, ended, failed }`. */
export function look(run, jobs, now = Date.now()) {
  const since = (at) => Math.max(0, (now - Date.parse(at)) / 1000);
  const ended = jobs.filter((j) => j.status === "completed");
  const going = jobs.filter((j) => j.status === "in_progress");
  const why = (j) => (j.status === "waiting" ? "waits for an approval" : `waits for a machine${j.labels?.length > 0 ? ` (${j.labels.join(", ")})` : ""}`);
  const waits = jobs
    .filter((j) => j.status !== "completed" && j.status !== "in_progress")
    .map((j) => ({ name: j.name, what: `${j.name} ${why(j)}`, seconds: since(j.created_at) }));
  // Held back as a whole, such as behind another run of the same group: it has no job yet.
  if (jobs.length === 0 && run.status !== "completed") waits.push({ name: "", what: `${run.name} waits to start`, seconds: since(run.run_started_at ?? run.created_at) });
  const parts = [`${ended.length} of ${jobs.length} jobs ended`, going.length > 0 && `${going.map((j) => j.name).join(", ")} under way`, ...waits.map((w) => `${w.what}, for ${lasted(w.seconds)}`)];
  return {
    waits,
    said: `${run.name}: ${parts.filter(Boolean).join("; ")}`,
    key: JSON.stringify([ended.map((j) => j.name), waits.map((w) => w.what)]), // without the times
    ended: run.status === "completed",
    failed: run.status === "completed" && !["success", "skipped", "neutral"].includes(run.conclusion),
    bad: ended.filter((j) => !["success", "skipped", "neutral"].includes(j.conclusion)).map((j) => `${j.name}: ${j.conclusion}`),
  };
}

/** What GitHub answers about its runs. */
export function api(cwd, path, timeout = 60_000) {
  const r = spawnSync("gh", ["api", path], { cwd, encoding: "utf8", timeout, maxBuffer: 1 << 26 });
  if (r.error?.code === "ENOENT") throw new Refused('GitHub\'s program `gh` is not installed. For anything else: forklift wait "<what>" -- <command that succeeds once it is there>');
  if (r.status !== 0) throw new Refused(`GitHub doesn't answer about ${/runs\/\d+/.test(path) ? "this run" : "its runs"}: ${(r.stderr || r.error?.message || "").trim()}`);
  return JSON.parse(r.stdout);
}

/** Looks again and again, with `see() -> { waits, said, key, ended }`, until it ended. Returns what was seen last. */
async function until(see, limit, say, first, most = 15_000) {
  const late = patience(limit * 60);
  // Seldom enough for a server, and several times before the limit.
  const every = Math.min(most, Math.max(100, (limit * 60_000) / 5));
  const due = rhythm(first);
  for (const start = Date.now(); ; await sleep(every)) {
    const seen = see();
    if (seen.ended) return seen;
    const over = seen.waits.filter((w) => late(w.name, w.seconds));
    for (const w of over) say(w.late ?? tooLong(w.what, w.seconds));
    if (due((Date.now() - start) / 1000, seen.key ?? "", over.length > 0) && over.length === 0) say(seen.said);
  }
}

/** Waits for a run on GitHub. Whether it passed. */
export async function waitForRun(cwd, id, { limit = LIMIT, say = console.log, first = FIRST } = {}) {
  const base = `repos/{owner}/{repo}/actions/runs/${id}`;
  let last;
  let wrong = 0;
  const seen = await until(() => {
    try {
      last = look(api(cwd, base), api(cwd, `${base}/jobs?per_page=100`).jobs);
      wrong = 0;
    } catch (e) {
      // The network may be away for a moment, once it has answered.
      if (!last || ++wrong >= TRIES) throw e;
    }
    return last;
  }, limit, say, first);
  say(seen.failed ? `${seen.said}. It failed${seen.bad.length > 0 ? `: ${seen.bad.join(", ")}` : ""}. Its log: gh run view ${id} --log-failed` : `${seen.said}. It passed.`);
  return !seen.failed;
}

/** What to say of a command that looks for a program by words that this wait has in its own command too, or "". */
export function findsItself(command) {
  const pgrep = [...command.matchAll(/\bpgrep\b([^|;&\n]*)/g)].some(([, args]) => (/\s-\w*f|\s--full\b/.test(args) || /\b(node|forklift|(ba|z|da)?sh)\b/.test(args)) && !args.includes("["));
  const ps = [...command.matchAll(/\bps\b([^|;&\n]*)\|\s*[ef]?grep\b([^;&\n]*)/g)].some(([, args, words]) => !/\s-\w*p/.test(args) && !words.includes("["));
  if (!pgrep && !ps) return "";
  return `⚠️ This looks for a program with ${pgrep ? "pgrep" : "ps and grep"}, by words that are in the command of this wait too: it may find itself, and never end. Follow the program instead: forklift wait "<what>" --pid=<pid>, or --log=<the file it writes to>`;
}

// The last line that Claude Code adds to the output of a background task once it ended. No document of theirs says so: without it,
// the end is seen from who still writes to the file.
const MARK = /^\[(?:exited with code (\d+)|killed)\]$/;
const LAST = 15; // lines that are shown
const GRACE = 2000; // for that line to come

/** The end of a log: `{ lines, code, killed }`. `code` is null when the log doesn't say how it ended. */
function endOf(log) {
  const lines = tail(log, 64 << 10).split("\n").map((l) => l.replace(/\x1b\[[\d;?]*[A-Za-z]/g, "").replace(/\r+$/, "").split("\r").at(-1).trimEnd());
  while (lines.at(-1) === "") lines.pop();
  const m = MARK.exec(lines.at(-1) ?? "");
  if (m) lines.pop();
  while (lines.at(-1) === "") lines.pop();
  return { lines: lines.slice(-LAST), code: m?.[1] === undefined ? null : Number(m[1]), killed: Boolean(m) && m[1] === undefined };
}

/**
 * Follows a program of this computer to its end, by its number (`pid`), by what it writes (`log`), or both. True when it passed,
 * false when it failed, null when nothing tells.
 */
export async function waitForProgram(cwd, what, { pid, log, limit = LIMIT, say = console.log, first = FIRST } = {}) {
  const file = log && resolve(cwd, log);
  if (file && !existsSync(file)) throw new Refused(`There is no file ${file}.`);
  if (pid && ancestry().has(pid)) throw new Refused(`${pid} is this wait itself, or what started it: it would never end. Give the number of the program to follow.`);
  const since = pid && born(pid);
  const start = Date.now();
  let looks = 0;
  let quiet; // since when nothing runs, as far as it can be seen
  let end = { lines: [], code: null, killed: false };
  await until(() => {
    looks++;
    if (file) end = endOf(file);
    const seconds = (Date.now() - start) / 1000;
    const last = end.lines.at(-1) ? ` Its last line: ${end.lines.at(-1).trim().slice(0, 120)}` : "";
    const over = pid ? !since || ended(pid, since) : writers(file)?.length === 0;
    quiet = over ? (quiet ?? Date.now()) : undefined;
    return {
      ended: end.code !== null || end.killed || (over && (!file || Date.now() - quiet >= GRACE)),
      said: `${what}: still runs, for ${lasted(seconds)}.${last}`,
      waits: [{ name: what, seconds, late: `⏳ ${what}: takes longer than expected, for ${lasted(seconds)} already. See whether it still gets on.${last}` }],
    };
  }, limit, say, first, 1000);
  const after = looks === 1 || (pid && !since) ? "had ended already" : `ended after ${lasted((Date.now() - start) / 1000)}`;
  const lines = end.lines.length > 0 ? ` The end of ${file}:\n${end.lines.join("\n")}` : "";
  if (end.code === 0) say(`${what}: passed, ${after}.`);
  else if (end.code !== null) say(`${what}: FAILED with code ${end.code}, ${after}.${lines}`);
  else if (end.killed) say(`${what}: was stopped, ${after}. It neither passed nor failed.${lines}`);
  else say(`${what}: ${after}. Whether it passed isn't known here: look at what it said.${lines}`);
  return end.code === null ? null : end.code === 0;
}

/** Waits until a command succeeds. */
export async function waitFor(cwd, what, words, { limit = LIMIT, say = console.log, first = FIRST } = {}) {
  const start = Date.now();
  const [program, ...args] = words.length === 1 ? ["sh", "-c", words[0]] : words;
  const itself = findsItself(words.join(" "));
  if (itself) say(itself);
  await until(() => {
    const r = spawnSync(program, args, { cwd, stdio: "ignore", timeout: 60_000 });
    if (r.error?.code === "ENOENT" || r.status === 127) throw new Refused(`This command doesn't exist: ${words.join(" ")}`);
    const seconds = (Date.now() - start) / 1000;
    return { ended: r.status === 0, said: `waiting for ${what}, for ${lasted(seconds)}`, waits: [{ name: what, what: `waiting for ${what}`, seconds }] };
  }, limit, say, first);
  say(`${what}: there, after ${lasted((Date.now() - start) / 1000)}.`);
}
