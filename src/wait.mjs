// Waiting for what this computer doesn't decide: a machine of the server, a deploy, a device. The one who waits hears how it
// goes, and after some minutes that it takes too long: then another way to the same result is worth looking for.
import { spawnSync } from "node:child_process";
import { setTimeout as sleep } from "node:timers/promises";
import { lasted } from "./events.mjs";
import { Refused } from "./project.mjs";

export const LIMIT = 5; // minutes
const LINE = 25_000; // unless the project says otherwise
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

/** What a run on GitHub is at: `{ waits: [{ name, what, seconds }], said, ended, failed }`. */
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

/** Looks again and again, with `see() -> { waits, said, ended }`, until it ended. Returns what was seen last. */
async function until(see, limit, say, line) {
  const late = patience(limit * 60);
  // Seldom enough for a server, and several times before the limit.
  const every = Math.min(15_000, Math.max(100, (limit * 60_000) / 5));
  for (let told = 0; ; await sleep(every)) {
    const seen = see();
    if (seen.ended) return seen;
    const over = seen.waits.filter((w) => late(w.name, w.seconds));
    for (const w of over) say(tooLong(w.what, w.seconds));
    if (over.length === 0 && Date.now() - told < line) continue;
    told = Date.now();
    if (over.length === 0) say(seen.said);
  }
}

/** Waits for a run on GitHub. Whether it passed. */
export async function waitForRun(cwd, id, { limit = LIMIT, say = console.log, line = LINE } = {}) {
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
  }, limit, say, line);
  say(seen.failed ? `${seen.said}. It failed${seen.bad.length > 0 ? `: ${seen.bad.join(", ")}` : ""}. Its log: gh run view ${id} --log-failed` : `${seen.said}. It passed.`);
  return !seen.failed;
}

/** Waits until a command succeeds. */
export async function waitFor(cwd, what, words, { limit = LIMIT, say = console.log, line = LINE } = {}) {
  const start = Date.now();
  const [program, ...args] = words.length === 1 ? ["sh", "-c", words[0]] : words;
  await until(() => {
    const r = spawnSync(program, args, { cwd, stdio: "ignore", timeout: 60_000 });
    if (r.error?.code === "ENOENT" || r.status === 127) throw new Refused(`This command doesn't exist: ${words.join(" ")}`);
    const seconds = (Date.now() - start) / 1000;
    return { ended: r.status === 0, said: `waiting for ${what}, for ${lasted(seconds)}`, waits: [{ name: what, what: `waiting for ${what}`, seconds }] };
  }, limit, say, line);
  say(`${what}: there, after ${lasted((Date.now() - start) / 1000)}.`);
}
