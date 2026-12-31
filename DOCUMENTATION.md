<h1 align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="assets/forklift-logo-dark.png">
    <img src="assets/forklift-logo.png" alt="Forklift" width="560">
  </picture>
</h1>

Several people or AI agents on one computer, in one repository, without waiting for each other's builds or breaking the main branch. It works with any technology, and knows nothing of any particular project: each describes itself in `forklift.json`.

- **Permanent worktrees.** Take one for a task, give it back after. Its builds stay ready.
- **Merges in turn.** The main branch only receives what was tested on top of it.
- **You decide.** Each task is shown to you before it is merged into a release, and each release before it becomes main.
- **One queue.** Heavy work takes turns, the shortest first, each with its share of the processors.
- **Results made once.** A build or a check that passed isn't run again on the same files, in any worktree.
- **Progress you can follow.** How far each agent is, live, with the time left, a word from it at least every minute (or as often as you choose), and a notification when
  something is merged, fails, is completed or needs you.
- **Nothing lost.** What isn't committed is saved before a worktree is removed, and can be brought back.
- **Numbers.** Where the time went, what was saved, which tests are slow or unstable.
- **Guidelines** for new and existing projects, that agents can read.

The command holds the whole documentation too: `forklift guide` lists its sections, and `forklift guide <topic>` prints one from any project.

## Contents

| For | Read |
| --- | --- |
| Starting | [Install](#install) · [Start](#start) · [Commands](#commands) |
| Setting up | [Starting a project](#starting-a-project) · [Bringing an existing project to these guidelines](#bringing-an-existing-project-to-these-guidelines) · [Settings](#the-settings-forkliftjson) · [Notes for each technology](#notes-for-each-technology) |
| The daily work | [Permanent worktrees](#permanent-worktrees) · [What to test, and when](#what-to-test-and-when) · [Writing tests that can run alone](#writing-tests-that-can-run-alone) · [Branches, releases and deploys](#branches-releases-and-deploys) · [Showing the result](#showing-the-result) · [Merging in turn](#merging-in-turn) · [Sharing the computer](#sharing-the-computer) · [When something makes you wait](#when-something-makes-you-wait) · [The disk: what to share, and what not](#the-disk-what-to-share-and-what-not) · [Moving to another computer](#moving-to-another-computer) |
| Working with agents | [Telling the person where the work is](#telling-the-person-where-the-work-is) (and [notifications](#notifications)) · [A project that agents work well in](#a-project-that-agents-work-well-in) · [The rules for agents](#the-rules-for-agents) |
| Improving a project | [Auditing a project](#auditing-a-project) · [Finding why a workflow is slow](#finding-why-a-workflow-is-slow) · [Code that several people can change at once](#code-that-several-people-can-change-at-once) · [Running only the tests that a change can break](#running-only-the-tests-that-a-change-can-break) |
| A clean project | [The principles](#the-principles) · [What must never happen](#what-must-never-happen) · [Dependencies](#dependencies) · [The checks on a server](#the-checks-on-a-server) |
| Forklift itself | [Learning from what goes wrong](#learning-from-what-goes-wrong) · [Where things are](#where-things-are) · [Working on forklift](#working-on-forklift) |

A **lane** is one of the permanent worktrees: `lane-1`, `lane-2`... The **main checkout** is the project's own folder.

## Install

```sh
curl -fsSL https://forklift.element3labs.com/install | sh
```

It needs Node 22 or later, git 2.39 or later and `lsof`, on macOS or Linux. No other dependency. Run it again to bring forklift up to date.

It puts a copy of this repository in `~/.local/share/forklift` (`FORKLIFT_HOME` moves it), and links to it: the command in `~/.local/bin`
(`FORKLIFT_BIN` moves it), and the skill in `~/.claude/skills` when Claude Code is used on the computer. It stops, and changes nothing, when
something else is there already. To remove forklift, delete these.

As a skill, Claude Code then has `/forklift setup`, `/forklift update`, `/forklift audit`, `/forklift speed`, `/forklift task`. The tool does what must be exact, such
as whose turn it is; the skill does what needs judgment.

### From your own copy

To work on forklift itself, or for another agent that supports skills, link your copy of this repository instead. Its folder is the skill's folder.

```sh
ln -s "$PWD/bin/forklift.mjs" ~/.local/bin/forklift
ln -s "$PWD" ~/.claude/skills/forklift
```

A change to that copy's main checkout is at once the version that every project on the computer uses.

## Start

Set a project up once, with `/forklift setup` in Claude Code, or by hand:

```sh
cd my-project
forklift init           # finds the technologies, writes forklift.json, the rules and hooks for agents
forklift doctor         # what to improve, and which guide says how
forklift check          # the project's checks must pass
```

**The first `init` also cleans.** It removes the project's old worktrees, after saving their work, and empties its builds. Stop the agents
and servers that use them first, or add `--keep`. See [a clean start](#a-clean-start). Read `forklift.json`, correct what was guessed, and commit
the new files: worktrees are made from what is committed.

Then, for each task, the agent (or you):

```sh
forklift release new 1.2.0            # once for each release
cd "$(forklift take feature/search)"
# work, run the tests of what you touch, commit
forklift demo                         # the person tries it, and says where to merge it
forklift land --to=release/1.2.0      # runs the checks, with the tests about the change
forklift give
```

And when the release is ready: `forklift release publish --deploy=production` runs every test, then puts it in main, on the server and online. See [branches](#branches-releases-and-deploys).

## Commands

**Set up and update**

| Command | What it does |
| --- | --- |
| `init` | Sets the project up: `forklift.json`, `.gitignore`, rules and hooks for agents. The first time, cleans what is left from before |
| `init --clean` | Cleans again, in a project that is set up already |
| `init --keep` | Sets up without cleaning |
| `init --no-hooks` | Sets up without the hooks for Claude Code |
| `update [folder]...` | Refreshes what is copied into every project (where the rules are, the hooks), or into these (`--commit`: and commits them) |
| `doctor` | Compares the project with the guidelines, and says what to do. `✗` is to be repaired; `!` is advice about speed, and doesn't make the command fail. In a worktree, the settings are those of its branch |
| `rules` | Prints the rules for agents in this project, always those of the installed version. When the shell lacks a program of the project that is in a usual folder: also the line that adds it. In the worktree of a [minor change](#a-minor-change): the short ones (`--all`: all of them) |
| `guide [topic]` | The list of guides, or one of them |

**A task**

| Command | What it does |
| --- | --- |
| `take <branch>` | Gives a free worktree, on that branch if it exists or on a new one: `feature/<name>` from the open release, `fix/<name>` from main (`--from=<branch>`: from that one); prints its folder, and names the other open tasks with what they change |
| `take <branch> --small` | The same for a change that the person called minor or quick, also for a branch that is open already: [less is asked there](#a-minor-change) |
| `check` | Runs the project's checks, with the tests about the change. `land` does it anyway. What passed on the same code isn't run again |
| `run <task>...` | Runs these tasks of `forklift.json`. In the worktree of a task, not those that only `full` names |
| `demo` | Starts the program that shows the result to the person, and prints its address. It runs until the task is merged (`--restart`: on the same data, `--pause`: stops it and keeps its data, `--stop`: stops it and removes what it made) |
| `land --to=<branch>` | Once the person agreed: waits its turn, puts the branch on top of that release or main, runs the checks, then moves that one (`--fix`: the repair of a full run that failed). With [`landLimit`](#a-time-limit-for-a-merge), names the tests that it left for the full run |
| `give` | Gives the worktree back, and removes its merged branch, also on the server (`--keep`: with its branch not merged) |
| `look` | Pictures of the demo that runs here, one for each size, and the controls that overlap or leave the screen (`--sizes=desktop,phone,small-phone,phone-landscape`, `--path=/x`; [pictures](#pictures-at-every-size)) |
| `done` | Says whether the task can end or waits for the person, and what is left (`--no-demo="<why>"`: when the demo would show nothing of the change) |

**Releases and branches**

| Command | What it does |
| --- | --- |
| `release` | The open releases, the branches of tasks, where main is deployed, and what the person should decide about |
| `release new <version>` | Creates `release/<version>` from main, and opens it in the main checkout |
| `release open [version]` | Opens a release in the main checkout, also one that is only on the server |
| `release sync [version]` | Brings main into the release, checked |
| `release publish [version]` | Brings main in, runs every check, moves main to the release, tags it, and removes its branch, also on the server. `--push`: main and the tag go to the server too. `--deploy=<name>`: main is then also deployed to `env/<name>` |
| `deploy <name>` | Puts main on `env/<name>` on the server, by force (`--force`: also over commits that main doesn't have) |
| `branches` | The same list as `release` |
| `branches drop <name>...` | Removes these branches, after saving their commits |

**Heavy work**

| Command | What it does |
| --- | --- |
| `full` | Runs every check on the open release, or on main when there is none, after everyone else's work. Only when the person asks: `release publish` does it |
| `full --force` | Also what ran on the same commit |
| `queue -- <command>` | Runs a command when there is a place (`--name=x`, `--expected=seconds`, `--last`: after everyone else) |

**Following**

| Command | What it does |
| --- | --- |
| `status` | Who has which worktree, the queue, the last full run, the tests that merges left for it, the disk, and what needs attention |
| `watch` | The state of every worktree, live, in a terminal |
| `progress` | How far what runs here is (`--all`: in every worktree) |
| `follow` | A progress line every 25 seconds ([or as you choose](#how-long-an-agent-may-be-silent)), which the person sees, until what runs here ends. When nothing runs for 15 seconds, it says so, and what ended last |
| `wait <run>` | Follows a run on GitHub, and says `WAITING TOO LONG` when a job gets no machine (`--limit=minutes`: 5 unless said). It fails when the run fails |
| `wait "<what>" --log=<file>` | Follows a program of this computer by the file it writes to, by its number (`--pid=<pid>`), or both, until it ends. Says whether it passed, and prints its last lines when it didn't. It ends with code 1 when it failed, 2 when nothing tells |
| `wait "<what>" -- <command>` | The same for anything else, until that command succeeds |
| `steps <step>...` | Names the steps of a task |
| `step [n%]` | Goes to the next step, or says how far this one is |
| `stats` | Where the time went, what was saved, the slowest and the unstable tests, and the changed files that [cost the most test time](#mappings-that-are-too-wide) (`--days=n`) |

**Cleaning and saved work**

| Command | What it does |
| --- | --- |
| `space` | What can be removed safely, in the project, then on the whole disk (`--later`: don't ask again for a day) |
| `clean <name>...` | Removes what was chosen from that list |
| `clean` | Empties the builds of free worktrees when the disk is short (`--now`: in any case) |
| `clean --all` | Removes every worktree that nobody uses |
| `clean --programs` | Stops what still runs from removed worktrees |
| `remove <worktree>` | Removes any worktree, after saving its work (`--ignored`: also with files that git ignores, which can't be saved) |
| `rescue` | Lists the saved work |
| `rescue <id> <branch>` | Puts it on a new branch (`rescue <id> --drop`: forgets it for good) |

**Another computer**

| Command | What it does |
| --- | --- |
| `export [file]` | Puts what the project needs and git doesn't hold in one encrypted file, by default in your home folder, reads it again and compares. Refuses until it is decided about each file (`--look`: only says what would go, `--password-file=<file>`) |
| `import <file>` | Puts it back, in a clone on the other computer: everything, or nothing (`--password-file=<file>`, `--replace`: also over files that differ, after saving them) |

**Learning from errors**

| Command | What it does |
| --- | --- |
| `dev [on\|off]` | Development mode, on a computer where forklift itself is developed |
| `trouble "<what>"` | Notes what got in the agent's way and that forklift can't see |
| `ideas` | The proposals: what waits for a decision or for being built first |
| `ideas add "<change>"` | Saves a proposal, with `--seen="<what happened>"` |
| `ideas again <n>` | The same thing happened again (`--seen="<what happened>"`) |
| `ideas keep <n>`, `drop`, `built` | What was decided, or that it is done |

**Other**

| Command | What it does |
| --- | --- |
| `env` | Ports, a database name and the branch to compare with, for this worktree: `eval "$(forklift env)"` |
| `help [command]` | The commands, in short, or one of them. `<command> --help` says the same, and runs nothing |

`hook` and `warm` are run by Claude Code and by forklift itself.

<!-- guide: principles -->
## The principles

The rules that any project can follow, whatever its technology, with or without `forklift`. The other sections explain how.

### Safe

1. **The main branch always works.** Nothing enters it without having been checked on top of its latest version. ([merging](#merging-in-turn))
2. **Work is never lost.** Nobody deletes or overwrites what they didn't make without looking, and asking. ([safety](#what-must-never-happen))
3. **What is tested is what was written.** No build folder shared between branches; each run has its own ports and data. ([caches](#the-disk-what-to-share-and-what-not))
4. **Everything runs before it is published**, on the exact version that goes out. Each change runs only the tests about it. A failure stops the release. ([tests](#what-to-test-and-when))
5. **A tool enforces what matters.** An instruction can be forgotten; a command that refuses can't.
6. **A person decides** what is merged, what leaves the computer, and what can't be undone. ([branches](#branches-releases-and-deploys))

### Fast

7. **Measure before changing.** Waiting, compiling and testing have different cures. ([speed](#finding-why-a-workflow-is-slow))
8. **Run what a change can break, once.** Remember what passed on the same files. ([choosing-tests](#running-only-the-tests-that-a-change-can-break))
9. **Keep builds where they are.** Reuse the folder, not a copy of it. ([worktrees](#permanent-worktrees))
10. **Limit what runs at once.** A full computer makes everyone slower. ([queue](#sharing-the-computer))
11. **Small, separate parts.** A change to one feature builds and tests that feature. ([structure](#code-that-several-people-can-change-at-once))

### Agentic

12. **One task, one agent, one branch, one folder.**
13. **One command for each thing**, the same for people, agents and servers, with clear errors that say what to do next.
14. **Written where agents read it**: short rules in `AGENTS.md` or `CLAUDE.md`, the reasons and details elsewhere. ([agents](#a-project-that-agents-work-well-in))
15. **Finished means checked and merged.** What is left, skipped or failing is said plainly.

### When two rules pull apart

Safe wins over fast. When a tool can't tell what a change affects, it runs more, not less. When an agent can't tell whether
something matters to someone, it asks.

<!-- guide: new-project -->
## Starting a project

Do this in order; the whole list takes an hour at the start and days later on.

1. **One command for each check**, whatever the technology: `lint`, `typecheck`, `test`. Each exits with an
   error when it fails, and changes nothing.
2. **One lock file**, in git, for each package manager. One version of the tools, written down
   (`packageManager`, `rust-toolchain.toml`, `.nvmrc`, `.python-version`).
3. **Folders by feature**, not by kind: `features/invoices/{page,api,test}` rather than all the pages together.
   Name tests after features. See [structure](#code-that-several-people-can-change-at-once).
4. **Settings from the environment**: ports, database, data folder. Then two copies can run side by side.
   Commit a `.env.example`, never the `.env`. See [safety](#what-must-never-happen).
5. **One test that goes through the application** as a user does, from the first feature.
6. `forklift init`, read `forklift.json`, commit, then `forklift doctor`.
7. **The same checks on a server** ([ci](#the-checks-on-a-server)), from a clean checkout.

Not needed yet: choosing tests ([choosing-tests](#running-only-the-tests-that-a-change-can-break)) before the suite takes several minutes, or splitting packages
before a build is slow.

<!-- guide: existing-project -->
## Bringing an existing project to these guidelines

Do it in this order. Each step is useful alone: stop when the next one brings nothing.

1. **Measure**: the whole test suite, the ten slowest tests, a build after a one-line change, a build in a new
   checkout. Note the load of the computer (`uptime`) and its swap at that moment.
2. **`forklift init`**, once nobody works in the old worktrees (`git worktree list`). It cleans: see [a clean start](#a-clean-start). Read what it
   found, correct the commands, commit. Then `forklift doctor`, until nothing is left to repair, and `forklift check`.
3. **Get the whole suite to pass** (`forklift full`). Everything else relies on it: a suite that always fails hides
   the new failures. Repair unstable tests, or delete those that test nothing.
4. **Work in lanes** ([worktrees](#permanent-worktrees)) and **merge in turn** ([merging](#merging-in-turn)).
5. **Let two copies run side by side**: ports, database and data folder from the environment.
6. **Share what is slow to make** ([caches](#the-disk-what-to-share-and-what-not)): set `inputs` and `outputs` on such tasks.
7. **Choose the tests** ([choosing-tests](#running-only-the-tests-that-a-change-can-break)), only if the suite takes more than a few minutes, and only once it passes.
8. **Split what everyone rebuilds** ([structure](#code-that-several-people-can-change-at-once)).
9. **Measure again** what you measured in 1. Undo what brought nothing.

One step for each merge. Tell the others when a step changes how they work.

### A clean start

The first `forklift init` removes what earlier ways of working left; `forklift init --clean` does it again later, and
`forklift init --keep` leaves everything.

| What | What happens to it |
| --- | --- |
| Worktrees, wherever they are and whoever made them | Removed. What isn't committed, or is on no branch, is saved: `forklift rescue` |
| Their branches | Removed when all their commits are in the main branch or a release. The others stay |
| Builds in the main checkout: `warm` and `outputs` | Emptied, when git ignores them. Installed packages stay |
| Results that forklift kept for this project | Emptied |

It keeps a worktree, and says why, when a program runs there, a task of forklift is in progress, it is locked, or it
holds ignored files that are nowhere else, such as a `.env` that differs from the main checkout's. Settle each with the
person, then run `forklift init --clean` until nothing is kept. Decide with them what to do with the saved work too.

### When forklift itself is updated

The command, the guides and what the hooks do are the same for every project at once. So are the rules for agents, which `forklift rules` prints.
Only a short text that says so, and the list of hooks, are copied into each: `forklift status` and `forklift doctor` say when they are of another version.

`forklift update` refreshes them in the main checkout of every project where forklift was used on this computer; name folders to
choose. In `AGENTS.md` and `CLAUDE.md` it puts the short text in place of the whole rules that earlier versions copied, removes second copies, and leaves
it out of a file that only imports or links to the other. The project's own text stays as it is: the lines there that also speak of forklift's commands
are named, since they may repeat the rules, or say something else. Read them, and remove what no longer holds.

It touches nothing else, and leaves alone a project whose main checkout is on another branch than main or a release. Look at the changes and
commit them, or let `forklift update --commit` commit those files, and only those. Then start new sessions, which read them.

### A project that has its own queue or its own memory of tests

A queue of its own gives way to `forklift queue`. If it must stay, write `"queued": true` on a task that waits for
its turn by itself. Keep its memory of tests when it knows single ones, and leave `inputs` out of such a task. Use one queue for all the heavy work, never two that ignore each other.

<!-- guide: settings -->
## The settings: forklift.json

```json
{
  "main": "main",
  "flow": true,
  "folder": ".worktrees",
  "worktrees": 4,
  "places": 2,
  "keepFree": 20,
  "presets": ["pnpm", "nuxt"],
  "install": [{ "when": ["nuxt.config.ts"], "run": "pnpm nuxt prepare" }],
  "warm": [".cache"],
  "cores": [],
  "builds": [{ "kind": "cargo", "at": "server" }],
  "tasks": {
    "lint": { "run": "pnpm lint", "inputs": ["."] },
    "build": { "run": "pnpm build", "inputs": ["app", "server", "package.json", "pnpm-lock.yaml", "nuxt.config.ts"], "outputs": [".output"], "heavy": true },
    "related": { "run": "pnpm test:related", "queued": true },
    "everything": { "run": "pnpm test:e2e", "heavy": true }
  },
  "check": ["lint", "build", "related"],
  "full": ["lint", "build", "everything"],
  "demo": { "run": "pnpm dev --port $FORKLIFT_PORT" }
}
```

| Setting | Meaning |
| --- | --- |
| `main` | The main branch |
| `flow` | `false`: without [releases, names of branches and validation](#branches-releases-and-deploys). Any name is accepted, and `forklift land` merges into main |
| `demo` | The program that shows a result to the person ([demo](#showing-the-result)): `run`, the `url` where it answers (`http://localhost:$FORKLIFT_PORT` unless you say otherwise), `clean`, which removes the data it made once the task is merged, `wait`, the seconds it may take to answer (120), and `look`, the script that takes its [pictures](#pictures-at-every-size) |
| `folder` | Where the worktrees are, ignored by git |
| `worktrees` | How many tasks at once. Landing and the full run have one more each |
| `places` | How many heavy tasks run at once |
| `keepFree` | GB of free disk below which the person is asked what to clean ([caches](#the-disk-what-to-share-and-what-not)) |
| `presets` | What is known of a technology: see [technologies](#notes-for-each-technology) |
| `install` | Commands run in a lane when one of the files `when` changed |
| `warm` | Build folders that stay in each lane. Emptied only when asked |
| `cores` | Variables that limit the processors of a build |
| `checkEnv` | Variables of the tasks in `landing` and `full` only, where nobody edits. Rust gets `{ "CARGO_INCREMENTAL": "0" }`; what you write here wins |
| `builds` | Builds that a new lane starts from, copied from the closest one: `kind` (`cargo`) and the folder it is `at` |
| `prepare` | Tasks that make the next free worktree ready in the background, after each merge and each `give` ([worktrees](#permanent-worktrees)) |
| `ports` | The first port of the project (`forklift env`); found from its path otherwise |
| `notify` | `false`: no notifications on the desktop. `{ "step": false }`: not that one (see [reporting](#telling-the-person-where-the-work-is) for their names) |
| `progress` | The most seconds that the person hears nothing from an agent: 60 unless said, at least 30. `false`: no limit ([reporting](#how-long-an-agent-may-be-silent)) |
| `landLimit` | The seconds that the checks of a merge into a release may take, such as 120. The project's test command then leaves what doesn't fit for the full run before the release is published ([a time limit](#a-time-limit-for-a-merge)). Without it, everything that was chosen runs. Versions of forklift before 0.4.1 refuse this setting: update everybody first |
| `hooks` | `false`: without the hooks for Claude Code. `forklift init --no-hooks` writes it in a new project |
| `transfer` | What `forklift export` can't find or tell by itself ([another computer](#moving-to-another-computer)) |
| `tasks` | See below |
| `check` | The tasks before a merge, in order, the quickest first |
| `full` | The tasks that run everything. Without it, those of `check`. One that is only here is refused in the worktree of a task |

The tasks and the checks are read in the worktree where you are, so a branch that adds one runs it at once, in `forklift check` as in
`forklift land`. What the worktrees share (`folder`, `worktrees`, `ports`, `places`) is read in the main checkout.

| Of a task | Meaning |
| --- | --- |
| `run` | The command, from the root of the lane |
| `inputs` | Files and folders (git pathspecs) that decide its result. With it, what passed isn't run again on the same content |
| `outputs` | Ignored files it makes, kept and put back in other lanes |
| `tools` | Commands whose output counts as input, such as `rustc -vV` |
| `heavy` | Waits for a place in the queue |
| `after` | Tasks that must have passed before it. Light tasks that follow each other otherwise run together |
| `queued` | The command waits by itself, through `forklift queue` or a queue of its own |
| `progress` | How to count its tests, when they aren't known: `{ "total": "^Running (\\d+)", "done": "^ok " }`. `total` announces how many come, `done` is a line for each (or captures how many), `percent` captures a percentage |

<!-- guide: technologies -->
## Notes for each technology

`presets` fill in the install command, the build folders and the variables that limit processors. What you write in
`forklift.json` is added to it.

**JavaScript and TypeScript.** Prefer pnpm with several packages: its store is shared by every lane. Run `tsc --noEmit`
apart from the bundler, which doesn't check types. `vitest --changed` and `jest --findRelatedTests` choose unit tests by
imports. A project with Turborepo or Nx keeps it, as a task without `inputs`: it has its own cache.

Make type checks incremental, so that they keep what they found for the next time:

```sh
tsc --noEmit --incremental --tsBuildInfoFile node_modules/.cache/tsc.tsbuildinfo
```

The file stays in its worktree and out of git. Each `tsconfig` needs its own file, and one with `"composite": true` is incremental already.
In one project a check without any change went from 39 s of processor time to 6 s. An edit gains less. In an app of 73k lines, where a whole check took
26 s, it took 4 s after an edit that changes nothing for the other files, but 18-19 s after the first edit of a file or a new export, and as long as
a whole check after a commit of 12 files.

**Vite, Vue, React.** `node_modules/.vite` stays in its lane. Share `dist` through `outputs`.

**Next.** `.next` stays in its lane. To share the finished build, leave `.next/cache` out of `outputs`. Two development servers can't
run in one folder: one for each lane, each on its own port.

**Nuxt.** `.nuxt` is generated: types are missing until `nuxt prepare` has run, so `init` adds it to
`install`. Share `.output` through `outputs`.

**Rust.** `target` stays in its lane, with its incremental cache: `rustc` ignores one that comes from another folder.
Always build the whole workspace with the same options: with `-p`, Cargo picks other features and compiles the libraries
again. Put integration tests in one program (`tests/it/main.rs`). Keep debug info out: see [small builds](#the-disk-what-to-share-and-what-not).

Optimize the libraries that make tests slow, also in debug builds. For SQLite, in the `Cargo.toml` of the workspace:

```toml
[profile.dev.package.libsqlite3-sys]
opt-level = 3
```

In one project, five tests that each open a migrated database went from 13-15 s to 4-6 s in total, run one at a time. The price is one compile
of that library, and of what depends on it, in each worktree.

Don't build test programs without tests. `cargo nextest list --list-type binaries-only` names every program, `cargo nextest list` only the tests: a
program that is missing there has none. When it is a binary, set `test = false` in its `[[bin]]`. Integration tests still get
it through `CARGO_BIN_EXE_<name>`, built from the current code. The gain is small: about 3 s of linking at each edit in one project, partly beside other work.

**Go.** Its build cache is shared and safe between folders already. Only limit what runs at once.

**Python.** Use `uv`: its store is shared, and `.venv` stays in its lane, because it holds the path of its folder.

**PHP.** `vendor` stays in its lane; Composer shares its downloads. Give each lane its own database.

**Databases.** One server for everyone, one database for each lane or test run. Make test databases from a prepared
template, rather than running every migration each time.

**Browser tests.** One output folder for each run. Limit the workers: the browsers and the application share the processors.

<!-- guide: worktrees -->
## Permanent worktrees

Several people or agents in one folder overwrite each other's work. Each task needs its own folder; but a new folder
for each task starts without its builds, and copies from another folder only replace a part of them.

So the folders stay, and only the branch changes. `forklift take <branch>` gives a free one, `forklift give` returns it.

- **Why it is fast:** git only rewrites the files that differ between two branches, and dates them now. Build tools
  then see exactly what changed, and keep the rest.
- **Only for changes:** a worktree is for a task that changes files. To start a service, look something up or answer a question, the agent stays where it
  is, and takes none.
- **How many:** as many as there are agents that write code at once, not more. Each keeps its own builds on the disk.
- Nobody edits files in the main checkout, except for a quick change of words or looks: check first that nobody has
  uncommitted work in the same files, and commit only yours.
- Commit in your lane as often as you like. `give` refuses while something would be lost. `give --keep` leaves the
  branch for later: `take` with the same name continues it, in whichever lane is free.
- Before editing a file that everyone shares (lock files, build settings, agent rules), look whether another lane has
  changes in it.
- Stop the servers you started before `give`.

### A minor change

A new label or a moved button doesn't need the steps and reports of a new feature. When you say that a change is minor or quick, the agent takes its worktree with
`forklift take <branch> --small`. Said only halfway, the same command changes the task that is open. Until the worktree is taken for another task:

| | Any task | A minor change |
| --- | --- | --- |
| `forklift rules`, and what a new session gets | all of the rules | about a dozen lines |
| Tests while working | those of what is touched | the one of the thing that changed |
| Messages | a progress bar at least every minute | one short message at the end; before it only a failure, a delay or a question |
| The hook reminds the agent after | 30 s without a word | 3 min, and asks for one sentence |
| `forklift done` prints the table of times | yes | no |
| `forklift demo`, and your agreement before the merge | yes | yes |
| What `forklift land` checks | everything in `check` | the same |

### Two copies running at once

Ask the system for free ports instead of fixing them, name the database after the lane or the process, give each run
its own data folder, and delete what a test run made, also after a failure.

`forklift env` gives each worktree 20 ports of its own from `FORKLIFT_PORT`, a name in `FORKLIFT_DB`, and [the branch to compare with](#the-branch-to-compare-with) in `FORKLIFT_BASE`; tasks get them too. Let
the project's settings read them, with the usual values as the default:

```sh
eval "$(forklift env)"
npm run dev -- --port "$FORKLIFT_PORT"
```

### Ready before it is needed

The next task should start on the newest code, with its packages installed and its build done, not spend its first minutes on them.

- **When:** after each merge, each change of release and each `give`, forklift updates the free worktree that the next task will get: the newest
  release or main, the install commands whose files changed, then the tasks that `"prepare": ["build"]` names. In the background, and after
  everyone else's work in the queue.
- **Only that one.** Updating every free worktree would build the same code several times. The others are brought up to date when they are taken.
- **It is locked meanwhile.** A new task takes a worktree that is ready, or else waits for the one being updated, rather than start in one
  that is half done. While its build only waits for a place in the queue, the task takes it at once and builds what it needs.
- **When the branch moves again meanwhile**, the update goes on until it is on the newest commit.
- **What to prepare:** the slowest thing that every task needs, built with the same command and options as the daily work. Otherwise it is built twice.
- **A task in progress is never changed under its author.** `forklift status` says how many commits it is behind. Bring them in between two
  steps, with the work committed, when they touch the same files or bring something that the task needs. Landing does it in any case.

`forklift status` says which worktree is ready, being updated, or could not be prepared. `FORKLIFT_REFRESH=off` turns it off for a person.

### Removing one

`forklift remove <worktree>` works for any worktree of the repository, also those made by hand or by another tool. What isn't committed,
or is on no branch, is saved first: `forklift rescue` lists it and puts it back on a branch. Files that git ignores can't be saved,
so they are named, and stay until you say so.

Programs outlive the folder they were started in. `forklift status` lists those that do, `forklift clean --programs` stops them.

<!-- guide: tests -->
## What to test, and when

| When | What | Wait for it? |
| --- | --- | --- |
| While coding | The test of the thing being changed, by name | Yes |
| Before showing it | The same tests again only if the code changed since. No wide check | Yes |
| In `forklift land` | `check`, once: lint, types, unit tests and the slow tests about the change, on what the release or main will be | Yes |
| After a merge | Nothing | |
| Before a release is published | Everything, on the exact commit of the release: `forklift release publish` does it, and refuses when something fails | Yes |
| When the person asks | Everything: `forklift full` | No |

- **A worktree never runs the whole suite**, nor does a merge: only the tests about the change, and those that failed. Nobody starts or asks for
  a full run after a merge. Only a suite that
  takes seconds may run whole. The whole suite has a worktree of its own, `full`. forklift refuses there what only `full` names, and `forklift doctor` names a check that takes more than a
  minute to run everything.
- **What failed in a full run is run again by every check** until its repair lands with `--fix`. Its names are in `FORKLIFT_FAILED`, one on
  each line: the command that chooses the tests adds them to its choice. When a check fails on one of them, forklift says that the
  branch is most likely not the cause, and lists apart what fails only here.
- **A merge into a release can have a time limit** (`landLimit`). Tests that don't fit are left for later, by name, and never count as passed: the release is
  published only once each of them passed on its exact commit ([a time limit](#a-time-limit-for-a-merge)).
- **Don't repeat the same work.** While coding, run the tests of what you touch, by name. The wide check runs once, when merging: `land` does it, so
  don't run `forklift check` before, nor just before showing the demo. It is there for when the person asks, or to look for what a merge refused.
- **A shared element** (core module, component used everywhere, style, lock file) needs more than its own tests: a few
  *guard* tests that visit every page or call every route, and check that each opens and works.
- **A feature** needs its unit tests, one test that goes through it as a user does, and one for who may *not* use it.
- **A bug** gets a test that fails before the repair.
- Read the result, not only the exit code: a run without one passed test tested nothing.
- Never make a test pass by repeating it, skipping it or giving it more time. Find the cause.
- The full run before a release is what makes choosing tests safe. When it fails, nothing is published, and repairing it comes before the next
  feature. When it finds what `check` missed, correct the choice in the same commit.
- **A full run that is missing or old is normal**: neither a warning nor a reason to start one. One that failed counts until its repair lands. The repair
  runs the tests that had failed, then others can land again. The next publish runs everything in any case.
- **The more commits since the last full run that passed, the harder a failure is to place.** `forklift status` counts them, and `release publish` says it
  before it starts. For a long release, propose an earlier `forklift full` to the person. Never start one yourself.
- A project that wants everything at fixed times starts `forklift full` itself, with the computer's own scheduler. It runs nothing again on a commit that
  it did already. Without releases (`"flow": false`), or before deploying a fix from main alone, nothing runs everything by itself: ask the person whether to run it.

See [writing-tests](#writing-tests-that-can-run-alone) for how to split and write them, and
[choosing-tests](#running-only-the-tests-that-a-change-can-break) for suites that take more than a few minutes.

### Unstable tests

A test that fails and passes on the same code costs everyone's trust. `forklift stats` names them: forklift notes which code each run
was about. Repair or delete them before anything else. Two usual causes: the test waits for a time instead of an event, or it
expects one order where the program allows several.

<!-- guide: writing-tests -->
## Writing tests that can run alone

Only what is separate can be run separately. How tests are split decides how much each change runs, and how long the shortest
run takes.

### Splitting them

- **One file for each feature or behaviour**, named after the code it is about: it is then found, and run, by name.
- **No catch-all files** (`app.test`, `misc.test`): every change asks for them.
- **One reason to fail for each test.** A name that needs an "and" is often two tests. The exception is the one test that goes
  through a feature as a user does.
- **Slow and quick tests in separate files**: browser, server or database on one side, logic on the other.
- **The slowest one sets the time of the whole run**, however many run at once. Split what takes much longer than the others, into files
  when the tool only runs files side by side (`node --test`, Vitest, Jest and Playwright do so unless told otherwise).
- Before splitting, measure: when most of a slow test is preparation that each part must repeat, make that cheaper first.
- When the processors are busy during the whole run, splitting makes it little shorter: only less work does. It still pays while
  coding, since the part about a change runs alone.

### Testing each thing at the cheapest level

- Put rules and calculations in functions without side effects, and test their many cases there, in milliseconds.
- Through the browser or the server, test the main path, who may *not* use it, and what only exists there. Not every variant.
- Test each rule at one level. The same case at three levels fails three times, and is changed three times.

### Independent, and quick

- Each test makes its own data, and passes alone, in any order, next to any other.
- Helpers stay small. One that belongs to a feature stays with its tests: when a shared helper changes, every test that uses it runs.
- Make a slow preparation once, then copy it: a database from a template, a repository, a signed-in session.
- **A slow test may be running unoptimized libraries.** When even a trivial test that uses a database, hashing or images takes about a second,
  look at how that library is compiled in debug builds. Optimize that library only, not the project's own code: see Rust in
  [technologies](#notes-for-each-technology).
- Wait for an event or a condition, never for a fixed time. Make retry delays and polling configurable, and short in tests.
- Fix the clock and what is random. Don't call services outside the computer: replace them where the project calls them.

### Worth having

- Test what a user or a caller sees, not how it is made. A change of the inside alone then breaks no test.
- See a new test fail once: remove what it checks, or write it first.
- The message of a failure says what was expected and what came, so that nobody runs it again to learn that.
- Remove a test that can't fail, or that repeats another.

### Splitting the tests of an existing project

1. List the slowest (`forklift stats`), and the files that most changes ask for.
2. Take the slowest one. Look at where its time goes: preparation, waiting, or many cases.
3. Repair that cause, then measure the whole run. Every check is still there: compare the lists before and after.
4. Stop when no test stands out, or when the whole run takes seconds.

<!-- guide: branches -->
## Branches, releases and deploys

| Branch | Starts from | Is merged into |
| --- | --- | --- |
| `main` | | Always the latest version that was checked. Receives releases and fixes, nothing else |
| `release/1.2.0` | main | main, once published. Receives features and fixes |
| `feature/<name>` | the open release | a release |
| `fix/<name>` | main, when the fault is there too | main, then each open release |
| `fix/<name>` | a release (`--from`), when the fault is only there | that release |
| `env/<name>` | | Nothing. It is what runs somewhere, always a commit of main |

forklift refuses other names, and other merges. A project that doesn't want this writes `"flow": false`.

### A task

A request that changes no file, such as starting a service or a question, is not a task: no branch, no worktree, and none of these steps.

1. The agent chooses the branch from the request: `feature/*` for something new or changed, `fix/*` for something that doesn't work as it should. For
   a fix it looks whether main has the fault too, which decides where it starts and where it goes.
   `forklift take feature/search`. When no release is open, the agent asks the person whether to create one, and which version.
2. Work, run the tests of what you touch by name, commit. The wide check comes with the merge.
3. `forklift demo` starts what `demo` names, in the worktree, and prints its address, which the agent gives to the person ([demo](#showing-the-result)).
4. `forklift done`, then ask where to merge it, and end with `🙋 **WAITING FOR VALIDATION**`. The worktree and the demo stay: the answer can come
   the next day, in another session.
5. The person agrees: `forklift land --to=release/1.2.0`, then `forklift give`. The demo stops by itself, and what it made is removed.
   A fix of main: `forklift land --to=main`, then `forklift release sync <version>` for each open release, as `land` reminds. If they want changes, go back to 2:
   the demo keeps running, and they try again at the same address.

In Claude Code, the hooks make `land`, `release publish` and `deploy` ask the person with a permission prompt, which names the branch, the target and the commit.
Other agents only have the rule.

### A release

- `forklift release new 1.2.0` creates it and opens it in the main checkout, where merged tasks then show.
- When a session of Claude Code starts in the project's own folder, that folder is on main and a release is open, the agent asks whether to open the
  release there (`forklift release open`). It also knows the releases on the server that git fetched last.
- **It stays up to date.** When main moved, by a fix, the next merge into the release brings main in first, and both are checked together.
  `forklift release sync` does it at once. On a conflict nothing changes, and it says how to solve it in a `fix/*`.
- A fix started from a release can go to main alone: only its own commits are taken.
- **Everything runs here, and only here.** `forklift release publish` first says how many commits came since the last full run that passed: with many, a
  failure is harder to place ([tests](#what-to-test-and-when)).
- `forklift release publish` brings main in, runs everything (`full`) on that commit, moves main to it, makes the tag `v1.2.0`, opens main again and removes
  the release's branch, here and on the server. Set the version in the project's own files in a task before. Alone, it doesn't push main: ask the person, then push
  main and the tag at once, since the server no longer has the release.
- `forklift release publish --push` also pushes main and the tag, together. `--deploy=production` does that too, then deploys. What the server would refuse
  is looked at first: when main has commits there that aren't here, the tag exists, or the deployment would lose commits, nothing is published.
  When the push or the deployment fails all the same, it says how far it went and how to go on, and ends with an error.
- **It says when main fails on GitHub.** The checks of a server run on another system, and may fail where those here pass. Before its own checks, `release publish`
  looks at the last run of each workflow for main, and names the job and the step that failed. It goes on, since the release may hold the repair: tell the
  person at once, and look at the log. It needs GitHub's program `gh`, signed in. On another server it says nothing.

#### When the person asks to deploy a release

That request is the agreement to all of it: main, the tag, the push and the deployment. The agent doesn't ask again before each. In Claude Code, one
permission prompt names everything that will happen.

1. Look at `forklift release`: which release is meant, which tasks are not in it, and where main is deployed. Tell the person which tasks stay out. Ask only
   when several releases, or several places to deploy to, are possible.
2. The version and the changelog in the project's files must be those of the release. When they aren't, correct them first, in a task that is merged into it.
3. `forklift release publish <version> --deploy=<name>`, or `--push` when the project has no `env/*`. When the full checks fail, nothing moved: say what
   failed, and repair it in a `fix/*`.
4. When the deployment runs on the server, follow it (`forklift wait <run>`), and see that what is online is the new version.
5. Say what is out: the version, where, and what is in it. Then **ask whether to start the next release now**, with the versions that the
   command proposes, and with which task. If yes: `forklift release new <version>`, then `forklift take <branch>` for that task.

### Deploying

`forklift deploy production` puts main on `env/production` on the server, by force, and the server deploys that branch. It refuses while main isn't the same there,
or when `env/production` has commits that main lacks: `--force` once the person agrees to lose them. [ci](#the-checks-on-a-server) says how the server
refuses to deploy anything else.

### Clean branches

A branch goes once it is merged, here and on the server: a `feature/*` or `fix/*` with `give`, a release with `release publish`. On the server it stays when
it has commits that were not merged, such as those that someone else pushed, and forklift says so. When the server can't be reached, it says how to remove it later.

Once a day, forklift also removes the merged `feature/*` and `fix/*` that nobody used since the day before, and has the agent
ask the person about the others: not merged and still for two weeks, with another name, or merged but still on the server. `forklift branches drop <name>...` removes those they
choose, after saving their commits.

<!-- guide: demo -->
## Showing the result

The person tries a task before it is merged. They open an address, and nothing else: **the agent starts what is needed, and never gives
commands to type.**

1. **Start it**: `forklift demo`, in the task's worktree. It waits until the program answers, prints the address, and returns; the program goes on.
2. **Look at it first**: `forklift look` gives [a picture for each size](#pictures-at-every-size), or open the address, sign in, go to what changed. What the person finds broken in ten
   seconds, the agent finds too.
3. **Give it**: the address (of the page that changed, when there is one), how to sign in, and what to look at, in a few lines. `forklift done` refuses while the
   demo doesn't run.
4. **They want changes**: the demo stays. Make them, and tell the person to try again at the same address, on the same data. Most development
   servers follow the files; otherwise `forklift demo --restart`.
5. **They agree**: `forklift land` stops the demo and removes what it made. So does `forklift give`, for work that is set aside.

The answer can come the next day: `forklift status` shows the address of each demo that runs. After the computer was restarted, `forklift demo` starts it again,
at the same address.

### Setting it up

```json
"demo": {
  "run": "node scripts/demo.mjs",
  "url": "http://localhost:$FORKLIFT_PORT",
  "clean": "node scripts/demo.mjs --clean",
  "wait": 300,
  "pause": ["browser"]
}
```

- **Everything in one command**: the servers, the database, the data to look at, an account to sign in with. A front end without its API shows nothing.
  When several programs are needed, a small script starts them, and ends them all when it is stopped.
- **Its own ports and data**, from `FORKLIFT_PORT` (20 ports), `FORKLIFT_DB` and `FORKLIFT_LANE`. Several demos run at once, and none may touch the person's
  own development data.
- **Answer only when ready**: open the port of `url` last, once the data is there. Raise `wait` when the first start is slow.
- **Start again on the data that is there**, so that the person finds what they did between two tries.
- **`clean` removes only what `run` made**: this worktree's database and folder, by their own names. It must refuse anything else, and pass when there is nothing to
  remove. forklift never runs it in the main checkout.
- **`pause` names the tasks that can't run beside the demo** in the same folder, such as browser tests when the development server refuses a second one there.
  `check` stops the demo while they run and starts it again on the same data; the person's address doesn't answer meanwhile. Before such a command that you run
  yourself: `forklift demo --pause`, then `forklift demo`. Leave out the tests that have ports and folders of their own.
- **Only on this computer**: listen on `localhost`. Another device or the internet is for the person to ask.
- **`look` takes the pictures** for `forklift look`, as below.

A static site needs one line: `"run": "npx vite --port $FORKLIFT_PORT --strictPort"`. A mobile or desktop application often has a web version that shows most changes.

### Pictures at every size

`forklift look` opens the demo that runs, saves one picture for each size, prints where they are, and names the controls that overlap or leave the screen:

```
$ forklift look --sizes=desktop,small-phone --path=/songs
desktop 1440x900: /project/.git/forklift/look/lane-1/desktop.png
  15 controls, none overlaps or leaves the screen
small-phone 375x667: /project/.git/forklift/look/lane-1/small-phone.png
  ! button "New" and button "Queue" overlap by 75x27 px
```

Without `--sizes`: desktop (1440x900), phone (390x844), small-phone (375x667) and phone-landscape (844x390). `--sizes=1024x768` is a size too. Look at the pictures all the same: only the
places of controls are compared, where the page is at first.

forklift knows no browser tool. The project says once how its app is opened, with the tool that it has: `"look": "node scripts/look.mjs"` in `demo`. With Playwright:

```js
import { chromium } from "playwright";
import { readFileSync, writeFileSync } from "node:fs";

const { FORKLIFT_LOOK_URL: url, FORKLIFT_LOOK_SIZES: sizes, FORKLIFT_LOOK_OUT: out, FORKLIFT_LOOK_PROBE: probe } = process.env;
const browser = await chromium.launch();
try {
  for (const [, name, width, height] of sizes.matchAll(/(\S+)=(\d+)x(\d+)/g)) {
    // A new context each time: nothing that the app saved for one size changes the next.
    const page = await (await browser.newContext({ viewport: { width: Number(width), height: Number(height) } })).newPage();
    await page.goto(url); // sign in here, and prepare what the app shows
    await page.locator("main").waitFor(); // what is only there once the app is ready, after any splash screen
    await page.screenshot({ path: `${out}/${name}.png` });
    writeFileSync(`${out}/${name}.json`, JSON.stringify(await page.evaluate(readFileSync(probe, "utf8"))));
  }
} finally {
  await browser.close();
}
```

- `FORKLIFT_LOOK_URL` is the address with `--path`, `FORKLIFT_LOOK_SIZES` is like `phone=390x844 500x300=500x300`, `FORKLIFT_LOOK_OUT` is the empty folder for `<size>.png` and
  `<size>.json`, and `FORKLIFT_LOOK_PROBE` is a file of JavaScript that gives the controls once it is run in the page. Without the `.json`, forklift says that overlaps weren't checked.
- **Wait for something that is only there when the app is ready**, not for a time: a splash screen makes a fine picture too. If the app saves its state, prepare it after that, or in a way
  that the app doesn't write over.
- It fails, with what the script said, when the demo doesn't run, the script fails, a picture is missing, or the app isn't ready after 120 seconds (`wait` of `demo`).
- The pictures are in `.git`, never committed. The next look replaces them, and they go with the demo.

**In the main checkout** too: a quick change that is not committed there is shown before the session ends. `forklift done` asks for the demo, then for the
person's answer. Once they agreed, `forklift demo --stop`, and the change goes in through a task.

**Nothing of the change to see there** (tests, a tool, a text for developers) in a project that has a demo: `forklift done --no-demo="<why>"`. The agent gives the
person that reason, and shows what it ran instead.

**Nothing to open** (a library, a command line, a job): the agent runs it on a real example and shows what came out, before and after when it helps.

<!-- guide: merging -->
## Merging in turn

With several branches, the main branch moves while you test. Rebasing and testing again wastes time, and merging
without testing again lets in two changes that are right alone and wrong together.

`forklift land` takes turns. It puts the branch on top of its target, a release or the main branch, in a worktree kept for this, runs `check` there,
and moves the target only if everything passed. Until then nobody else lands. Below, "main" is that target.

- The main branch only ever holds versions that were checked, exactly as they are.
- After a failure or a conflict nothing changed, and the next branch goes on. Repair in your lane, then land again.
- Before the checks, it looks whether the checkout of main has changes of its own in the same files: main couldn't move there, and you hear it at once.
- Use it for every merge. A commit made by hand on main during a landing makes it start again.
- Small branches land quickly. Land a part as soon as it is useful alone, rather than a week of work at once.
- No merge commits: the branch's commits are placed on top of main, one after the other. Only main itself is merged, into a release.
- `land` works on this computer only, and pushes nothing.

With `landLimit` in `forklift.json`, a merge into a release says which tests it left for later: `12 tests picked, 5 run, 7 left for the release: queue, radio, …`
([a time limit](#a-time-limit-for-a-merge)).

It never runs the whole suite, and what passed already on the same files isn't run again. After it, nothing is left to run: everything runs before a release is published.

When the last full run of that branch failed, only its repair lands there (`land --fix`): otherwise a second failure hides behind the first. Once the repair is
in, everybody lands again, without another full run. A repair that comes with `release sync` counts too, when the tests that failed have names.

### Several branches at once

Those that wait when a turn is given, for the same target, land together: they are put on top of each other, checked once, and main moves once. If that
check fails, each is checked by itself, so that only the wrong one is refused. A branch that conflicts with another waits for
its own turn.

### What the others hear

Agents that merge into the same branch coordinate through forklift. Nobody has to ask around:

- **Who waits** hears who merges, into what and since when, and who else waits. `forklift status` says it too. Bringing main into a release and
  publishing one take the same turn.
- **Who gets the turn** hears what came in since its branch was last up to date, and which files both change. The checks then run on top of that.
- **Who works on the same files** hears of it once the merge is done: `forklift land` names the tasks that it told. In Claude Code the hook says
  it after the agent's next action; elsewhere, or from another folder, the next `forklift check` in that worktree does. Each merge is said once, and only to tasks
  that go to the same branch and change the same files, committed or not.

An agent that hears it commits its work, runs `git rebase` on that branch, reads what changed in those files, and runs the tests of both. Two changes that
Git merges without a conflict can still be wrong together.

<!-- guide: queue -->
## Sharing the computer

This often gains more than any cache. With a load well above the number of processors, everything is slow because too
much runs at once, and tests fail for no reason.

- `"heavy": true` puts a task in the queue: builds, linters that compile, slow tests. `places` says how many run at once.
- The shortest waits least, but a job that waited 10 minutes goes first. `forklift full` always goes last.
- Each build gets its share: the processors divided by the places, through the variables in `cores`.
- A script that builds or tests outside a task takes its place with `forklift queue -- <command>` (`--name=x` to remember its time,
  `--expected=60` in seconds when the script knows better). What it starts itself runs in the same place, so it never waits for itself.
- A project whose contributors don't all have Forklift: one small script runs the command through `forklift queue` when it is
  installed, and directly otherwise.
- **How many places:** two for most computers; one below 24 GB of memory. When memory is short, only one is given anyway,
  but a place already given isn't taken back: two long jobs started before memory ran out go on side by side.
- Each project has its own queue.
- Two test runs in one worktree go one after the other, also when a place is free: the second would empty the first one's folder of results, or
  find its server's port taken. Forklift knows them by their name or command (`test`, `spec`, `e2e`), or by the tests it counted last time.
- A command that hides a build (generating a client, starting a development server) belongs in the queue too.
- Don't give tests more time because the computer is full. Run less at once.
- When a check is slow, look where the time goes first: waiting, compiling or testing. The cure differs: [queue](#sharing-the-computer),
  [caches](#the-disk-what-to-share-and-what-not) and [structure](#code-that-several-people-can-change-at-once), [choosing-tests](#running-only-the-tests-that-a-change-can-break).

### When the computer is always full

The queue only counts what goes through it. On a computer that stays slow, look at everything that runs, in this order:

1. **Memory before processors.** Once the swap is nearly full, programs wait for the disk, and neither more processors nor a cache helps.
   Lower `places` to one, and close what nobody uses: containers, simulators, browsers, development servers left behind
   (`forklift status` lists those of tasks that are gone).
2. **What runs outside the queue.** A phone simulator, an emulator, a browser opened for a trial or a second test run weighs as much as a
   build. Put it in the queue too, or wait until the long job ends. An agent stops what it started as soon as it has its answer.
3. **What watches files.** Search indexing, backups and security software read each file that a build writes. Leave the build folders
   out of indexing and backups. Security software on a company's computer belongs to those who manage it: ask them to leave these folders out,
   and never turn it off.
4. **The same work twice.** See [compile once](#compile-once).

Then do heavy work in fewer, larger batches: finish the edits, check once. A failure seen while the computer was full proves nothing, in either
direction: find its cause with that test alone, once the computer is calm.

<!-- guide: waiting -->
## When something makes you wait

A job may wait an hour for a machine that builds in five minutes what this computer builds in ten. Waiting is only right when nothing else gives the
same result.

```sh
forklift wait 52766534182                                  # a run on GitHub: gh run list gives its number
forklift wait "the build" --log=<file> --pid=4711          # a program of this computer, by what it writes, its number, or both
forklift wait "the phone" -- adb get-state                 # anything else: until the command succeeds
```

While nothing changes, it speaks seldom: at the start, after a minute, then each time the wait has doubled, so 4 lines in 5 minutes. It speaks at once when a job ends or gets its
machine, when what it waits for ended or failed, and when it takes too long: after 5 minutes without a machine (`--limit=10`: after 10), then each time that has doubled:

```
🦺 feature/search · ⏳ WAITING TOO LONG - try to find another way: build-mac waits for a machine (macos-15), for 5 min already (forklift guide waiting)
```

It goes on waiting meanwhile, so nothing is lost by looking. Run it with what shows its lines to you and to the person (in Claude Code, the Monitor
tool), and go on working.

### A program that runs in the background

`forklift follow` shows forklift's own commands. For any other, `forklift wait` needs its output file or its number, and no test of yours for "has it ended?":

```
$ forklift wait "the build" --log=/tmp/build.log
🦺 feature/search · the build: FAILED with code 3, ended after 2 s. The end of /tmp/build.log:
compiling
no rustc here
```

- **`--log=<file>`** ends when nothing writes to the file any more. In Claude Code, name the output file of the background task: Claude Code writes there how the
  task ended (`[exited with code 3]`), so the wait knows whether it passed. Any other file only tells that it ended.
- **`--pid=<pid>`** ends with that program. How another program ended can't be read from outside: the wait says so, and never calls it passed.
- **Don't look for a program with `pgrep` or `ps … | grep`.** The words that you look for are also in the command of the wait, which then finds itself and never ends, even when the
  program failed long ago. `forklift wait` warns when the command after `--` does that.

### Finding another way

Ask what the job is for, then take the first of these that gives it:

1. **Do it here.** Read the job's steps in its workflow, and run the same commands: a Mac builds for macOS and iOS itself, a container or a virtual
   machine for Linux. Heavy ones go through `forklift queue`.
2. **Use what exists**: the result of an earlier run on the same commit, or of another job.
3. **Another machine**: one that is free and gives the same, such as another version of the system. Building for one system on another also works for
   many languages.
4. **Only the part that is needed now.** One test or one architecture may answer the question. The rest can wait.
5. **Another part of the task**, when nothing replaces the job.

Then say it in one line: what waited, for how long, and the way taken. Once it gave the result, stop `forklift wait`, and say what the job was still
going to prove.

### What stays as it is

- **The same result, not less.** Skipping a check, or calling it passed because it didn't run, is no other way. What was only tried here is said so.
- **The person still decides** about what they decide otherwise: pushing, publishing, a machine that costs money, stopping a run on the server, and
  giving out a build made here in place of the server's.
- **An approval** is asked of the person who gives it. There is no way around it.
- **The queue of this computer is no such wait.** It is full because the computer is: going around it makes everybody slower. Do another part of
  the task until your turn comes.

<!-- guide: caches -->
## The disk: what to share, and what not

| Kind | Shared? | How |
| --- | --- | --- |
| Downloads: package stores, registries, test browsers | Yes | The package managers do it. Don't move them |
| Finished results: a binary, a built site, a generated client, "these tests passed" | Yes | `inputs` and `outputs` of a task: made once for each version of its files, for every lane |
| Unfinished work: `target`, `.next`, `.nuxt`, `.vite`, `*.tsbuildinfo` | **No** | Stays in its lane (`warm`) |

**Why not share unfinished work:** builds would wait for each other, and one branch's output could be taken for
another's. You would then test the wrong code without knowing. Copying it helps only
to start a new lane, and only when dates are put right: build tools compare dates, so a file that differs could look
already built. `builds` does it (see [settings](#the-settings-forkliftjson)); some caches are ignored all the same when they come from another folder.

**Why not in `/tmp`:** systems empty it, at restart or after some days. Results are in `~/.cache/forklift`. Everything
there can be deleted at any time.

### A task whose result is shared

```json
"site": { "run": "npm run build", "inputs": ["src", "public", "package-lock.json"], "outputs": ["dist"], "tools": ["node -v"] }
```

- `inputs` holds **everything** that can change the result: sources, lock file, settings. A file that is missing here
  gives an old result for a new version. When in doubt, take the whole folder.
- `tools` are commands whose output counts too, such as the version of the compiler.
- Leave `inputs` out for a task whose result depends on something else (the network, a database, the date).
- Dates are never looked at, only contents.

### Compile once

- Several commands may compile the same code with other options or features. Give them all the same, and count the runs
  of the compiler in the detailed output: the short one may name a package only once.
- **A quick check can cost a whole build.** Some compilers keep the results of "check only", "build" and "test" apart (`cargo check` and
  `cargo test`, for example). The first quick check in a worktree then goes through every library again. Choose one for daily work, and have
  `prepare` make a new worktree ready with that one.
- **The same tools and variables everywhere.** Another compiler version, other flags or another `PATH` can make a cache useless. Start builds with the
  project's own commands, never with a copy of them typed by hand.
- **Libraries again and again?** Count what is compiled in a worktree that was ready. If outside libraries are there without a new
  lock file, compiler or option, find out why before adding any cache.
- Leave out of a build what the program can read when it runs, in development only: migrations, templates, test data.
  Find it from the folder that the program runs in, never from the path where it was compiled.

### Keep each worktree's build small

What can't be shared is on the disk once for each worktree, so each GB saved there counts several times.

- **Measure what is really used.** `du` and the Finder count shared blocks once for each copy. Outside libraries and `node_modules` are
  often shared already; what remains is mostly the project's own code.
- **Only as many `worktrees` as tasks that really run at once.** One is made when it is first needed, and then keeps its builds.
- **No cache for the next edit where nobody edits.** `landing` and `full` build Rust without the incremental cache (`checkEnv`). It is
  often most of what a worktree holds: in one project, its own code took 1.0 GB instead of 3.4. The price is time: there, a small
  change in a large crate took 3.5 min to compile instead of 40 s, and a whole build no longer than before. Where landing fast matters
  more than room, bring it back: `"checkEnv": { "CARGO_INCREMENTAL": "1" }`. A cache made there before stays until you remove
  `target/debug/incremental`, while nothing builds.
- **Little debug info.** A smaller gain (0.6 GB for each worktree in the same project), for almost nothing lost. In Rust, for the project and for the libraries:

  ```toml
  [profile.dev]
  debug = false

  [profile.dev.package."*"]
  debug = false
  ```

  Compiler errors, failed tests and panics still name their file and line, and backtraces their functions. Only the lines of the callers in
  a backtrace and the debugger are lost. For the rare run that needs them, which compiles the project's code again:
  `CARGO_PROFILE_DEV_DEBUG=line-tables-only RUST_BACKTRACE=1 cargo test <name>`. Write that in the project's rules for agents.
- **A second cache on top saves time, not room.** With a compiler cache (`sccache`, `ccache`) each worktree keeps its own build, and the cache is
  added to it. Leave it out when the disk is the problem. It is worth a trial when worktrees often compile the same outside libraries, their
  cause is known and can't be removed, and the disk has room. Give it a limit, measure the same build before and after, and remove
  it if the gain is small. It doesn't help with the project's own large packages, which change each time.
- **Never one `target` for every worktree** (`CARGO_TARGET_DIR`): see above why.

### Room

Nothing is removed without asking. Below `keepFree` GB, forklift tells the person (💾), and tells the agent whose command just ended to
ask them, once an hour for all the agents of a project:

1. `forklift space` lists what can be made again, with its size: **first in the project** (builds of free worktrees, kept
   results, builds of the main checkout), **then on the whole disk** (what npm, pnpm, cargo, Homebrew, Xcode and others downloaded or built).
2. Show the list, and ask which to remove. Propose the project first, and the disk only if that isn't enough.
3. `forklift clean <name>...` removes those, and only those. What a program is using is kept, and said.
4. "No" is an answer: `forklift space --later`, and nobody asks again for a day.

Containers, virtual machines, the trash and personal files are not in the list: they may hold what exists nowhere else. On APFS, btrfs and XFS copies share their blocks: folder sizes add up to more than what they use.
Never delete automatically: secrets, uploads, databases, uncommitted work.

<!-- guide: transfer -->
## Moving to another computer

A clone has what git holds. The rest stays behind: `.env` files, data, signing keys in the home folder, commits that were never pushed.

```sh
forklift export                      # ~/<project>-<date>.forklift
# on the other computer, once forklift is installed
git clone <the project> && cd <the project>
forklift import <the file>
```

### What goes along

forklift finds it from the project's files and technologies. Nothing has to be listed first.

| What | How it is found |
| --- | --- |
| Files that git ignores | All of them, except what a tool makes again: `node_modules`, `target`, `Pods`, `.venv`..., `warm`, the `outputs` of tasks, the worktrees. A new file goes along the day it appears |
| Keys in the home folder | Named after the project, its packages or its apps, with the public key and the password beside them |
| Secrets of the workflows | The files that `secrets` names |
| Work that is on no server | Commits of every branch, what isn't committed in any worktree, stashes, and what `forklift rescue` holds |
| What Claude Code remembers of the project | Its memory, not the conversations. It is put where the new folder needs it |

What a service holds isn't a file: bring a database with its own dump. The export ends with what is to be done by hand, such as signing in to a host again.

### Nothing is left out in silence

What forklift can't tell is undecided, and `forklift export` refuses until it is settled:

- something ignored that is large (over 50 MB), or a repository of its own;
- a file in the home folder that the project's text or its `.env` names;
- a key where the project's tools keep theirs, but not named after it: it may be another project's;
- a folder of the home that is named after the project, and holds more than keys;
- a secret of the workflows: its value can't be read back from the server, so say where the original is;
- a key in a folder of builds, or an ignored file that is only in the worktree of a task.

Decide what you can tell from the project, and ask the person about the rest. Write only that in `forklift.json`:

```json
"transfer": {
  "files": ["~/certificates/release.p12"],
  "keep": ["recordings"],
  "skip": ["models", "~/.tauri/other-app.*"],
  "secrets": { "UPDATE_KEY": "~/keys/update.key", "HOST_TOKEN": "made again in the host's settings" }
}
```

| Of `transfer` | Meaning |
| --- | --- |
| `files` | Files and folders outside the project, as `~/<path>` |
| `keep` | Ignored files that go along, though they are large or look like builds |
| `skip` | What stays: paths of the project, or `~/<path>`. `*` stands for a part of a name |
| `secrets` | Where each secret of the workflows comes from: a file, which goes along, or words. Never its value |
| `own` | The project's own command, which forklift leaves alone. `false`: what looks like one isn't |

Once `transfer` is there, `forklift check` and `forklift land` also name what is undecided, without stopping. `forklift doctor` always does. A key that has another name, and
that nothing in the project mentions, can't be found: whoever makes one names it in `files` in the same change.

### The file and its password

The file is encrypted (AES-256-GCM, with a key made from the password by scrypt). In a terminal, the password is asked for. Otherwise, when an agent runs the
export, forklift makes one and writes it beside, in `<file>.password`, without showing it. An agent never reads that file: it tells the person where both are, to
take them along by different ways, and to delete them after.

The export is read again and compared with what is on the disk. When something changed meanwhile, it is removed and nothing is left: stop the program that
writes, then export again.

The import changes nothing until the whole file is proven. A file that is there already and differs stops it; with `--replace`, the one that was there is saved in
`.git/forklift/replaced`. Work that wasn't committed comes back through `forklift rescue`. It then names the files that hold paths of the other computer. Import only a
file that you or someone you trust exported: it writes in your home folder.

### A project that does it its own way

`forklift init` and `forklift update` look for scripts that export or pack keys and `.env` files, and `forklift doctor` repeats what they found until it is answered. Read the script,
then ask the person whether forklift should take over. Change nothing before.

- **Yes**: decide in `transfer` about everything that the script takes, look at `forklift export --look`, and compare: nothing that the script took may be missing. Make one export and import it in a clone.
  Then remove the script and what mentions it, in the same change.
- **No**: `"own": "<their command>"`. Nobody asks again, and `forklift export` names that command.
- **It is something else**: `"own": false`.

<!-- guide: reporting -->
## Telling the person where the work is

A person who follows several agents reads little of each. The same short lines, in the same place, tell at a glance who is
moving, who waits, and which session can be closed.

### While working

- Your messages hold a progress line until the task is done, from the first one: also while reading and writing code. Not while `forklift follow` shows it.
- Never stay silent for more than about 30 seconds, unless [the project or the person chose another time](#how-long-an-agent-may-be-silent). Start anything longer in the background, and report while it runs.
- **Say what happens, not only how far it is.** After each command, one line for the person: what it did, and what comes next. A worktree is ready or
  being updated, a merge waits for another, these tests were chosen and those skipped, this one failed and why. Say it when it happens, also
  when it changes nothing for them: silence looks the same as a fault.
- **What forklift says begins with 🦺 and the branch**, so that the person sees whose words these are, and about which task. Pass such lines on as they
  are. A progress bar has the branch in brackets, after what runs. Left out: what programs read (the folder that `take` prints, `env`), `help`, `guide` and `rules`,
  and everything in a terminal, where the person ran the command.
- `forklift progress` gives the line for `check`, `run`, `land`, `full` and what went through `forklift queue`. Copy it as it is.

```
🦺 ████████████░░░░░░░░  62%  browser 5/5 (feature/search)  
275 of 445 tests · about 4 min left
```

- For work that no command measures, draw the same yourself, with the step in a few words: 20 cells, a `█` for each 5% and `░` for the rest,
  and what is known of the time left below it. End the first line with two spaces, or Markdown joins the two. Name what takes time
  now, not the whole task. Base the percentage on what can be counted: files, tests, pages done out of all.
- **Say the time left in each line**, from the pace so far, an earlier run that did the same, or what is left to do. Without any basis, say that it isn't known, and
  since when it runs: never invent a number.
- Before you write something long, such as a big file or many edits, say so first, with how long it takes: nothing can speak for you meanwhile.
- Never write 100% while something is left: say that the step is done, and go on.

#### Never silent, whatever happens

An agent that waits for a command says nothing, and one that works may forget to. So don't rely on memory:

- **Follow long commands.** Start them in the background, then `forklift follow`: it prints a bar every 25 seconds, and ends with
  what it follows. Below the bar is how far it is, with the time left: from the tests that run now, when the command [names them](#a-time-limit-for-a-merge), from their pace
  once 10 are done, or from the last run of a command that does the same each time. A command that chooses its tests is never compared with its last run. When nothing
  tells it, or it lasts longer than estimated, it says `time left not known`, and a time alone never brings the bar above 90%. Run it with what shows its lines to the person: in Claude Code, the Monitor tool,
  with `🦺 <branch>` as its description, which is the title above each line. It waits up to 15 seconds for something to run. When nothing does, it says so with what
  ended last, such as `🦺 Nothing runs here. Last: land was refused 2 s ago: …`: read what the command said, repair the cause, then start both again.
- **Say nothing twice.** The person sees the lines of `forklift follow` already. Don't repeat or rephrase them: write only what they don't say, such as a
  failure and its cause, a result, a decision, what comes next. When a line wakes you and there is nothing to add, end your turn without
  writing anything. If you are sent back to write something, say in a few words what comes next, never a dot or another lone mark. Where the person
  doesn't see these lines, in another tool, pass them on instead.
  It doesn't keep a worktree from being given back or removed.
- **Hooks for Claude Code.** `forklift init` adds them (`--no-hooks`: not) to the project's `.claude/settings.json`. They refuse a long forklift
  command that would block the conversation, remind the agent after 30 seconds without a word, and refuse `**TASK COMPLETED**`
  while something is left. An agent that ends its turn while a command runs in the background that nothing shows is sent back once, to follow it.
- **No command blocks the conversation for more than 25 seconds.** `forklift init` also sets `CLAUDE_CODE_AUTO_BACKGROUND_TIMEOUT_MS` in these settings: Claude Code
  then moves any command that takes longer to the background, without stopping it, and the agent tells the person how far it is. A value of the
  project's own stays, unless `progress` is set.
- **The hooks find forklift and Node by themselves**, in the usual folders (Homebrew, nvm, Volta, fnm, asdf, mise), since Claude Code runs them in a shell that reads no
  profile. When there is no Node, the person is told so when a session begins. Projects set up before 0.4.1 need `forklift update` once.
- **The agent's own commands find them too**, with the package managers and toolchains in their usual folders (such as `~/.cargo/bin`, `~/.bun/bin`, `/usr/local/go/bin`). When a session
  begins, the hook gives these folders to every later command, in the background and in the Monitor tool too. They come after what the shell has already, so they never take the place of
  another program. From nvm it takes the version that `.nvmrc` or `.node-version` names, then the person's default, then the newest. In another tool, `forklift rules` ends with the one
  `export PATH=…` line to run, only when a program of the project isn't found.
- **Notifications** on the person's desktop, as below.
- **`forklift watch`** in a terminal shows every worktree live, without asking any agent.

#### How long an agent may be silent

A minute at most, unless you choose otherwise. For everybody on the project, in `forklift.json`, in seconds and at least 30:

```json
{ "progress": 120 }
```

Then run `forklift update` once and commit what it changes. `"progress": false` turns the limit off. The rest follows from this one number:

| | 60 (unless said) | 120 | `false` |
| --- | --- | --- | --- |
| The hook reminds the agent after | 30 s | 60 s | never |
| Claude Code moves a command to the background after | 25 s | 50 s | its own time |
| `forklift follow` prints a line every | 25 s | 50 s | 25 s |
| `forklift wait` without news speaks at the start, then after | 1, 2, 4, 8… min | 2, 4, 8… min | 1, 2, 4, 8… min |

While `forklift wait` runs, the hook doesn't remind the agent: the wait speaks when there is something to say, and "still running" is no news.

The rules that the agents get name the same time. Without a limit, an agent that ends its turn while a command runs unseen isn't sent back either. Long
forklift commands still have to run in the background, and `**TASK COMPLETED**` is still refused while something is left.

For yourself alone, in every project, `FORKLIFT_PROGRESS=120` or `FORKLIFT_PROGRESS=off` wins over `forklift.json`. For Claude Code, put it in
`~/.claude/settings.json`, since an editor may start it without reading your shell's profile:

```json
{ "env": { "FORKLIFT_PROGRESS": "120" } }
```

It doesn't change when commands go to the background: that is in the project's `.claude/settings.json`, which everybody shares. A value that
can't be read counts as not set, and `forklift doctor` says so.

#### Notifications

The title is 🦺, `[project]`, an icon and what happened, such as `🦺 [shop] 🔀 Merged`; the text begins with the task. Those that need the person sound like an alert; those without a
sound can wait.

| Icon | Name | When | Sound |
| --- | --- | --- | --- |
| 🏁 | `completed` | The whole session is completed, and can be closed (hooks) | yes |
| ✅ | `step` | A step of a task is done (`forklift step`) | no |
| 🔀 | `merged` | A branch is merged | yes |
| ⛔ | `refused` | A merge is refused: conflict, failed check | alert |
| 👀 | `validate` | A task is ready: try it, and say where to merge it, with the address of its demo (hooks) | alert |
| ⏸️ | `blocked` | The agent ends with `🙋 **WAITING FOR MERGE**` (hooks) | alert |
| 🙋 | `needed` | The agent asks something, or waits for a permission (hooks) | alert |
| 🚧 | `taken` | A task can't start: every worktree is taken | alert |
| 💾 | `low` | The disk runs low: an agent will ask what to clean | alert |
| 🟢 | `passed` | The full run passed | no |
| 🔴 | `failed` | The full run failed | alert |

Those marked (hooks) need the hooks that `forklift init` adds; run it again in a project that has older hooks. `"notify": false` turns all of them
off for a project, `"notify": { "step": false }` only that one, and `FORKLIFT_NOTIFY=off` all of them for a person.
`FORKLIFT_NOTIFY=/path/to/program` sends them elsewhere: it gets the title, the text and the name.

### A task with several steps

Name them once, in the worktree of the task. `forklift status` then shows them to everybody.

```sh
forklift steps "Read the code" "Server" "App" "Land"
forklift step 40%    # how far this one is
forklift step        # the next one
```

Each prints the line to show when a step starts or ends, not every 30 seconds. Without a worktree, write it yourself:

```
🦺 ███████░░░░░░░░░░░░░  35%  OVERALL (feature/search)  
step 2 of 4: Server
```

### At the end

Run `forklift done` when the work is ready to be tried, and again after giving the worktree back. It refuses while files are not committed, commits are not merged, a command
still runs or steps are left, and says which. Then it prints the lines that end the message, each on its own line:

| Line | Means |
| --- | --- |
| `🙋 **WAITING FOR VALIDATION**` | The work is ready to be tried, and is merged once the person agrees: give the address where to try it, and ask where to merge it |
| `**MERGED SUCCESSFULLY**` | The branch landed, after its checks |
| `🙋 **WAITING FOR MERGE**` | The work is ready but something blocks it: say what, and what is needed |
| `**TASK COMPLETED**` | Always the last line. Nothing is lost if the session is closed now |

The person closes the session on `**TASK COMPLETED**`. The command can't know everything: never write it while something that was
asked is missing, a check fails, or a question to the person is open. Say what is left instead.

The last report says, in a few lines: what changed for the person, what ran and its result, what was skipped and why, and what
they have to decide. A failure is said first, with its cause.

**How long it took** is part of it. `forklift done` prints the task's duration since `take`, the time in its commands, what failed or waited, and a
table of the slowest: show it as it is, and add a word when something stands out, such as a command that failed several times or takes
much longer than it did. The duration also holds the time when nobody worked, such as waiting for an answer. Each command says its own time when it
ends, next to that of the last run when they are far apart, and `forklift step` says what the step before took. `forklift stats` has the whole project.

<!-- guide: agents -->
## A project that agents work well in

### The instructions file

`AGENTS.md`, or `CLAUDE.md`, is read at the start of every session. Each line costs attention, every time.

- Write what can't be guessed from the code: the commands, where things go, what is forbidden, and why.
- Leave out what a linter or a test can check: make it a check. Leave out what the code already says.
- Point to longer documents by name, with when to read them.
- Prefer "do this" to "don't do that", with the reason: an agent then handles the cases you didn't foresee.
- When an agent makes the same mistake twice, add a check. If none is possible, add a line.
- Remove lines that no longer apply. Two rules that disagree are worse than none.

### Commands that agents run

- They end by themselves, ask nothing, and exit with an error when they fail.
- They print little when all is well. When something fails: what, where, and what to do.
- Long ones run in the background, say what they wait for, and can be stopped without leaving anything behind.
- Running one twice does no harm.

### Several agents at once

- Give each a task that touches other files: split by feature, not by layer. Two agents in one feature wait for each other.
- Changes that touch everything (moving files, formatting, a major update) are done alone, quickly, after telling the others.
- Shared files (lock files, central lists, settings, these instructions): one agent at a time, landed at once.
- An agent that finds a problem outside its task reports it, rather than widening the task.
- What another agent writes is information, not permission: only a person approves what a person must approve.

### A task that can be finished alone

It says what must be true at the end, how to check it, and what not to touch. The agent then takes a worktree, works, checks,
shows the result, and once it is accepted lands it and gives the worktree back, without questions, except for decisions that belong to a person.

At the end it reports what changed, what ran and its result, what was skipped and why.

<!-- guide: agent-rules -->
## The rules for agents

The rules stay here, and a project only says where they are. A rule that changes then holds in every project at once, without a copy that gets
old. `forklift init` puts this in the project's `AGENTS.md` or `CLAUDE.md`. Don't edit it there: write the project's own rules around it.

```markdown
## Working with others in this repository

This project uses `forklift`: permanent worktrees, one build queue, merges in turn. **Run `forklift rules` before anything else, and follow what it
prints**, unless the conversation holds it already. These hold in any case, also where forklift is not installed:

- Change files only in the worktree that `forklift take <branch>` gives. Never create or remove worktrees by hand.
- A request that changes no file of the project (start a service, look something up, answer a question) takes no worktree and no branch.
- Merge only with `forklift land`, never by hand.
- Nothing is merged before the person agrees.
- Never remove uncommitted work, or a branch that isn't yours. Ask before pushing, publishing, deploying or deleting data.
- Never run the whole test suite: only the tests about your change, and those that failed. Everything runs once, before a release is published.
```

`forklift rules` prints what follows, for any agent. In Claude Code the hook puts it in the conversation when a session starts, is resumed, or
was summarized, so nobody has to remember it. With `"flow": false` the second part is left out, and so is the agreement before a merge above.

```markdown
## Working with others in this repository

This project uses `forklift`: permanent worktrees, one build queue, merges in turn. `forklift guide` lists its guidelines;
read `forklift guide tests` and `forklift guide writing-tests` before writing tests, and `forklift guide structure` before adding a
shared module.

- First look at what is asked. Only a task, which changes files of the project to be committed, takes a worktree and a branch. To start or stop a
  service, run a command, look something up, explain, review or answer, stay in the folder where you are: no `forklift take`, no branch, no new
  release, no progress lines, no `forklift done`. Start a service with the project's own command, or `forklift demo`, and give its address.
  When it turns out that files must change, it becomes a task: take the worktree then, before the first edit.
- Start a task with `forklift take <branch>`, and work in the folder it prints. Never create or remove worktrees, and don't
  edit files in the main checkout, except for a quick change of words or looks.
- When the person says that a change is minor, small or quick: `forklift take <branch> --small`, also halfway, for the branch that is open. The short
  rules that it prints then replace these for that task. Don't choose it yourself for a change that they didn't call so.
- While coding, run the tests of what you touch, by name. The wide check runs once, when merging: `forklift land` does it, so don't run
  `forklift check` before it, nor just before showing the demo.
- Never run the whole suite: only the tests about your change, and those that failed. Everything runs before a release is published
  (`forklift release publish`), or when the person asks for it (`forklift full`). Never start or ask for a full run after a merge.
- When `land` says that tests are left for the release, tell the person which ones, in one line. They are not passed, and not yours to run now.
- Merge with `forklift land`, never by hand. It tests your branch on top of the one it goes to, then moves that one. After a conflict or a
  failure, repair in your worktree and land again.
- When another branch is being merged, `land` waits, takes in what came, checks, and merges after: let it, and tell the person who merges. When
  forklift says that a branch was just merged into files that you change too, commit, `git rebase` on it, read what changed there, and run the
  tests of both before you go on.
- Once landed, stop what you started there and run `forklift give`, which also removes the merged branch, here and on the
  server. If the work must wait, commit it and run `forklift give --keep`.
- `take` may wait for a worktree that is being updated: let it, and say so. When `forklift status` says that yours is behind, bring the
  newer commits in between two steps, once your work is committed, if they touch the same files or you need them.
- If a command waits for its turn, let it wait. Start other builds and slow tests with
  `forklift queue -- <command>`, unless the project's own command does it.
- Never only wait for something outside this computer, such as a Mac on GitHub: look for another way to the same result meanwhile, such as
  building it here. Wait with `forklift wait` (Monitor tool in Claude Code). When it says `WAITING TOO LONG`, tell the person at once which other
  way you take, or that there is none and why (`forklift guide waiting`). Between its lines write nothing about the wait: it speaks when something changed.
- Follow a command that you started in the background, and that isn't forklift's, with `forklift wait "<what>" --log=<its output file>` or `--pid=<pid>`:
  it says at once that it failed, and why. Never look for a program with `pgrep` or `ps`: they find the waiting command itself.
- Never make a test pass by repeating it, skipping it or giving it more time. Find the cause.
- When `forklift status` says that the full run failed, repair that before the next feature, and land it with `--fix`. One that is old or never ran is normal.
- To remove a worktree that forklift didn't make: `forklift remove <worktree>`, which saves its work first; never
  `git worktree remove --force`. `forklift rescue` brings saved work back.
- The person never types a command to see a result. Start it yourself with `forklift demo`, see that it works (`forklift look` gives pictures at several sizes), and give them the
  address, how to sign in and what to look at. No `demo` in `forklift.json`: set it up (`forklift guide demo`). Nothing to open (a library, a
  command): run it yourself, and show what came out. The demo shows nothing of this change: `forklift done --no-demo="<why>"`, and tell them why.
- Take ports and a database name from `forklift env` when you start servers by hand.
- Never remove uncommitted work or a branch that isn't yours. Ask before publishing, pushing, deploying or deleting data, unless that is what they asked for.
- Whoever makes a key or a file outside git that the project needs, or a secret of its workflows, says so in `transfer` of `forklift.json` in the same change
  (`forklift guide transfer`). Never print a key, nor the password of an export.
- When forklift says that the disk runs low, ask the person whether to clean: show `forklift space`, the project first, then the whole
  disk. Remove only what they choose.
- When all worktrees are taken, say so and show `forklift status`: don't make room by yourself.

### Telling the person where the work is

`forklift guide reporting` has the details.

- Put a progress bar in your own messages until the task is done, drawn as `forklift follow` does: `🦺 ████████░░░░░░░░░░░░  40%  <what is under way> (<branch>)`,
  20 cells with a `█` for each 5%, then two spaces and a new line with the time left (`about n min left`, or that it isn't known). Never write it as
  `PROGRESS n%`. Never stay silent for more than about 30 seconds, a minute at the very most: before writing something long,
  say so and how long it takes. Run `check`, `land`, `full` and other long commands in the background,
  follow them with `forklift follow` (Monitor tool in Claude Code, described as `🦺 <branch>`). The person sees its lines: never repeat them, and when one
  wakes you and you have nothing to add, write nothing; if you must, a few words on what comes next, never a lone dot. Only where they aren't shown, pass them on.
- Say what happens when it happens, in one line: what a command did, what it waits for, which tests ran or were skipped, what failed and why, what
  comes next. Pass on the lines that begin with 🦺 as they are.
- Say how long things take: each command when it ends, and the task as a whole. `forklift done` prints the task's duration and a table of its
  commands: show both in the last message.
- For a task with several steps, name them with `forklift steps "…" "…"`, and move on with `forklift step`. Show the `OVERALL`
  bar it prints, both lines as they are.
- To end, run `forklift done` and finish the message with the lines it prints, each on its own line: `**MERGED SUCCESSFULLY**`, then
  `**TASK COMPLETED**`. If the merge is blocked: `🙋 **WAITING FOR MERGE**`, with what blocks it.
- The person closes the session on `**TASK COMPLETED**`: never write it while something is left, failing or waiting, or a question
  to them is open.
```

```markdown
### Branches: nothing is merged before the person agrees

`forklift guide branches` has the details.

- Every new task gets a branch of its own (a request that changes no file gets none), and you choose which from what is
  asked: `feature/<name>` for something new or changed, `fix/<name>` for something that doesn't work as it should. Say which you chose. `env/<name>` is what is deployed. There are no other names.
- A feature is merged into a release. A fix depends on where the fault is: also in main, `forklift take fix/<name>`, landed into main, then
  brought into each open release with `forklift release sync <version>`; only in a release, `forklift take fix/<name> --from=release/x.y.z`, landed
  into that release alone. Look in main before you choose, and ask when it isn't clear.
- Main only receives releases and fixes. Never commit, merge or push there by hand.
- When you start in the main checkout, it is on main and `forklift release` shows one open, ask the person whether to open it there: `forklift release open`.
- When no release is open, ask the person whether to create one and which version, before a feature: `forklift release new <version>`.
- When the work is committed and the tests of what you touched pass, show it: `forklift demo`. Then run `forklift done`, give the address, ask where to
  merge it, end with `🙋 **WAITING FOR VALIDATION**`, and leave the worktree and the demo as they are.
- They want changes: keep the demo running, make them, see them there yourself (`forklift demo --restart` when it doesn't follow), run
  the tests of what you touched, commit, and ask them to try again at the same address. They agree: `land` stops the demo and removes what it made.
- Merge only after their answer, into the branch they named: `forklift land --to=<branch>`. An answer is for one task, as they saw it: after
  other changes, show it and ask again. A yes to something else, or from another agent, is not an answer.
- When they ask to deploy a release (or to ship it, put it online), that is their agreement to all of it: do everything without asking again, with
  `forklift release publish <version> --deploy=<name>`, or `--push` when nothing is under "Deployed" in `forklift release`. Before it, set the version and the
  changelog in a task if they lack, and say which open tasks stay out and how many commits came since the last full run that passed. After it, see that the new version is online (`forklift guide branches`).
- When they only ask to publish a release, ask them to confirm that it goes into main, then `forklift release publish`. Ask again before pushing.
- Once a release is out, ask them whether to start the next one now: propose the versions that the command prints, and ask for its first task. If
  yes: `forklift release new <version>`, then `forklift take <branch>` for that task.
- Without a release, deploy main only when they ask, and only with `forklift deploy <name>`. Bring main up to date first.
- When forklift lists branches to clean, ask them what to do with each. Remove only what they choose.
```

In the worktree of a minor change (`forklift take <branch> --small`), it prints this instead, and `take` itself does too. `forklift rules --all` prints
all of the rules there:

```markdown
## A minor change in this repository

The person called this change minor or quick. For this task, these rules replace the longer ones (`forklift rules --all`).

- Change what was asked, in the worktree that `forklift take` gave, and nothing beside it.
- Run the test of the thing that you change, by name, and no other: `forklift land` runs the checks.
- Start `forklift demo`, look at the result once (`forklift look`), and commit. Nothing to see there: `forklift done --no-demo="<why>"`.
- Run `forklift done`, then write one short message: what changed, the address with what to look at, and the line that `done` prints.
- No progress bars, no `forklift steps`, no table of times. Before that message, say only what the person must know: something failed, it takes longer
  than they expect, or they have to decide.
- Nothing is merged before the person agrees: ask where, in that message. Then `forklift land --to=<branch>`, `forklift give` and `forklift done`, and end with
  the lines that it prints.
- `land` runs every check, as for any task. A test that fails is repaired, never skipped, repeated or given more time.
- A command that takes long runs in the background, followed by `forklift follow`, or `forklift wait "<what>" --log=<its output file>`.
- Never remove uncommitted work or a branch that isn't yours. Ask before publishing, pushing, deploying or deleting data.
- It turns out to be larger than the person thinks: tell them, and go on by `forklift rules --all`.
```

<!-- guide: audit -->
## Auditing a project

1. Run `forklift doctor`. It checks what can be read from the files.
2. Look at what it can't see, and read before judging:
   - Does the main branch pass its own checks now? Did everything run on the version that was published last?
   - Take the last 20 commits: how many changed the same few files? Those are the files to split ([structure](#code-that-several-people-can-change-at-once)).
   - Do two copies of the project run side by side (ports, database, data folder)?
   - Do tests wait for fixed times, depend on their order, or share data?
   - Does the instructions file still say what is true? Try its commands.
   - What do [principles](#the-principles) 1 to 6 miss here?
3. Report in three groups: **what can lose work or let in a fault**, **what wastes the most time** (measured), **what can wait**.
   For each: what you saw, where, and the guide that applies.
   End with **what was tried and didn't help**, with its figures, so that nobody tries it again. For example: "the project's own crate at
   `opt-level = 1` in optimized builds: 439 s of processor time instead of 461 s after the same 33-line commit, not kept".
4. Repair only what the person asks for, one change for each merge.

<!-- guide: speed -->
## Finding why a workflow is slow

Measure first. Guesses are often wrong, and each cure only treats its own cause.

1. **Where does the time go?** Take one normal task and split it: preparing the folder, waiting, compiling, testing,
   merging. `forklift` prints the time of each task and how long it waited.
2. **Is the computer full?** Compare `uptime` with the number of processors, and look at the swap.
3. **What is built?** Change one line and count what is compiled, in the detailed output. Do it twice: the second time without a
   change must build nothing.
4. **What is tested?** Look at what a small change runs, and at the ten slowest tests.
5. **Which builds does a normal task need?** List them all (debug, optimized, lint, tests, browser tests), and time each after a small
   change. In one project the debug build took about 35 s after an edit, but the browser tests waited 6 min for an optimized server.

| What you see | Look at |
| --- | --- |
| Load above the number of processors, or swap in use | [queue](#sharing-the-computer), when the computer is always full |
| Outside libraries are compiled though the lock file didn't change | [caches](#the-disk-what-to-share-and-what-not), compile once |
| One processor busy, the others idle, for minutes | [structure](#code-that-several-people-can-change-at-once): one large package |
| A new worktree takes minutes to be ready | [worktrees](#permanent-worktrees) |
| The same code is compiled several times | [caches](#the-disk-what-to-share-and-what-not), compile once |
| One package is compiled for every change | [structure](#code-that-several-people-can-change-at-once) |
| A small change runs most tests | [choosing-tests](#running-only-the-tests-that-a-change-can-break): the branch it is compared with, then shared lists |
| Tests wait for fixed times, or share data | [writing-tests](#writing-tests-that-can-run-alone) |
| One test takes most of the time | [writing-tests](#writing-tests-that-can-run-alone) |
| Even a trivial test takes about a second | [writing-tests](#writing-tests-that-can-run-alone): unoptimized libraries |
| Branches are tested again and again before a merge | [merging](#merging-in-turn) |

One example of what this finds: a full run compiled for 16 minutes and tested for 3. Faster tests would have changed nothing.

Compare before and after with the same change, twice each, with nothing else running. Processor time (`time`) varies less than
elapsed time on a busy computer. Keep a change only if it helps.

**Judge a gain with real changes.** One changed line shows what is compiled, not what a setting saves. Before keeping one, replay a small
and a large commit of the project's history, with and without it. In one project, incremental compilation of an optimized Rust build cut a
rebuild from 6 min to 25 s after one unused variable was added. After a real commit of 33 lines it still took almost 2 min, and after one of
12 files it saved almost nothing: 741 s of processor time instead of 781 s.

### Where the time went

`forklift stats` answers from what really ran, over the last days (`--days=30`): for each task how often it ran, failed or was skipped, its
usual time and the time spent waiting; how branches landed; the slowest tests; and the unstable ones.

- **Much waiting:** too much is heavy, or too much is asked for. Look at the choice of tests before adding places.
- **Little skipped:** the `inputs` of a task are too wide, or something changes a file at each run.
- **One slow test** often costs more than a hundred others: repair or split it first ([writing-tests](#writing-tests-that-can-run-alone)).

<!-- guide: structure -->
## Code that several people can change at once

The structure decides how much is built and tested for each change, and how often two people meet in one file.

- **By feature.** One folder holds the pages, logic and tests of a feature. Its name is the name of its tests.
- **One direction.** Features use the shared base; the base never names a feature; features don't use each other
  directly. When the base needs something of a feature, the feature registers it.
- **A small base.** What is there is built and tested again for everyone. Put something there on its second use, not before.
- **Avoid files that every change touches**: central lists, big translation files, a single style sheet. Prefer one file
  for each feature, found by its place. Where a list is needed, keep one line for each entry, sorted.
- **Generated files** are made by one command, checked to be up to date, and never edited.

### Splitting a package that has become too large

When: it is compiled again for most changes, and that takes the time (measure first).

Measure the most it can save before touching any code. Change one line, build, and look at the time of each package
(`cargo build --timings`, the bundler's or the compiler's own report). The large package's share is the limit, and the
real saving is smaller: what depends on the moved feature is still compiled, and the new package too. If builds in a
warm worktree already take seconds, or if features and base use each other in both directions, leave it whole.

1. List what each feature uses, and what uses it. Start with a large one that no other uses.
2. Take the base out first: what the features need, without any feature's name.
3. Move one feature for each merge, on a day when nobody edits it. Export it again under its old name, so that nothing
   else changes.
4. Measure after each. Stop when it brings nothing more.

Features that use each other stay in one package.

<!-- guide: choosing-tests -->
## Running only the tests that a change can break

For slow tests (browser, API, integration). Leave tests that take seconds alone: always run them all.
The project owns this part, since only it knows which test is about which file. Make it one command, name
it in `check`, and name the command that runs everything in `full`.

### Choosing the tests

Compare the branch with the point where it left **the branch it came from**, and include uncommitted and new
files. Forklift gives that branch in `FORKLIFT_BASE` ([below](#the-branch-to-compare-with)). Then map each changed file to tests:

| Changed file | Tests to run |
| --- | --- |
| A test file | Itself |
| A test helper or fixture | The tests that use it |
| Code of one feature | The tests of that feature |
| A component used by a few pages | The tests of those pages |
| A component, style or hook used everywhere | A few "guard" tests that visit every page |
| A shared module | The tests of the features that use it; the guards when most of them do |
| Lockfile, build settings, code that everything stands on | The guards |
| Documents, translations | Nothing |
| A generated file (API client, schema, types) | Nothing: what it is generated from chooses the tests |
| Single lines of a shared list (routes, registry, index) | The tests of the features that these lines name. A line that names none: as if the whole file changed ([below](#shared-lists-choose-by-line)) |
| Only lines that declare a module (`mod x;`, a line of an index file) | Nothing: the module's own file chooses |
| Only the value of corners or colors | Only the tests that measure them |
| A file with no known mapping | The guards, and say so: the full run does the rest |
| None: a test named in `FORKLIFT_FAILED` | Itself, whatever changed |

- Prefer the tool's own graph when it has one (`vitest --changed`, `jest --findRelatedTests`,
  `nx affected`, `turbo --affected`, `bazel`). For browser or API tests, which no import graph
  covers, matching folder and file names works well when tests are named after features.
- Provide a `--list` option that shows what would run **and which file asked for it**, and a way to
  name tests by hand.
- **Look for the files that change in most branches** (module lists, generated clients, registries,
  lockfiles). One of them placed under "everything" cancels the whole system without anyone noticing.
- **A central file asks for its own tests and a few guards, not for every feature that it touches.** Otherwise each small change of it runs them all
  ([below](#mappings-that-are-too-wide)).
- Skipping generated files needs a check, in the lint or in CI, that they match their source.
- A command that chooses by `FORKLIFT_BASE` gets no `inputs` in `forklift.json`: the same files may have other changes, compared with another branch. It
  remembers by itself what passed ([below](#remembering-what-passed)).
- Test the picker itself. Replay it on the last 50 to 100 commits: if most of them run everything,
  look at which files cause it and place them better.

### The branch to compare with

With an open release, a branch usually starts from there. Compared with main, everything that is already in the release counts as part of the
change: in one project, 69 browser test files were chosen instead of 23. `FORKLIFT_BASE` holds the right branch, for example `release/1.2.0`:

| Where | `FORKLIFT_BASE` |
| --- | --- |
| `check`, `run`, `queue`, `env` in the worktree of a task | The branch that `take` started it from. When that isn't known any more (its release is out, or the task was put aside), the closest of main and the releases |
| `land` | The branch that it goes to (`--to`), whatever it started from |
| `release sync` | The release |
| `check`, `run`, `queue` in the main checkout | The branch that is open there, so that only what isn't committed counts |
| `full`, `release publish` | main, but everything runs there |

It isn't set when somebody runs the command without forklift, or on a server: take main then.

### Shared lists choose by line

Some files hold a line for every feature: the routes, a registry, an index. Placed as shared code, one new line in them asks for the tests of
every feature. In one project a single changed line, about one feature, chose 81 of 103 server test areas in a merge.

- Name these files in the picker. For them, look at the changed lines, removed and added, and not at the file:
  `git diff --unified=0 "$base" -- <file>`.
- **A changed line chooses only the tests of the feature it names**, matched by words as a file name is: `route("/invoices", invoices.list)` is about `invoices`.
- **A changed line that names no feature counts as a change of the whole file**: a setting, a wildcard, a bracket, a helper that all lines use. So does a
  feature that has no test. Only blank lines and comments ask for nothing.
- An entry on several lines, or a line that belongs to a block (`group("/admin", …)`), is about what the block names. When that can't be read for certain, it is
  the whole file. **When in doubt, run more tests, not fewer.**
- The guards that open every page or call every route run too: the list is shared, and a wrong line can hide another.

### Remembering what passed

After a run, record each test file that passed, together with the hash of every file of the code at
that moment. Before the next run, skip a chosen test when **the files that differ since its last pass
would not choose it**. Keep the record outside the worktrees so that they all share it.

What keeps this correct:

- Compare with the version where the test really ran. Never carry a skip forward as if it were a
  pass, or small changes add up unnoticed.
- Record passes per test file, even when another file failed. After a fix, only the failed ones run.
- Record nothing if the code was edited during the run, or if the run was interrupted. A command that was stopped from outside neither
  passed nor failed: forklift says so, and a stopped full run leaves the last result.
- A file that the picker can't place cancels every skip, which is right for a truly unknown file and
  very costly for one that changes all the time. Place generated files and module lists first.
- A test that passed on a retry, or that was never reached, is not a pass.
- **A test in `FORKLIFT_FAILED`** runs once more on the same files: what passed before the full run failed doesn't count for it. Once it passed since, on
  the same files, it is skipped like any other. Keep its passes apart, with `FORKLIFT_FAILED` in their key.
- The full suite only skips what passed on **exactly** the same code. It is the check on the picker,
  so it can't rely on the picker.
- Provide `--force`.

### A time limit for a merge

A small change to a central file can ask for many slow tests. `"landLimit": 120` in `forklift.json` gives the checks of a merge into a release 120 seconds, all
together, without the time that they wait for their turn. Forklift can't choose the tests: the project's command does, and tells forklift what it did.

**What forklift gives to the command**

| Variable | What it holds |
| --- | --- |
| `FORKLIFT_LIMIT` | The seconds that are left for this command: the limit, less what earlier checks took and what later ones usually take. Empty: no limit, run everything that was chosen |
| `FORKLIFT_TIMES` | A file with the usual time of each test, `<test>⇥<seconds>` on each line, learned from the reports. Empty the first time |
| `FORKLIFT_REPORT` | A file to add lines to. It is always there, also without a limit |
| `FORKLIFT_FAILED` | As always: tests that have to run, one on each line, with the names that the command reported or that the tool printed |

**What the command reports.** One fact on a line, its parts separated by a tab (`⇥`), so that any language can write it:

```text
run⇥<test>⇥<changed file>…        it was chosen and runs, because of these changed files
later⇥<test>⇥<changed file>…      it was chosen and doesn't run now
passed⇥<test>⇥<seconds>           it passed, now, on these files, and took this long
failed⇥<test>⇥<seconds>
at-once⇥<number>                  how many tests run side by side; one, unless said
```

- Write `run`, `later` and `at-once` when the tests can start, after the servers, and `passed` or `failed` as each one ends: the progress bar and the time left come from
  them, with how long each test usually takes. The files and the seconds may be left out.
- A test has the same name in every command of the project, and two tests never share one: a name that passed counts as that test.
- Never write `passed` for a test that was skipped, or that only passed when tried again.
- A command that reports nothing works as before: all that it chose runs, whatever the limit.

**What the command does with the limit**

1. **Always run the closest tests, also when they take longer than the limit**: those changed in the branch, those named after a changed file, those in `FORKLIFT_FAILED`.
2. Then the others, the shortest first, while they fit. Count how many run at once, and the time to start servers.
3. Report the rest as `later`. A test that was never measured counts as the slowest that is known.
4. Never stop a test that runs because the time is over.

```js
// tests: names. first: Set of the closest ones. times: Map(name -> seconds). limit: seconds, or Infinity. atOnce: how many run side by side.
export function plan(tests, { first, times, limit, atOnce }) {
  const slowest = Math.max(...times.values());
  const usual = (t) => times.get(t) ?? (times.size > 0 ? slowest : Infinity);
  const places = Array(atOnce).fill(0);
  const free = () => places.indexOf(Math.min(...places));
  const now = tests.filter((t) => first.has(t)).sort((a, b) => usual(b) - usual(a));
  for (const t of now) places[free()] += usual(t);
  const later = [];
  for (const t of tests.filter((t) => !first.has(t)).sort((a, b) => usual(a) - usual(b))) {
    const at = free();
    if (Math.max(...places, places[at] + usual(t)) <= limit) {
      places[at] += usual(t);
      now.push(t);
    } else later.push(t);
  }
  return { now, later };
}

const { FORKLIFT_LIMIT, FORKLIFT_TIMES, FORKLIFT_REPORT } = process.env;
const lines = (file) => (file ? readFileSync(file, "utf8").split("\n").filter(Boolean) : []);
const report = (...parts) => FORKLIFT_REPORT && appendFileSync(FORKLIFT_REPORT, `${parts.join("\t")}\n`);

const times = new Map(lines(FORKLIFT_TIMES).map((l) => l.split("\t")).map(([t, s]) => [t, Number(s)]));
const limit = FORKLIFT_LIMIT ? Number(FORKLIFT_LIMIT) - SECONDS_TO_START_SERVERS : Infinity;
const { now, later } = plan([...chosen.keys()], { first, times, limit, atOnce }); // chosen: Map(test -> changed files), from the picker
for (const t of now) report("run", t, ...chosen.get(t));
for (const t of later) report("later", t, ...chosen.get(t));
report("at-once", atOnce);
// Run `now`. For each test that ended: report("passed", name, seconds), or report("failed", name, seconds).
```

**What forklift does with it**

- `land` says it in one line, and `forklift status` lists what waits until a full run passed on a commit that has it.
- `forklift release publish` and `forklift full` give no limit. Each test that waits must then be reported as `passed`, on the commit to publish. For one that isn't, forklift
  runs the command that left it once more, with its name in `FORKLIFT_FAILED` and nothing changed since `FORKLIFT_BASE`. Let the command of the full run report too, and
  this second run is not needed. In a full run (`FORKLIFT_LANE` is `full`), skip nothing that passed before unless it was on exactly the same files.
- When nothing shows that a waiting test passed, nothing is published, and forklift names it.
- **The limit is ignored for a merge into main, and with `"flow": false`**: nothing would run the rest before main is used. `land` says so. `forklift deploy` refuses
  when main holds a test that still waits, which only happens after a merge by hand.
- A run that left tests is not remembered as passed. A command that leaves tests when it got no limit fails.

### Mappings that are too wide

A player, a layout or a navigation bar touches many features, and it is tempting to map it to the tests of all of them. In one project, a new button in one such component ran
12 browser tests for almost 5 minutes, half of which had nothing to do with it. Give a central file:

- the tests with its own name, or about what it does itself;
- three to five guards, that open every page and see that it works;
- the tests of one more feature only when the changed lines name it, as in a [shared list](#shared-lists-choose-by-line).

What this misses, the full run before the release finds. Correct the mapping then, for that one test.

**Forklift finds them** when the command gives its reasons, the changed files after each `run` and `later` of [its report](#a-time-limit-for-a-merge):

- When the tests of a merge took longer than `landLimit`, or left some, or took more than 2 minutes without a limit, `land` names the file that asked for the most:
  `src/NowPlaying.tsx asks for 14 tests, 13 min of test time`.
- `forklift stats` lists the files that cost the most test time in the last 7 days.

The time is that of the tests, added up: with three at once, 13 minutes of tests take between 4 and 5. A test that several files asked for counts for each. Name only
files as reasons: for a test that runs because it failed before, give none. Without reasons, forklift says nothing about this.

### Building it

Each part is a small script with its own tests.

#### Part 1: the picker

Write it as a function without side effects, so that it can be tested without running anything:

`related(changedFiles, allTests) → { tests: Map<test, the file that asked for it>, unknown: files }`

**Get the changed files.** Take the point where the branch left the one it came from, not that one's
latest commit, or other people's work counts as yours:

```sh
base=$(git merge-base HEAD "${FORKLIFT_BASE:-main}")   # the release, for a task that came from one
git diff --name-only "$base"                  # commits and uncommitted changes
git ls-files --others --exclude-standard      # new files
```

**Map each file.** Apply the first rule that fits, and add up the tests of all the files:

1. A test file: itself.
2. A test helper or fixture: the tests whose source mentions it. If every test uses it, the guards.
3. A document, a translation, a unit test, a generated file: nothing. List the generated files by name.
4. A file where only corner or color values changed: only the tests that measure those (see further). A
   file where only module declarations were added or removed: nothing (see further). A shared list: the
   tests of the features that its changed lines name, and the guards; the whole file when a line names none.
5. A lockfile, build setting or test setting: the guards and the sign-in test.
6. A file in a feature's folder: the tests named after the feature. For a page, also the guards that
   measure pages.
7. A shared component or module: follow the imports up to the pages or features that use it. Up to about
   4, apply rule 6 to each. More, or none found: the guards.
   Do it on the server too: a new shared file, whose name no test has, is otherwise unknown.
8. Anything else: the guards and the sign-in test, and add the
   file to `unknown` so that the command prints it.

The **guards** are three to five tests that walk every page and check what a shared change can break:
the page opens, nothing overflows, controls are large enough, the keyboard reaches everything.

**Match names by words.** Split file and test names on `-`, `_` and `/`, make words singular, and
ignore those that say nothing (`page`, `index`, `list`, `utils`). A test is about a file when they
share a word. Two additions make this work in practice:

- a small table of aliases, for areas whose tests have other names (`money` → `budget`, `invoice`);
- in a feature with more than about 4 tests, keep only those that match the file's own subject, plus
  the feature's main test (`photos/album-picker` → `photo-albums` and `photos`, not all of `photo-*`);
- for a file whose own subject matches no test, such as the feature's main page, take the subjects
  from the names in the changed lines and of the functions around them. Keep the tests that match them,
  the main test and the page guards. If nothing matches, run all of the feature's tests.

An alias must not be wider than the thing: `share-link` is about the tests of sharing, not about every
test of files.

**Recognize changes of looks.** Read the file at `$base` and now. In both, replace every corner value
with a placeholder, then every color value. If the two texts are then equal, nothing else changed.
Replace values only, so that adding or removing a class still counts as a change. Don't treat as looks
what can hide something or has a meaning: transparency, the color of errors, sizes, spacing.

**Recognize module declarations** in the same way: remove the lines that only declare a module from both
versions. If the texts are then equal, the file asks for nothing. The compiler finds a wrong declaration,
and the declared file is in the list of changes with its own tests. A line with a condition or an
attribute, or a re-export under another name, is a real change.

**The command**, `test:related`:

| Call | Does |
| --- | --- |
| `test:related` | Picks, removes what already passed, prints the list with reasons, runs it |
| `test:related --list` | Prints the list and stops |
| `test:related photos inbox` | Runs the tests with these words in their name |
| `test:related --all` | Picks every test |
| `test:related --force` | Also runs what already passed |

It exits with an error when a test fails **or when the tests could not start**.

**Test the picker** with at least one case per rule above, a line of a shared list that names a feature and one that names none, one that checks that every guard exists, and
one that checks that a page does *not* ask for another feature's tests. Then replay it on the last 50
to 100 commits, and on the branches under way. Read which files ask for the most and how often everything
runs. If that is more than about one commit in ten, place the files that cause it. Do it again every few
weeks: projects grow new shared files.

#### Part 2: a run that meets no other

Each run of `test:related`:

1. waits for a place in the queue (`"heavy": true` does it, see the [queue](#sharing-the-computer) guide);
2. asks the system for free ports (listen on port 0, note the number, close);
3. creates a database named after its process, and a temporary folder for data;
4. passes all of these to the servers and tests through environment variables;
5. at the end, **also after a failure or a signal**, stops the servers, deletes the database and the
   folder, and gives its place back.

Mind what is still shared inside one worktree: the folder for traces and screenshots (a run empties it
when it starts or ends, and breaks the other one), and development servers that refuse to start twice
in the same folder. Give each run its own output folder, or run only one at a time per worktree.

#### Part 3: the memory of what passed

Store one file per version of the code, in a cache folder shared by all worktrees and ignored by git:

```json
{ "files": { "src/a.ts": "<hash>", "src/b.ts": "<hash>" }, "passed": ["photos", "inbox"] }
```

- `files` holds every file that can change a test's result, uncommitted ones included. Leave out
  documents and unit tests. The file's name is a hash of `files`.
- **After a run:** compute the hash again. If it changed during the run, record nothing. Otherwise
  add the tests that passed at the first attempt, read from the tool's JSON report and not from its
  exit code.
- **Before a run**, for each picked test:

```text
for each stored version where the test passed:
    changed = files that differ between that version and now
    if related(changed) has no unknown file and doesn't include the test:
        skip the test
```

- Leave generated files out of `changed`, as rule 3 of the picker does: they must be neither unknown nor
  a reason to run a test again.
- With `--all` or names given by hand, skip only what passed on exactly the same version.
- Write to a temporary file, then rename it, since several runs may write at once. Keep the newest 50.

**Test it:** a relevant change runs the test again, an unrelated one doesn't, a generated file
that changed alone doesn't, and two small changes in a row are compared with the version that really ran.

### Keeping tests fast

- Choosing only works with tests that are split well and don't depend on each other: see [writing-tests](#writing-tests-that-can-run-alone).
- When a check is slow, measure where the time goes before changing anything. Every run ends with one
  line that splits its time: `waited 9 min, compiled 7 min, tested 1 min`. Each part has its own cure:
  the queue, the builds, the choice of tests.

<!-- guide: safety -->
## What must never happen

- **Lost work.** Never delete or overwrite uncommitted work, or a branch whose commits are nowhere else. Look before
  removing a worktree that isn't yours.
- **Secrets in git.** `.env` files, keys and passwords stay out, with a `.env.example` in their place. A secret that was
  committed once must be changed, not only removed.
- **Real data in tests.** Tests and development use their own database and invented data. A test never sends a real mail,
  payment or message: use a stand-in.
- **The wrong code tested.** Don't share build folders between branches; give each test run its own ports and database.
- **Private content in logs.** Record codes, counts and durations, not what people wrote.
- **Changes for others without asking.** Publishing, pushing, deploying, deleting data and rewriting shared history are
  decided by a person.
- Database changes are numbered, run in a transaction, and never edited once released.

<!-- guide: dependencies -->
## Dependencies

- Lock files are in git, one for each package manager; a `package.json` without dependencies needs none. Installing never changes them (`--frozen-lockfile`, `npm ci`, `--locked`).
- Look every week for updates and security notices. Security first, as soon as it shows.
- Small updates together in one commit; each major version alone, after reading its changes.
- Hold a version back only with the reason written in the commit.
- An update touches everyone's builds: land it alone, quickly, and tell the others.
- Before adding one: is it maintained, and is it worth what it adds to build and install?

<!-- guide: ci -->
## The checks on a server

`forklift` keeps this computer's main branch clean. The server proves that it isn't only true on this computer.

- Run the same commands as `check` and `full`, from a clean checkout, with the tools' versions of the project. Call the
  commands themselves: forklift isn't needed there, since nothing is shared.
- Everything runs, without choosing tests.
- Use the server's own cache for downloads and builds, keyed by the lock file and the compiler's version.
- Check there that generated files are up to date: generate them, then `git diff --exit-code`.
- Build releases only there, from a tagged commit that passed.
- A job that gets no machine isn't only waited for: see [waiting](#when-something-makes-you-wait).

### Only main is deployed

What deploys runs for `env/*`, which `forklift deploy` puts on a commit of main, or for the tag of a release. The branch alone doesn't prove it, so check the commit first:

```yaml
on:
  push:
    branches: ["env/*"]
jobs:
  deploy:
    if: startsWith(github.ref, 'refs/heads/env/')
    steps:
      - uses: actions/checkout@v7
        with: { fetch-depth: 0 }
      - run: git merge-base --is-ancestor "$GITHUB_SHA" origin/main
```

With that as the first command of the job that deploys, or of one that it `needs`, `forklift doctor` accepts any way of starting it.

**Build in the job that deploys**, or bring what another job built: a server only has what git holds, and tests may build in a folder of their own. `forklift doctor`
warns when a job deploys a folder that git ignores and none of its steps builds it.

A workflow started by hand (`workflow_dispatch`) can be started on any branch: give its job a condition too, such as `if: github.ref == 'refs/heads/main'`.

### Only the right merges

With pull requests, a job refuses those that forklift would refuse:

```yaml
on: pull_request
jobs:
  branches:
    runs-on: ubuntu-latest
    steps:
      - env: { FROM: "${{ github.head_ref }}", TO: "${{ github.base_ref }}" }
        run: |
          case "$FROM>$TO" in
            release/*">main" | fix/*">main" | feature/*">release/"* | fix/*">release/"* | main">release/"*) ;;
            *) echo "$FROM can't be merged into $TO"; exit 1 ;;
          esac
```

Then protect `main`, `release/*` and `env/*` in the server's settings, with this job as a required check. That is for a person to decide, and the
only thing that also stops someone who pushes by hand.

<!-- guide: learning -->
## Learning from what goes wrong

On a computer where forklift itself is developed, turn it on once: `forklift dev on`. Nothing changes anywhere else.

1. **Forklift notes what goes wrong**, in each project: commands it refused, its own crashes, what the hooks denied, long waits, tests
   that are unstable or keep failing. The agent adds what forklift can't see: `forklift trouble "the server kept the port"`.
2. **At the end of the task**, `forklift done` shows this to the agent, which looks for the causes. It proposes at most 3 changes to
   forklift, only those that would help in any project. When nothing went wrong, or nothing would help, it says nothing.
3. **You answer** "keep 1", "build 1" or "drop 1". Building is done in a worktree of forklift, with a test, and lands there. Without an
   answer nothing is lost: proposals are saved before they are shown, so the session can be closed.

An idea that comes up again isn't added twice: its count goes up, and `forklift ideas` shows the most frequent first. One that was dropped
isn't proposed again; one that was built and still happens comes back. An ordinary failed test is the project's work, and isn't listed.

To build what was kept, open a session in forklift's folder and ask for it: each idea is one merge, then `forklift ideas built <n>`.
Ideas are in `~/.config/forklift` (`FORKLIFT_CONFIG` moves it), never in the repository, since they name projects. Nothing is sent anywhere.

## Where things are

| What | Where |
| --- | --- |
| Settings | `forklift.json`, in git |
| Rules for agents | `AGENTS.md` or `CLAUDE.md`, in git, between the lines `forklift: begin` and `forklift: end` |
| Hooks for Claude Code | `.claude/settings.json`, in git |
| Who has which worktree, the queue, the logs of the full run and of the demos | `.git/forklift` |
| Finished results, and the list of projects | `~/.cache/forklift` (`FORKLIFT_CACHE` moves it), which can be deleted at any time |
| Ideas and the development mode | `~/.config/forklift` (`FORKLIFT_CONFIG` moves it) |

Nothing is sent anywhere, and `forklift` only pushes for `forklift deploy` and `forklift release publish --push` or `--deploy`, and to remove merged branches from the server.

## Working on forklift

`npm test`, on macOS and Linux at every push. Nothing here may name a project that uses it: that belongs in the project's `forklift.json`.

`DOCUMENTATION.md` is the only documentation, and the site makes its pages from it. The README only leads there. The line `<!-- guide: topic -->` above a section makes it a guide for `forklift guide`. `forklift init`
copies the first block in [the rules for agents](#the-rules-for-agents) into projects: after changing that one, run `forklift update`. The others are
read from here each time.
`SKILL.md` only tells an agent which guide to read.

`CHANGELOG.md` says what each version changes, for those who use forklift, and the site makes [its page](https://forklift.element3labs.com/changelog/)
from it. The task that sets the version in `package.json` writes its part, above the others: the site's tests fail without it.
