// Forklift learns from what goes wrong. What is refused, crashes or gets in an agent's way is noted, always and only
// on this computer. Where forklift itself is developed (`forklift dev on`), the agent is asked at the end of its task
// what forklift could do better, and the person decides.
import { homedir } from "node:os";
import { basename, dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { events, note, unstable } from "./events.mjs";
import { laneState } from "./lanes.mjs";
import { project, readJson, Refused, writeJson } from "./project.mjs";
import { turn } from "./queue.mjs";

// Not with what can be deleted at any time, nor in forklift's repository: ideas name the projects they come from.
const home = () => process.env.FORKLIFT_CONFIG ?? join(homedir(), ".config", "forklift");
const devFile = () => join(home(), "dev.json");
const ideasFile = () => join(home(), "ideas.json");

export const developing = () => readJson(devFile())?.on === true;
export const setDeveloping = (on) => writeJson(devFile(), { on });

/** Notes what went wrong at `cwd`. `what`: refused, crash, denied or noted. Never in the way of anything. */
export function trouble(cwd, what, text, command) {
  try {
    const p = project(cwd);
    note(p, { kind: "trouble", what, text: String(text).trim().slice(0, 1500), command, where: basename(p.here) });
    return true;
  } catch {
    return false; // not in a project that uses forklift
  }
}

const LONG = 600;
const minutes = (s) => `${Math.round(s / 60)} min`;
const firstLine = (text) => text.split("\n")[0];

/** What went wrong in the task of the worktree at `p.here`, a line for each kind of thing. An ordinary failed test is the project's work. */
export function troubles(p) {
  const here = basename(p.here);
  const main = basename(p.root);
  // Without a worktree there is no beginning: the last hours.
  const since = (p.here !== p.root && laneState(p, here).takenAt) || Date.now() - 12 * 3600_000;
  const all = events(p, since);
  const mine = all.filter((e) => e.where === here);
  const tasks = mine.filter((e) => e.kind === "task");
  const passed = (name) => tasks.some((e) => e.name === name && e.ok);
  const found = new Map();
  const add = (text) => found.set(text, (found.get(text) ?? 0) + 1);
  for (const e of all.filter((e) => e.kind === "trouble" && [here, main].includes(e.where))) {
    // A test that fails when landing says something only when it had passed before.
    const failing = /was not landed: "(.+?)" fails/.exec(e.text)?.[1];
    if (failing && !passed(failing)) continue;
    const place = e.where !== here ? " (in the main checkout, maybe by another agent)" : "";
    const said = e.what === "crash" ? e.text.split("\n").slice(0, 4).join("\n    ") : firstLine(e.text);
    add({ refused: `refused, ${e.command}: ${said}`, crash: `CRASH of forklift ${e.command}: ${said}`, denied: `denied by the hook: ${said}`, noted: `noted by the agent: ${e.text}` }[e.what] + place);
  }
  for (const [name] of unstable(mine)) add(`unstable test, failed and passed on the same code: ${name}`);
  for (const name of new Set(tasks.map((e) => e.name))) {
    const failed = tasks.filter((e) => e.name === name && !e.ok).length;
    if (failed >= 3) add(`"${name}" failed ${failed} times`);
  }
  const waited = Math.max(0, ...mine.map((e) => e.waited ?? 0));
  if (waited > LONG) add(`waited ${minutes(waited)} for a turn`);
  return [...found].map(([text, n]) => (n > 1 ? `${text} (${n} times)` : text));
}

const OPEN = ["proposed", "kept"];
export const ideas = () => readJson(ideasFile())?.list ?? [];
const row = (i) => `${String(i.id).padStart(3)}  ${i.state.padEnd(8)} seen ${i.seen.length} times  ${i.title}`;

/** The list: what waits for a decision or for being built first, the most frequent in front. */
export function listIdeas() {
  const rank = (i) => (OPEN.includes(i.state) ? 0 : 1);
  const all = ideas().sort((a, b) => rank(a) - rank(b) || b.seen.length - a.seen.length || a.id - b.id);
  return all.map((i) => `${row(i)}${OPEN.includes(i.state) ? i.seen.slice(-3).map((s) => `\n       ${s.project}, ${new Date(s.at).toISOString().slice(0, 10)}: ${s.text}`).join("") : ""}`).join("\n") || "No idea yet.";
}

export const waitingIdeas = () => {
  const count = (state) => ideas().filter((i) => i.state === state).length;
  return { proposed: count("proposed"), kept: count("kept") };
};

/** Changes the list, one process at a time. */
async function change(edit) {
  const free = await turn(join(home(), "lock"), { expected: 1, every: 50 });
  try {
    const now = readJson(ideasFile()) ?? { next: 1, list: [] };
    const idea = edit(now);
    writeJson(ideasFile(), now);
    return idea;
  } finally {
    free();
  }
}

const STATES = { keep: "kept", drop: "dropped", built: "built" };
const USAGE = 'forklift ideas, ideas add "<change>" --seen="<what happened>", ideas again <n> --seen="...", ideas keep|drop|built <n>';

export async function changeIdeas([action, about, ...more], seen, cwd) {
  if (!about || more.length > 0 || !["add", "again", ...Object.keys(STATES)].includes(action)) throw new Refused(USAGE);
  if (["add", "again"].includes(action) && !seen) throw new Refused(`Say what happened: --seen="..."\n${USAGE}`);
  let from = basename(cwd);
  try {
    from = basename(project(cwd).root);
  } catch {}
  const sight = { at: Date.now(), project: from, text: seen };
  const idea = await change((all) => {
    if (action === "add") {
      const known = all.list.find((i) => i.title.toLowerCase() === about.toLowerCase());
      if (known) throw new Refused(`That is idea ${known.id} already (${known.state}): forklift ideas again ${known.id} --seen="..."`);
      const made = { id: all.next++, title: about, state: "proposed", seen: [sight] };
      all.list.push(made);
      return made;
    }
    const i = all.list.find((x) => String(x.id) === about);
    if (!i) throw new Refused(`There is no idea ${about}: see forklift ideas.`);
    if (action === "again") {
      i.seen.push(sight);
      // What was built didn't help enough. What was dropped stays so: that was decided.
      if (i.state === "built") i.state = "proposed";
    } else i.state = STATES[action];
    return i;
  });
  return row(idea);
}

/** Forklift's own repository, also when it runs from one of its worktrees. */
export function ownRoot() {
  const dir = join(dirname(fileURLToPath(import.meta.url)), "..");
  try {
    return project(dir).root;
  } catch {
    return dir;
  }
}

/** What to ask the agent at the end of a task, or null: only here, and only when something went wrong. */
export function lesson(p) {
  if (!developing()) return null;
  const list = troubles(p);
  if (list.length === 0) return null;
  const known = ideas().map(row).join("\n");
  return `Forklift is developed on this computer. In this task:
${list.slice(0, 12).map((t) => `  - ${t}`).join("\n")}${list.length > 12 ? `\n  and ${list.length - 12} more` : ""}
${known ? `\nIdeas that are known:\n${known}\n` : ""}
Look for the cause of each. Would a change in forklift prevent it, shorten it or explain it better, in any project? If not, say nothing.
If so, at most 3, before the lines that end your message:
  - known already: forklift ideas again <n> --seen="<what happened>", and don't propose it again if it was dropped
  - new: forklift ideas add "<the change>" --seen="<what happened>"
Then show them to the person under "Ideas for forklift", each with what happened, and let them answer: keep, build or drop <n>.
They are saved, so this is not an open question: the task can be completed.
  - keep or drop: forklift ideas keep|drop <n>
  - build: in ${ownRoot()}, not in this project: forklift take <branch>, follow its AGENTS.md, a test first, check, land, give,
    then forklift ideas built <n>. Name no project there. If you can't write there, keep the idea and say so.`;
}
