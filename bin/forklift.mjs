#!/usr/bin/env node
import { constants, setPriority } from "node:os";
import { basename, join } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import { failedBefore, failing, fullLine } from "../src/full.mjs";
import { full, fullLog, land } from "../src/land.mjs";
import { look } from "../src/look.mjs";
import { heard, merging, whoMerges } from "../src/news.mjs";
import { describe, empty, FULL, give, isSmall, laneAt, laneState, remove, removeAll, save, startWarming, take, unfinished, warm } from "../src/lanes.mjs";
import { comparedWith, contains, dropBranches, keepClean, list, releases, working } from "../src/branches.mjs";
import { demoName, demoOf, endDemo, NONE, startDemo, stopDemo } from "../src/demo.mjs";
import { doctor, fails } from "../src/doctor.mjs";
import { lasted, note, stats, taskTimes } from "../src/events.mjs";
import { follow } from "../src/follow.mjs";
import { guide, rules } from "../src/guide.mjs";
import { hook } from "../src/hook.mjs";
import { copies, init } from "../src/init.mjs";
import { pathLine } from "../src/path.mjs";
import { asHere, pace, placeOf, project, Refused, settings, Stopped, tryGit } from "../src/project.mjs";
import { changeIdeas, developing, lesson, listIdeas, ownRoot, setDeveloping, trouble, waitingIdeas } from "../src/learn.mjs";
import { exportTo, importFrom } from "../src/move.mjs";
import { notify } from "../src/notify.mjs";
import { leftovers } from "../src/programs.mjs";
import { asked, gather } from "../src/transfer.mjs";
import { drawn, listed, overallLine, place, running, setSteps, showing, step, stepsIn } from "../src/progress.mjs";
import { testsOf, waiting } from "../src/report.mjs";
import { create, deploy, open, publish, update as syncRelease } from "../src/release.mjs";
import { register, update } from "../src/update.mjs";
import { busy } from "../src/queue.mjs";
import { SIGN, sign, signConsole } from "../src/say.mjs";
import { drop, rescued, restore } from "../src/rescue.mjs";
import { askForSpace, cleanItems, freeGb as freeOn, later, space } from "../src/space.mjs";
import { waitFor, waitForProgram, waitForRun } from "../src/wait.mjs";
import { notInLane, queued, runTasks } from "../src/results.mjs";

const HELP = `forklift: permanent worktrees, one build queue, merges in turn.

  init               sets this project up: forklift.json, .gitignore, rules for the agents, reminders for
                     Claude Code (--no-hooks: without those). The first time it also removes the old
                     worktrees, after saving their work, and the builds (--clean: again; --keep: never)
  update [folder]... refreshes what is copied into every project (where the rules are, the hooks) that uses forklift here, or into
                     these, also the projects inside a folder (--commit: and commits them)
  doctor             compares this project with the guidelines, and says what to do
  rules              the rules for agents in this project, always those of this version; when the shell doesn't find a program
                     of the project that is in a usual folder, also the line that adds it to the PATH. In the worktree of a
                     minor change (take --small): the short ones (--all: all of them)
  guide [topic]      the guidelines (forklift guide: the list)
  help [command]     this list, or its part about one command; <command> --help says the same, and runs nothing

  take <branch>      a free worktree for feature/<name>, from the open release, or fix/<name>, from main
                     (--from=<branch>: from that one); prints its folder. --small: the person called it minor or quick, so the
                     rules and hooks ask for less there (also for a branch that is open already); land checks the same
  give [--keep]      gives this worktree back, and removes its merged branch, also on the server
                     (--keep: with its branch not merged)
  check              the project's checks, here; what passed on the same code isn't run again
  run <task>...      these tasks of forklift.json, here; in a task's worktree, not those that only "full" names
  demo [--restart]   starts the program that shows the result to the person ("demo" in forklift.json), and prints its
                     address; it runs until the task is merged (--restart: on the same data, when it doesn't follow
                     your changes by itself; --pause: stops it and keeps its data, for what can't run beside it;
                     --stop: stops it and removes what it made)
  look               pictures of the demo that runs here, one for each size, and the controls that overlap or leave the screen
                     (--sizes=desktop,phone,small-phone,phone-landscape or <width>x<height>, --path=/x); the project's
                     script does the browser's part ("look" of "demo" in forklift.json)
  land --to=<branch> once the person agreed: waits its turn, puts this branch on top of that release or main,
                     runs the checks, then moves that one. With "landLimit" in forklift.json, a merge into a release leaves the
                     tests that don't fit for the next full run, and names them (--fix: the repair of a full run that failed)
  full [--force]     every check on the open release or main, after everyone else's work: only when the person asks, since
                     release publish does it (--force: also what ran on the same commit)
  queue -- <command> runs a command when there is a place for heavy work
                     (--name=x, --expected=seconds, --last: after everyone else)

  release            the releases and branches; release new <version>, release open (in the main
                     checkout), release sync (brings main in), release publish (every check, then main moves to it, with a tag,
                     and its branch is removed, also on the server; --push: main and the tag go to the server too;
                     --deploy=<name>: and main is deployed there, all at once)
  deploy <name>      puts main on env/<name> on the server, by force (--force: also over commits not in main)
  branches           the same list; branches drop <name>... removes some, after saving their commits

  steps <step>...    the steps of the task in this worktree
  step [n%]          the next step, or how far this one is; prints the line to show
  progress [--all]   how far what runs here is (--all: in every worktree)
  follow             a progress line again and again ("progress" in forklift.json) until what runs here ends, which the person sees;
                     it waits 15 seconds for something to run, then says that nothing does, and what ended last
  wait <run>         follows a run on GitHub, by its number, and says WAITING TOO LONG when a job gets no machine: look for
                     another way then (--limit=minutes, 5 unless said)
                     wait "<what>" --pid=<pid>, --log=<file it writes to>, or both: a program of this computer, until it ends; it
                     says whether it passed, with the last lines when it didn't (code 1: failed, 2: not known)
                     wait "<what>" -- <command>: anything else, until that command succeeds
                     without news it speaks at the start, after a minute, then each time the wait has doubled
  watch              the state of every worktree, live, in a terminal
  done               whether the task can end: nothing uncommitted, not merged, running or not given back
                     (--no-demo="<why>": when the demo would show nothing of the change)

  remove <worktree>  removes any worktree, after saving what isn't committed (--ignored: also files git ignores)
  rescue             what was saved so; rescue <id> <branch> puts it on a branch, rescue <id> --drop forgets it
  env                ports and a database name for this worktree: eval "$(forklift env)"
  stats [--days=n]   where the time went, what was saved, the slowest and the unstable tests, the changed files that cost the most test time

  export [file]      what the project needs and git doesn't hold (ignored files, keys, work on no server), in one encrypted
                     file for another computer; refuses until it is decided about each (--look: only says what would go;
                     --password-file=<file>)
  import <file>      puts it back, in a clone on the other computer (--password-file=<file>; --replace: also over files
                     that differ, after saving them)

  dev [on|off]       development mode, where forklift itself is developed: at the end of a task that met trouble,
                     the agent proposes what forklift could do better
  trouble <what>     notes what got in the agent's way and that forklift can't see
  ideas              the proposals; ideas add <change> --seen=<what happened>, ideas again <n> --seen=...,
                     ideas keep|drop|built <n>

  status             who has which worktree, the queue, the last full run, the tests that merges left for it, the disk
  space [--later]    what can be removed safely when the disk runs low, to ask the person: first in this project,
                     then on the whole disk (--later: they would rather not, today)
  clean <name>...    removes what they chose from that list
  clean [--now]      empties the builds of free worktrees when the disk is short (--now: in any case;
                     --all: removes every worktree that nobody uses;
                     --programs: stops what still runs from removed worktrees and stopped commands)`;

/** The part of the help about one command, or nothing. */
const helpOf = (command) => HELP.split(/\n(?= {2}\S)/).slice(1).map((l) => l.trimEnd()).filter((l) => l.trim().split(" ")[0] === command).join("\n");

const [command, ...rest] = process.argv.slice(2);
const has = (flag) => rest.includes(flag);
const known = { take: ["--small"], rules: ["--all"], give: ["--keep"], land: ["--fix"], demo: ["--stop", "--restart", "--pause"], deploy: ["--force"], full: ["--force"], clean: ["--now", "--all", "--programs"], init: ["--hooks", "--no-hooks", "--clean", "--keep"], remove: ["--ignored"], rescue: ["--drop"], progress: ["--all"], space: ["--later"], update: ["--commit"], export: ["--look"], import: ["--replace"], release: ["--push"] };
// Options with a value.
const VALUES = { look: ["--sizes=", "--path="], take: "--from=", land: "--to=", stats: "--days=", ideas: "--seen=", done: "--no-demo=", export: "--password-file=", import: "--password-file=", release: "--deploy=" };
// After these, whoever ran them hears that the disk runs low.
const ASKING = ["take", "give", "check", "run", "land"];

/** The branch that this command is about: the one to take, or the one of the folder. */
function branchHere(cwd = process.cwd()) {
  if (command === "take" && rest[0] && !rest[0].startsWith("-")) return rest[0];
  try {
    const p = project(cwd);
    const { branch, last } = p.here === p.root ? {} : laneState(p, basename(p.here));
    return tryGit(p.here, "branch", "--show-current") || branch || last?.branch || basename(p.here);
  } catch {
    return tryGit(cwd, "branch", "--show-current") || "forklift";
  }
}

/** What the hook answers, signed like the rest: the person reads it too. */
const signed = (value, cwd, key = "") =>
  typeof value === "string" ? (/^(reason|systemMessage|permissionDecisionReason|additionalContext)$/.test(key) ? sign(value, branchHere(cwd)) : value) : Object.fromEntries(Object.entries(value).map(([k, v]) => [k, signed(v, cwd, k)]));

async function main() {
  const mine = rest.includes("--") ? rest.slice(0, rest.indexOf("--")) : rest;
  const about = command === "help" && rest[0] && !rest[0].startsWith("-") ? rest[0] : command !== "help" && mine.some((a) => ["--help", "-h"].includes(a)) ? command : undefined;
  if (about && helpOf(about)) return console.log(helpOf(about));
  if (about) throw new Refused(`No help about "${about}": forklift help lists the commands.`);
  // Not the documents, nor what programs read.
  if (command && !["help", "--help", "-h", "guide", "rules", "hook", "env"].includes(command)) signConsole(branchHere(), { once: ["status", "doctor"].includes(command) });
  if (command === "queue") {
    const cut = rest.indexOf("--");
    const words = cut < 0 ? [] : rest.slice(cut + 1);
    const flags = cut < 0 ? rest : rest.slice(0, cut);
    const value = (f) => flags.find((a) => a.startsWith(`--${f}=`))?.slice(f.length + 3);
    const odd = flags.find((a) => !/^--(name=.+|expected=\d+(\.\d+)?|last)$/.test(a));
    if (odd || words.length === 0) throw new Refused("forklift queue [--name=x] [--expected=seconds] [--last] -- <command>");
    const p = project();
    notInLane(asHere(p), { command: words.join(" ") });
    process.exitCode = await queued(p, words, { name: value("name"), expected: value("expected") && Number(value("expected")), last: flags.includes("--last") });
    return;
  }
  if (command === "wait") {
    const cut = rest.indexOf("--");
    const words = cut < 0 ? [] : rest.slice(cut + 1);
    const option = /^--(limit=\d+(\.\d+)?|pid=[1-9]\d*|log=.+)$/;
    const value = (name) => mine.find((a) => option.test(a) && a.startsWith(`--${name}=`))?.slice(name.length + 3);
    const [limit, pid, log] = ["limit", "pid", "log"].map(value);
    const what = mine.filter((a) => !option.test(a));
    const program = pid !== undefined || log !== undefined;
    if (what.length !== 1 || what[0].startsWith("-") || Number(limit) === 0 || (program ? cut >= 0 : cut < 0 ? !/^\d+$/.test(what[0]) : words.length === 0))
      throw new Refused('forklift wait [--limit=minutes] <number of a run on GitHub (gh run list)>, or: forklift wait [--limit=minutes] "<what>" --pid=<pid> and/or --log=<file it writes to>, or: forklift wait [--limit=minutes] "<what>" -- <command that succeeds once it is there>');
    const p = project();
    const { here } = p;
    const how = { limit: limit && Number(limit), first: pace(p.settings).limit ?? undefined };
    showing(p, "wait");
    if (program) {
      // As the person wrote it: the file is named from the folder they are in.
      const passed = await waitForProgram(process.cwd(), what[0], { ...how, pid: pid && Number(pid), log });
      if (!passed) process.exitCode = passed === null ? 2 : 1;
      return;
    }
    if (cut >= 0) return waitFor(here, what[0], words, how);
    if (!(await waitForRun(here, what[0], how))) process.exitCode = 1;
    return;
  }
  if (command === "hook") {
    // Never in the way: what fails here is as if there were no hook.
    try {
      const parts = [];
      for await (const d of process.stdin) parts.push(d);
      const input = JSON.parse(Buffer.concat(parts).toString());
      const answer = hook(input);
      if (answer) console.log(JSON.stringify(signed(answer, input.cwd)));
    } catch (e) {
      // Not what isn't JSON, or a project without forklift.
      if (!(e instanceof SyntaxError || e instanceof Refused)) trouble(process.cwd(), "crash", e?.stack ?? e, command);
    }
    return;
  }
  if (!command || ["help", "--help", "-h"].includes(command)) return console.log(HELP);
  const odd = rest.find((a) => a.startsWith("-") && !known[command]?.includes(a) && !([VALUES[command] ?? []].flat().some((v) => a.startsWith(v)) && (command !== "stats" || /^--days=\d+$/.test(a))));
  if (command === "full" && odd === "--due") throw new Refused("There is no --due any more: everything runs when a release is published, or when the person asks (forklift full). A project that wants it at fixed times starts forklift full itself.");
  if (odd) throw new Refused(`"${odd}" is not an option of ${command}.`);
  const words = rest.filter((a) => !a.startsWith("-"));
  const valueOf = (flag) => rest.find((a) => a.startsWith(`${flag}=`))?.slice(flag.length + 1) || undefined;
  if (command === "guide") return console.log(guide(words[0]));
  if (command === "rules") {
    const p = project();
    return console.log([rules(p.settings, isSmall(p) && !has("--all")), pathLine(p.here, p.settings)].filter(Boolean).join("\n\n"));
  }
  if (command === "dev") {
    if (words.length > 1 || !["on", "off", undefined].includes(words[0])) throw new Refused("forklift dev [on|off]");
    if (words[0]) setDeveloping(words[0] === "on");
    return console.log(`Development mode is ${developing() ? "on: agents propose what forklift could do better (forklift ideas)" : "off"}.`);
  }
  if (command === "ideas") {
    if (words.length === 0) return console.log(listIdeas());
    return console.log(await changeIdeas(words, rest.find((a) => a.startsWith("--seen="))?.slice(7).trim(), process.cwd()));
  }
  if (command === "trouble") {
    if (words.length !== 1) throw new Refused('Say what went wrong: forklift trouble "<what>"');
    if (!trouble(process.cwd(), "noted", words[0])) throw new Refused("Not in a project that uses forklift.");
    return console.log("Noted.");
  }
  if (command === "init") return console.log(await init(process.cwd(), { hooks: has("--no-hooks") ? false : has("--hooks") || undefined, clean: has("--clean"), keep: has("--keep") }));
  if (command === "doctor") {
    const found = doctor(asHere(project()));
    for (const f of found) console.log(`${f.ok ? "✓" : f.advice ? "!" : "✗"} ${f.what}${f.ok ? "" : `\n    ${f.todo}\n    forklift guide ${f.guide}`}`);
    if (fails(found)) process.exitCode = 1;
    return;
  }
  if (command === "update") {
    const r = await update(words, { commit: has("--commit") });
    console.log(r.said.join("\n"));
    if (r.failed) process.exitCode = 1;
    return;
  }
  if (command === "import") {
    if (words.length !== 1) throw new Refused("Name the file: forklift import <file>");
    return console.log(await importFrom(process.cwd(), words[0], { passwordFile: valueOf("--password-file"), replace: has("--replace") }));
  }
  const p = project();
  register(p);
  const inTurn = () => console.log(whoMerges(p));
  const freeGb = () => freeOn(p);
  const tidy = (enough) => {
    const removed = empty(p, enough);
    if (removed.length > 0) console.error(`Disk short: emptied ${removed.join(", ")}. ${Math.round(freeGb())} GB free.`);
    return removed;
  };
  /** The next worktree is made ready each time that the branch tasks start from may have moved. */
  const refresh = () => {
    const said = startWarming(p);
    if (said) console.log(said);
  };
  const roomy = () => freeGb() >= p.settings.keepFree;
  switch (command) {
    case "take": {
      if (words.length !== 1) throw new Refused("Name the branch: forklift take <branch>");
      const start = Date.now();
      const dir = await take(p, words[0], { from: valueOf("--from"), small: has("--small") });
      note(p, { kind: "take", seconds: (Date.now() - start) / 1000 });
      if (developing()) console.error('Forklift is developed here: when something gets in your way that it could prevent, note it at once: forklift trouble "<what>"');
      if (has("--small")) console.error(`A minor change, so for this task these rules replace the others:\n\n${rules(p.settings, true)}\n`);
      return void process.stdout.write(`${dir}\n`); // as it is: cd "$(forklift take …)"
    }
    case "give": {
      const name = words[0] ?? laneAt(p, p.here);
      const r = await give(p, name, { keep: has("--keep") });
      console.log(`${name} is free.${r.kept ? ` The branch ${r.branch} keeps its commits.` : ""}${r.there && ` ${r.there}`}`);
      return refresh();
    }
    case "check":
    case "run": {
      const mine = asHere(p);
      const { tasks, check } = mine.settings;
      const names = command === "check" ? check : words;
      const wrong = names.find((n) => !tasks[n]);
      if (wrong || names.length === 0)
        throw new Refused(`${wrong ? `No task "${wrong}"` : "Nothing to run"}: there are ${Object.keys(tasks).join(", ")}.`);
      if (command === "run") notInLane(mine, { names });
      const news = heard(p);
      if (news) console.error(news);
      const began = Date.now();
      if (await runTasks(mine, names, p.here)) {
        process.exitCode = 1;
        const known = failedBefore(p, began);
        if (known) console.error(known);
      }
      return;
    }
    case "land": {
      const start = Date.now();
      const to = valueOf("--to") ?? p.settings.main;
      const name = tryGit(p.here, "branch", "--show-current") || basename(p.here);
      let r;
      try {
        r = await land(p, p.here, { to: valueOf("--to"), fix: has("--fix"), wait: inTurn });
      } catch (e) {
        if (e instanceof Stopped) note(p, { kind: "stopped", name: "land", seconds: (Date.now() - start) / 1000 });
        else note(p, { kind: "land", ok: false, seconds: (Date.now() - start) / 1000, why: e.message.split("\n")[0].slice(0, 200) });
        notify(p, "refused", `${name} was not merged: ${e.message.split("\n")[0].replace(`${name} was not landed: `, "")}`);
        throw e;
      }
      note(p, { kind: "land", ok: true, seconds: (Date.now() - start) / 1000 - (r.waited ?? 0), waited: r.waited, together: r.together });
      notify(p, "merged", `${name} is merged into ${to} (${r.commits} commits)`);
      console.log(`Landed ${r.commits} commits: ${to} is at ${r.commit.slice(0, 8)}.`);
      if (to === p.settings.main)
        for (const b of releases(p).filter((b) => !contains(p, b, to))) console.log(`${b} does not have it yet. A fix of ${to} goes there too: forklift release sync ${b.slice(8)}`);
      if (!r.same) console.log(`Work went on in this worktree meanwhile: rebase it on ${to} before going on.`);
      else {
        const demo = await endDemo(p, basename(p.here));
        if (demo) console.log(demo);
      }
      return refresh();
    }
    case "demo": {
      const at = demoName(p);
      if (has("--stop")) return console.log((await endDemo(p, at)) || "No demo runs here.");
      if (has("--pause")) return console.log((await stopDemo(p, at)) ? "The demo is paused, and its data stays: forklift demo starts it again." : "No demo runs here.");
      if (has("--restart")) await stopDemo(p, at);
      const d = await startDemo(p, p.here);
      console.log(`${d.again ? "Runs already" : "Ready"}: ${d.url}`);
      return console.error(`Its log: ${d.log}. Give the person this address yourself, with what to look at and how to sign in: never a command to type. It stays while they try and answer, and goes when the task is merged or given back. After changes that it doesn't show by itself: forklift demo --restart.`);
    }
    case "look": {
      if (words.length > 0) throw new Refused("forklift look [--sizes=desktop,phone,small-phone,phone-landscape] [--path=/x]");
      console.log((await look(p, { sizes: valueOf("--sizes"), path: valueOf("--path") })).said);
      return console.error("Look at each picture before you show the demo: only the places of controls were compared.");
    }
    case "release": {
      const [what, name] = words;
      if (!what) return console.log(list(p));
      if (!["new", "open", "sync", "publish"].includes(what) || words.length > 2) throw new Refused("forklift release [new <version> | open [version] | sync [version] | publish [version] [--push] [--deploy=<name>]]");
      const to = rest.find((a) => a.startsWith("--deploy="))?.slice(9);
      if (what !== "publish" && (has("--push") || to !== undefined)) throw new Refused("--push and --deploy belong to: forklift release publish");
      if (what === "new") return console.log(create(p, name)), refresh();
      if (what === "open") return console.log(open(p, name)), refresh();
      if (what === "sync") return console.log(await syncRelease(p, name, { wait: inTurn })), refresh();
      let r;
      try {
        r = await publish(p, name, { wait: inTurn, push: has("--push") || to !== undefined, to });
      } catch (e) {
        notify(p, "refused", e.message.split("\n")[0]);
        throw e;
      }
      notify(p, "merged", `${r.branch} is published into ${p.settings.main}`);
      console.log(r.said);
      if (r.failed) {
        notify(p, "needed", `${r.branch} is published, but ${r.failed.split("\n")[0].replace(/:$/, "")}`);
        process.exitCode = 1;
      }
      return refresh();
    }
    case "deploy":
      if (words.length > 1) throw new Refused("forklift deploy <name>");
      return console.log(deploy(p, words[0], { force: has("--force") }));
    case "branches":
      if (words.length === 0) return console.log(list(p));
      if (words[0] !== "drop" || words.length < 2) throw new Refused("forklift branches [drop <name>...]");
      return console.log(dropBranches(p, words.slice(1)));
    case "full": {
      setPriority(constants.priority.PRIORITY_LOW);
      const r = await full(p, { force: has("--force") });
      console.log(`Full checks of ${r.branch} at ${r.commit.slice(0, 8)}: ${r.ok ? "passed" : `FAILED (${r.failed}), see ${fullLog(p)}`}${r.reused ? " (nothing to run again)" : ""}`);
      if (!r.reused) notify(p, r.ok ? "passed" : "failed", r.ok ? `Every test passed on ${r.branch}` : `The full run failed on ${r.branch}: ${r.failed}`);
      process.exitCode = r.ok ? 0 : 1;
      return;
    }
    case "export": {
      if (words.length > 1) throw new Refused("forklift export [file]");
      if (!has("--look")) return console.log(await exportTo(asHere(p), words[0], { passwordFile: valueOf("--password-file") }));
      const g = gather(asHere(p));
      console.log([...g.files, ...g.home].map((f) => f.path).concat(g.memory.map((f) => `Claude Code's memory: ${f.path}`)).join("\n") || "No file.");
      if (g.asks.length === 0) return console.log("\nNothing is undecided.");
      console.log(`\nUndecided:\n${asked(g.asks)}`);
      process.exitCode = 1;
      return;
    }
    case "env":
      return console.log(Object.entries({ ...placeOf(p, p.here), FORKLIFT_BASE: comparedWith(p, p.here) }).map(([k, v]) => `export ${k}=${v}`).join("\n"));
    case "stats":
      return console.log(stats(p, Number(rest.find((a) => a.startsWith("--days="))?.slice(7) ?? 7)));
    case "warm":
      setPriority(constants.priority.PRIORITY_LOW);
      if (!(await warm(p, words[0]))) process.exitCode = 1;
      return;
    case "remove": {
      if (words.length !== 1) throw new Refused("Name the worktree: forklift remove <worktree>");
      const r = await remove(p, words[0], { ignored: has("--ignored") });
      console.log(`Removed ${r.name}.${r.branch ? ` The branch ${r.branch} stays.` : ""}`);
      if (r.id) console.log(`Its work that was not committed or on no branch is saved: forklift rescue ${r.id} <branch>`);
      return;
    }
    case "rescue": {
      if (words.length === 0) {
        const all = rescued(p);
        return console.log(all.map((r) => `${r.id}  ${r.when}, ${r.files} files`).join("\n") || "Nothing is saved.");
      }
      if (has("--drop")) {
        drop(p, words[0]);
        return console.log(`${words[0]} is forgotten.`);
      }
      if (words.length !== 2) throw new Refused("Name the branch to put it on: forklift rescue <id> <branch>");
      restore(p, words[0], words[1]);
      return console.log(`${words[1]} holds it: forklift take ${words[1]}`);
    }
    case "follow":
      return follow(p);
    case "watch": {
      if (!process.stdout.isTTY) throw new Refused("forklift watch needs a terminal: forklift status or forklift follow otherwise.");
      for (;;) {
        const lanes = describe(p).join("\n");
        const now = running(p).map((r) => listed(r, place(r)));
        process.stdout.write(`\x1b[H\x1b[2J${basename(p.root)}\n\n${lanes}\n\n${now.join("\n") || "Nothing runs."}\n\nCtrl-C to leave\n`);
        await sleep(2000);
      }
    }
    case "status": {
      const q = busy(join(p.state, "queue"));
      const l = busy(join(p.state, "landing"));
      const on = working(p);
      const under = busy(join(p.state, "full")).working.length > 0 ? "under way; before: " : "";
      console.log(`${basename(p.root)}\n${describe(p).join("\n")}`);
      console.log(`queue    ${q.working.length} of ${p.settings.places} places taken, ${q.waiting.length} waiting`);
      for (const r of running(p)) console.log(`         ${listed(r, place(r))}`);
      const m = merging(p);
      console.log(`landing  ${l.working.length > 0 ? `under way${m.now ? `: ${m.now}` : ""}` : "free"}, ${l.waiting.length} waiting${m.waiting.length > 0 ? `: ${m.waiting.join(", ")}` : ""}`);
      console.log(`full     ${under}${fullLine(p, on)}`);
      if (failing(p, on)) console.log(`         log: ${fullLog(p)}`);
      for (const b of [p.settings.main, ...releases(p)]) {
        const later = waiting(p, b).map((t) => t.test);
        if (later.length > 0) console.log(`later    ${testsOf(later.length)} of ${b} left by merges, to pass in the next full run: ${later.join(", ")}`);
      }
      for (const r of releases(p)) {
        const n = (range) => Number(tryGit(p.root, "rev-list", "--count", range));
        const behind = n(`${r}..${p.settings.main}`);
        console.log(`release  ${r}: ${n(`${p.settings.main}..${r}`)} commits more than ${p.settings.main}${behind > 0 ? `, ${behind} behind it: forklift release sync` : ""}`);
      }
      const stale = copies(p.root, p.settings).files.map((f) => f.file);
      if (stale.length > 0) console.log(`update   ${stale.join(", ")} not of this version of forklift: forklift update`);
      const kept = rescued(p).length;
      if (kept > 0) console.log(`saved    ${kept} pieces of work from removed worktrees: forklift rescue`);
      const ideas = waitingIdeas();
      if (developing() && p.root === ownRoot() && ideas.proposed + ideas.kept > 0) console.log(`ideas    ${ideas.proposed} to decide, ${ideas.kept} to build: forklift ideas`);
      const left = leftovers(p);
      for (const l of left) console.log(`left     ${l.command} (${l.pid}) for ${l.since}, from ${l.from}`);
      if (left.length > 0) console.log("         forklift clean --programs stops them");
      return console.log(`disk     ${Math.round(freeGb())} GB free${freeGb() < p.settings.keepFree ? `, under ${p.settings.keepFree}: forklift space shows what can be removed` : ""}`);
    }
    case "steps":
      return console.log(overallLine(setSteps(p, laneAt(p, p.here), words), branchHere()));
    case "step": {
      const lane = laneAt(p, p.here);
      const s = step(p, lane, words[0]);
      if (words.length === 0) notify(p, "step", `${laneState(p, lane).branch ?? lane}: step ${s.at} of ${s.steps.length} is done, ${s.steps[s.at - 1]}. Next: ${s.steps[s.at]}`);
      if (words.length === 0 && s.took != null) console.error(`"${s.steps[s.at - 1]}" took ${lasted(s.took)}.`);
      return console.log(overallLine(s, branchHere()));
    }
    case "progress": {
      const all = running(p);
      const mine = has("--all") || p.here === p.root ? all : all.filter((r) => r.from === p.here || r.at === p.here);
      const steps = stepsIn(p, basename(p.here));
      for (const r of mine) console.log(drawn(r, { branch: r.branch ?? place(r) }));
      if (mine.length === 0) console.log("Nothing runs here.");
      if (steps && p.here !== p.root) console.log(overallLine(steps, branchHere()));
      return;
    }
    case "done": {
      const active = running(p).filter((r) => r.from === p.here || r.at === p.here).map((r) => r.name);
      const u = unfinished(p, p.here, p.here === p.root ? [] : active);
      /** What the task took. After `give` its branch is only in what the worktree remembers. */
      const times = () => {
        const s = p.here === p.root ? {} : laneState(p, basename(p.here));
        const branch = s.branch ?? s.last?.branch;
        // Until it was given back: the time after that is nobody's. A minor change ends with one short message.
        if (!isSmall(p) && branch && s.takenAt) console.error(`Show the person, above the last lines:\n\n${taskTimes(p, branch, s.takenAt, s.branch ? Date.now() : s.givenAt)}\n`);
      };
      for (const n of u.notes) console.log(`${n}\n`);
      const why = valueOf("--no-demo");
      const noDemo = () => {
        console.log("Not finished:\n- the demo doesn't run: start it with forklift demo, and give the person its address");
        console.error('Only when it would show nothing of the change: forklift done --no-demo="<why>".');
        process.exitCode = 1;
      };
      if (p.here === p.root && p.settings.flow && p.settings.demo) {
        const demo = demoOf(p, "main");
        const changed = tryGit(p.root, "status", "--porcelain");
        // Whose edits these are, git can't tell: the agent does.
        if (changed && !why) {
          if (!demo) {
            noDemo();
            return console.error('When these files are not yours: forklift done --no-demo="not my files".');
          }
          save(p, "main", { asked: true });
          console.log("🙋 **WAITING FOR VALIDATION**");
          return console.error(`
Before that line: name the files that you changed, and say what changed and where to try it (${demo.url}, how to sign in, what to look at). Then ask whether to keep it.
If they want changes: make them, then show the same address again. Once they agreed: forklift demo --stop, then bring the change in through a task (forklift take, forklift land): nothing is committed here by hand.
When these files are not yours: forklift done --no-demo="not my files".`);
        }
        if (!changed && laneState(p, "main").asked) {
          // Nothing is left to try. A demo that was started for something else stays.
          save(p, "main", { asked: null });
          const said = await endDemo(p, "main");
          if (said) console.error(said);
        }
      }
      if (u.validate) {
        const lane = laneState(p, basename(p.here));
        const demo = demoOf(p, basename(p.here));
        // A task shown without its address is how the person ends up starting it themselves.
        if (settings(p.here).demo && !demo && !why) return noDemo();
        const head = tryGit(p.here, "rev-parse", "HEAD");
        const open = releases(p);
        const { main } = p.settings;
        const where = !lane.branch?.startsWith("fix/")
          ? open.join(" or ")
          : open.length === 0 ? main : `${main} and then ${open.join(", ")} when the fault is in ${main} too (land it into ${main}, then forklift release sync), or only ${open.join(" or ")} when it is only there. Propose the one that fits`;
        if (lane.branch) save(p, basename(p.here), { asked: head });
        times();
        console.log("🙋 **WAITING FOR VALIDATION**");
        return console.error(`
Before that line${isSmall(p) ? ", in one short message" : ""}: say what changed, ${demo ? `where to try it (${demo.url}, how to sign in, what to look at)` : "what you saw when you ran it"} and what ran with its result.${demo ? "" : why ? `\nSay also that no demo runs, and why: ${why}` : `\n${NONE}`}
Then ask where to merge it: ${where || "no release is open, so ask whether to create one"}.
Only once they agreed: forklift land --to=<branch>. Until then the worktree and the demo stay as they are. If they want changes: make them, then show the same address again.`);
      }
      if (u.left.length > 0) {
        console.log(`Not finished:\n${u.left.map((l) => `- ${l}`).join("\n")}`);
        if (u.waiting) console.log("\nIf something blocks the merge, say what, and end with:\n🙋 **WAITING FOR MERGE**");
        process.exitCode = 1;
        return;
      }
      const learned = lesson(p);
      if (learned) console.error(`${learned}\n`);
      times();
      if (u.merged) console.log("**MERGED SUCCESSFULLY**");
      console.log("**TASK COMPLETED**");
      return console.error("\nOnly if everything asked for is done and no question to the user is open. Otherwise say what is left.");
    }
    case "space":
      if (!has("--later")) return console.log(await space(p));
      later(p);
      return console.log("Not asked again for a day.");
    case "clean": {
      if (words.length > 0) return console.log(cleanItems(p, words));
      if (has("--programs")) {
        const left = leftovers(p);
        for (const l of left) {
          process.kill(l.pid, "SIGTERM");
          console.log(`Stopped ${l.what} (${l.pid}), from ${l.from}.`);
        }
        if (left.length === 0) console.log("No program is left from a removed worktree or a stopped command.");
        return;
      }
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
  if (!(e instanceof Stopped)) trouble(process.cwd(), e instanceof Refused ? "refused" : "crash", e instanceof Refused ? e.message : (e?.stack ?? e), command);
  process.exitCode = 1;
}
if (ASKING.includes(command) && !process.env.FORKLIFT_RUN)
  try {
    askForSpace(project());
    if (["take", "give", "land"].includes(command)) keepClean(project());
    // A key added today is known today: when the computer changes, nobody remembers.
    const p = asHere(project());
    if (["check", "land"].includes(command) && !process.env.CI && p.settings.transfer.set && !p.settings.transfer.own) {
      const { asks } = gather(p);
      if (asks.length > 0) console.error(`\nforklift export would refuse: it isn't decided what to do with these ("transfer" in forklift.json, forklift guide transfer).\n${asked(asks)}`);
    }
  } catch {} // said above already
