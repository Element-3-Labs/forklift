#!/usr/bin/env node
import { statfsSync } from "node:fs";
import { constants, setPriority } from "node:os";
import { basename, join } from "node:path";
import { full, fullLog, land } from "../src/land.mjs";
import { describe, empty, FULL, give, laneAt, laneState, removeAll, take, unfinished } from "../src/lanes.mjs";
import { doctor } from "../src/doctor.mjs";
import { guide } from "../src/guide.mjs";
import { init } from "../src/init.mjs";
import { project, Refused } from "../src/project.mjs";
import { line, overallLine, place, running, setSteps, step, stepsIn } from "../src/progress.mjs";
import { busy } from "../src/queue.mjs";
import { queued, runTasks } from "../src/results.mjs";

const HELP = `forklift: permanent worktrees, one build queue, merges in turn.

  init               sets this project up: forklift.json, .gitignore, rules for the agents
  doctor             compares this project with the guidelines, and says what to do
  guide [topic]      the guidelines (forklift guide: the list)

  take <branch>      a free worktree, on a new branch from main; prints its folder
  give [--keep]      gives this worktree back (--keep: with its branch not merged)
  check              the project's checks, here; what passed on the same code isn't run again
  run <task>...      these tasks of forklift.json, here
  land [--fix]       waits its turn, puts this branch on top of main, checks it, then moves main
  full [--due]       every check on main, after everyone else's work (--due: unless it passed today;
                     --force: also what ran on the same commit)
  queue -- <command> runs a command when there is a place for heavy work
                     (--name=x, --expected=seconds, --last: after everyone else)

  steps <step>...    the steps of the task in this worktree
  step [n%]          the next step, or how far this one is; prints the line to show
  progress [--all]   how far what runs here is (--all: in every worktree)
  done               whether the task can end: nothing uncommitted, not merged, running or not given back

  status             who has which worktree, the queue, the last full run, the disk
  clean [--now]      empties the builds of free worktrees when the disk is short (--now: in any case;
                     --all: removes every worktree that nobody uses)`;

const [command, ...rest] = process.argv.slice(2);
const has = (flag) => rest.includes(flag);
const known = { give: ["--keep"], land: ["--fix"], full: ["--force", "--due"], clean: ["--now", "--all"], progress: ["--all"] };

async function main() {
  if (command === "queue") {
    const cut = rest.indexOf("--");
    const words = cut < 0 ? [] : rest.slice(cut + 1);
    const flags = cut < 0 ? rest : rest.slice(0, cut);
    const value = (f) => flags.find((a) => a.startsWith(`--${f}=`))?.slice(f.length + 3);
    const odd = flags.find((a) => !/^--(name=.+|expected=\d+(\.\d+)?|last)$/.test(a));
    if (odd || words.length === 0) throw new Refused("forklift queue [--name=x] [--expected=seconds] [--last] -- <command>");
    process.exitCode = await queued(project(), words, { name: value("name"), expected: value("expected") && Number(value("expected")), last: flags.includes("--last") });
    return;
  }
  if (!command || ["help", "--help", "-h"].includes(command)) return console.log(HELP);
  const odd = rest.find((a) => a.startsWith("-") && !known[command]?.includes(a));
  if (odd) throw new Refused(`"${odd}" is not an option of ${command}.`);
  const words = rest.filter((a) => !a.startsWith("-"));
  if (command === "guide") return console.log(guide(words[0]));
  if (command === "init") return console.log(init(process.cwd()));
  if (command === "doctor") {
    const found = doctor(project());
    for (const f of found) console.log(`${f.ok ? "✓" : "✗"} ${f.what}${f.ok ? "" : `\n    ${f.todo}\n    forklift guide ${f.guide}`}`);
    if (found.some((f) => !f.ok)) process.exitCode = 1;
    return;
  }
  const p = project();
  const { main: branch } = p.settings;
  const freeGb = () => {
    const s = statfsSync(p.root);
    return (s.bavail * s.bsize) / 1024 ** 3;
  };
  const tidy = (enough) => {
    const removed = empty(p, enough);
    if (removed.length > 0) console.error(`Disk short: emptied ${removed.join(", ")}. ${Math.round(freeGb())} GB free.`);
    return removed;
  };
  const roomy = () => freeGb() >= p.settings.keepFree;
  switch (command) {
    case "take": {
      if (words.length !== 1) throw new Refused("Name the branch: forklift take <branch>");
      const dir = await take(p, words[0]);
      tidy(roomy);
      return console.log(dir);
    }
    case "give": {
      const name = words[0] ?? laneAt(p, p.here);
      const r = await give(p, name, { keep: has("--keep") });
      return console.log(`${name} is free.${r.kept ? ` The branch ${r.branch} keeps its commits.` : ""}`);
    }
    case "check":
    case "run": {
      const names = command === "check" ? p.settings.check : words;
      const wrong = names.find((n) => !p.settings.tasks[n]);
      if (wrong || names.length === 0)
        throw new Refused(`${wrong ? `No task "${wrong}"` : "Nothing to run"}: there are ${Object.keys(p.settings.tasks).join(", ")}.`);
      if (await runTasks(p, names, p.here)) process.exitCode = 1;
      return;
    }
    case "land": {
      const r = await land(p, p.here, { fix: has("--fix"), wait: () => console.log("Another branch is landing: waiting for the turn.") });
      console.log(`Landed ${r.commits} commits: ${branch} is at ${r.commit.slice(0, 8)}.`);
      if (!r.same) console.log("Work went on in this worktree meanwhile: rebase it on main before going on.");
      return;
    }
    case "full": {
      setPriority(constants.priority.PRIORITY_LOW);
      const r = await full(p, { force: has("--force"), due: has("--due") });
      console.log(`Full checks of ${r.commit.slice(0, 8)}: ${r.ok ? "passed" : `FAILED (${r.failed}), see ${fullLog(p)}`}${r.reused ? " (nothing to run again)" : ""}`);
      process.exitCode = r.ok ? 0 : 1;
      return;
    }
    case "status": {
      const q = busy(join(p.state, "queue"));
      const l = busy(join(p.state, "landing"));
      const f = laneState(p, FULL).result;
      const under = busy(join(p.state, "full")).working.length > 0 ? "under way; before: " : "";
      console.log(describe(p).join("\n"));
      console.log(`queue    ${q.working.length} of ${p.settings.places} places taken, ${q.waiting.length} waiting`);
      for (const r of running(p)) console.log(`         ${place(r)}: ${line(r).replaceAll("*", "").replaceAll("__", "")}`);
      console.log(`landing  ${l.working.length > 0 ? "under way" : "free"}, ${l.waiting.length} waiting`);
      console.log(`full     ${under}${f ? `${f.ok ? "passed" : `FAILED (${f.failed})`} on ${f.commit.slice(0, 8)}, ${new Date(f.at).toLocaleString()}` : "never run"}`);
      if (f && !f.ok) console.log(`         log: ${fullLog(p)}`);
      return console.log(`disk     ${Math.round(freeGb())} GB free (builds are emptied below ${p.settings.keepFree})`);
    }
    case "steps":
      return console.log(overallLine(setSteps(p, laneAt(p, p.here), words)));
    case "step":
      return console.log(overallLine(step(p, laneAt(p, p.here), words[0])));
    case "progress": {
      const all = running(p);
      const mine = has("--all") || p.here === p.root ? all : all.filter((r) => r.from === p.here || r.at === p.here);
      const steps = stepsIn(p, basename(p.here));
      for (const r of mine) console.log(`${line(r)}${mine.some((o) => o.at !== r.at) ? ` [${place(r)}]` : ""}`);
      if (mine.length === 0) console.log("Nothing runs here.");
      if (steps && p.here !== p.root) console.log(overallLine(steps));
      return;
    }
    case "done": {
      const active = running(p).filter((r) => r.from === p.here || r.at === p.here).map((r) => r.name);
      const u = unfinished(p, p.here, p.here === p.root ? [] : active);
      for (const n of u.notes) console.log(`${n}\n`);
      if (u.left.length > 0) {
        console.log(`Not finished:\n${u.left.map((l) => `- ${l}`).join("\n")}`);
        if (u.waiting) console.log("\nIf something blocks the merge, say what, and end with:\n**WAITING FOR MERGE**");
        process.exitCode = 1;
        return;
      }
      if (u.merged) console.log("**MERGED SUCCESSFULLY**");
      console.log("**TASK COMPLETED**");
      return console.error("\nOnly if everything asked for is done and no question to the user is open. Otherwise say what is left.");
    }
    case "clean": {
      if (has("--all")) {
        const { removed, kept } = await removeAll(p);
        console.log(`Removed: ${removed.join(", ") || "nothing"}. ${Math.round(freeGb())} GB free.`);
        for (const k of kept) console.log(`Kept ${k}.`);
        return;
      }
      if (tidy(has("--now") ? () => false : roomy).length === 0) console.log(`Nothing to empty: ${Math.round(freeGb())} GB free.`);
      return;
    }
    default:
      throw new Refused(`No command "${command}".\n\n${HELP}`);
  }
}

try {
  await main();
} catch (e) {
  console.error(e instanceof Refused ? e.message : e);
  process.exitCode = 1;
}
