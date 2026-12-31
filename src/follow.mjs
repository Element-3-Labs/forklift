// `forklift follow`: how far what runs here is, again and again, until it ends. Agents start it beside a command, so that the
// person sees the lines. It never ends without a word: silence looks the same as a fault.
import { basename } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import { events, lasted } from "./events.mjs";
import { pace } from "./project.mjs";
import { drawn, running, showing } from "./progress.mjs";
import { aboutNow, SIGN } from "./say.mjs";

const FIRST = 15_000; // what a command does before its first task, such as asking the server, takes some seconds
const RECENT = 60_000;
/** The commands that are followed: what another one was refused for, such as `give`, says nothing about them. */
const LONG = ["check", "run", "land", "full", "release", "queue"];

/** What ended here last, since `since`: `{ at, refused, said }`, or nothing. */
export function lastEnded(p, since, now = Date.now()) {
  const here = (e) => p.here === p.root || (e.where ? e.where === basename(p.here) : e.branch === aboutNow());
  const refusal = (e) => e.kind === "trouble" && e.what === "refused" && LONG.includes(e.command);
  const e = events(p, since).findLast((e) => here(e) && (refusal(e) || ["task", "stopped"].includes(e.kind) || (e.kind === "land" && e.ok)));
  if (!e) return null;
  const how = refusal(e) ? "was refused" : e.kind === "stopped" ? "was stopped" : e.ok ? (e.kind === "land" ? "merged" : "passed") : "failed";
  const why = refusal(e) ? `: ${e.text.split("\n")[0]}` : "";
  return { at: e.at, refused: refusal(e), said: `${e.command ?? e.name ?? e.kind} ${how} ${lasted((now - e.at) / 1000)} ago${why}` };
}

/** Follows what runs here until it ends. `first`: how long it waits for something to run, in ms. */
export async function follow(p, { first = FIRST, say = (text) => process.stdout.write(`${text}\n`) } = {}) {
  const start = Date.now();
  const here = () => running(p).filter((r) => p.here === p.root || r.from === p.here || r.at === p.here);
  // What was started just before may not say so yet, unless it was refused meanwhile.
  while (here().length === 0) {
    const last = lastEnded(p, start - RECENT);
    const over = Date.now() - start >= first;
    if (over || (last?.refused && last.at >= start))
      return say(`${SIGN} Nothing runs here${over ? `, after waiting ${lasted(first / 1000)} for it` : ""}. ${last ? `Last: ${last.said}` : "If a command was just started, look at what it said."}`);
    await sleep(Math.min(250, first));
  }
  showing(p);
  const every = pace(p.settings).line;
  const seen = new Map();
  // As it is: the person sees these lines themselves. The branch only when there are several.
  const several = (now) => new Set([...seen.values(), ...now].map((r) => r.branch)).size > 1;
  const tell = (lines) => lines.length > 0 && say(lines.join("\n"));
  for (let at = 0; ; await sleep(500)) {
    const now = here();
    const ended = [...seen].filter(([id]) => !now.some((r) => r.id === id));
    tell(ended.map(([, r]) => `${SIGN} ${r.name}${several(now) && r.branch ? ` (${r.branch})` : ""}: ended`));
    for (const [id] of ended) seen.delete(id);
    for (const r of now) seen.set(r.id, { name: r.name, branch: r.branch });
    if (now.length === 0) {
      // The next task of the same command starts at once.
      await sleep(1500);
      if (here().length === 0) return;
      continue;
    }
    if (Date.now() - at < every) continue;
    at = Date.now();
    tell(now.map((r) => drawn(r, { branch: several(now) ? r.branch : null, below: "\n" })));
  }
}
