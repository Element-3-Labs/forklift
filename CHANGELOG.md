# Changelog

What changed in each version of forklift, for those who use it. The newest is first.

## 0.4.1 (2026-12-31)

### Added

- **A command never keeps you waiting in silence.** In Claude Code, one that takes longer than 25 seconds goes on in the background, and the agent tells you how far it is. An agent that ends its turn while something still runs unseen is sent back to follow it.
- **The time left is in every progress line**, with what follows it in the same merge. It comes from the tests that really run, how long each usually takes and how many run at once, when the project's test command reports them. A command that chooses its tests is no longer compared with its last run, which had other ones. When nothing tells the time, or a run has passed its estimate, the line says `time left not known`, and a time alone never brings the bar above 90%.
- **`forklift follow` draws a bar** after its 🦺, with the tests done and the time left below it, and agents no longer answer each of its lines with a lone dot.
- **Progress looks the same everywhere**: `forklift progress`, `steps`, `step`, `status` and `watch`, and what agents write in their messages, have the bar of `forklift follow` instead of `PROGRESS 62%` and `OVERALL 35%`.
- **You choose how long an agent may be silent.** `"progress": 120` in `forklift.json` makes the minute two, for everybody on the project, and `false` turns the limit off. `FORKLIFT_PROGRESS` does it for you alone. Run `forklift update` once after changing it in the project.
- `forklift follow` and `forklift progress` also show a merge or a full run that waits for its turn.
- **Agents that merge at the same time coordinate.** Who waits for its turn hears who merges, since when, and who else waits. Once it has the turn, it hears what came in meanwhile and which files both change, before the checks run on top of that.
- **After a merge, the open tasks that change the same files are told**, so that their agents bring it in and test both before they go on.
- **`forklift follow` never ends without a word.** It waits up to 15 seconds for something to run, then says that nothing does, and what ended last: a merge that was refused, with the reason.
- **`forklift release publish` says when main fails on GitHub**, before its own checks: which workflow, job and step, and how to read the log. A fault that only shows on Linux is then known before the version is out.
- `forklift status` names the branch that is being merged, and those that wait.
- **`FORKLIFT_BASE` holds the branch to compare a change with**, for the project's commands in `check`, `run`, `land` and `queue`: the release for a task that came from one, main for a fix of main, and in `land` the branch it goes to. A command that chooses tests no longer counts what is already in the release.
- The guide on choosing tests says how a shared list, such as the routes, chooses by line: a changed line asks only for the tests of the feature that it names.
- `forklift release publish` says how many commits came since the last full run that passed, and `forklift status` counts them.
- **The agent's commands find forklift, Node, the package manager and the toolchains**, such as `~/.cargo/bin`, from the start of a session, also when Claude Code was started without your shell's profile. They come after the folders that are there. In other tools, `forklift rules` gives the line to run when a program is missing.
- **A command that fails in the background is known within seconds.** `forklift wait "<what>" --log=<its output file>`, or `--pid=<pid>`, ends when the program ends, says whether it passed, and shows its last lines when it didn't. The hooks lead agents there, and `forklift wait` warns about a command with `pgrep` or `ps | grep` that would find itself and never end.
- **`forklift look` takes pictures of the demo** at the sizes of a desktop and of phones, and names the buttons and links that overlap or leave the screen. The project says once, in `"look"` of `"demo"`, which script opens its app, with any browser tool (`forklift guide demo` has one to start from).
- **A merge into a release can have a time limit.** With `"landLimit": 120` in `forklift.json`, the project's test command runs the tests closest to the change, then the others, the shortest first, while they fit. `forklift land` and `forklift status` name those that are left. The release is published only once each of them passed on its exact commit. The command has to take part: `forklift guide choosing-tests` says how. Without the setting nothing changes.
- **forklift names the files that ask for too many tests.** When the tests of a merge take more than 2 minutes, or than the limit, `forklift land` says which changed file asked for the most test time, and `forklift stats` lists those of the last 7 days. The project's test command has to report its reasons (`forklift guide choosing-tests`).
- **A minor change asks for less.** Say that it is minor or quick, also halfway: the agent uses `forklift take <branch> --small`. It then runs the one test that matters, looks at the result once, shows you the demo and writes one short message, without progress bars. `forklift land` checks the same as ever, and still only after you agreed.

### Changed

- **The rules that agents read are a quarter shorter**, so each session starts with fewer tokens. Nothing was given up: what a command prints when it is needed, such as what to clean when the disk is full, is no longer said in advance too. The hook's reminders are shorter as well.
- **A question no longer gets a progress bar.** Outside a worktree, the hook asks the agent for one line. The rules already said so, and the hook asked for a bar all the same.
- **Waiting makes fewer messages.** While nothing changes, `forklift wait` speaks at the start, after a minute, then each time the wait has doubled: 4 lines in 5 minutes instead of about 10. A change, a failure, the end or a wait that takes too long is still said at once. The hook no longer asks the agent for a progress bar meanwhile.
- **The whole suite runs only before a release is published.** `check` and `land` run the tests about the change, and nothing starts or asks for a full run after a merge. `forklift release publish` runs everything on the exact commit, as before, and refuses when something fails. `forklift full` stays, for when you ask for it.
- **The wide check runs once, when merging.** While coding, agents run the tests of what they touch, by name, and no longer run `forklift check` just before they show the demo.
- After a full run that failed, others can land again as soon as the repair landed with `--fix`, without another full run. A full run that is old or missing is no longer a warning in `forklift doctor`.
- `forklift full --due` is gone: it was for a run each day. A project that wants one at fixed times starts `forklift full`, which runs nothing again on the same commit.

**What to do in your project:**

1. Run `forklift update`, commit what it changed, and start new sessions.
2. In the command that chooses the tests, replace `git merge-base HEAD main` with `git merge-base HEAD "${FORKLIFT_BASE:-main}"`.
3. Take `forklift full --due` out of your own scripts, hooks and instructions.
4. If one line in a shared list runs most of your tests, let that file choose by line (`forklift guide choosing-tests`).
5. To limit the time of a merge, and to get the time left and the files that ask for too many tests, let that command report its tests (`forklift guide choosing-tests`). Add `"landLimit"` only once everybody has this version: older ones refuse a `forklift.json` with it.
6. Look whether `"full"` in `forklift.json` names everything that must pass before a release: it is now the only time that all of it runs.

### Fixed

- **The hooks did nothing where Claude Code didn't find Node or forklift**, for example with nvm: an agent could then merge for minutes without a word. They now look in the usual folders, and tell you when there is no Node. Run `forklift update` once to renew them in your projects.

## 0.4.0 (2026-12-30)

### Added

- **"Deploy the release" is all you say.** The agent merges it into main, tags it, pushes it and deploys it without asking at each step, then asks whether to start the next release, and with which task.
- `forklift release publish --push` also pushes main and the tag, and `--deploy=<name>` then deploys too. What the server would refuse is looked at first, so that nothing is published halfway.
- `forklift release` says where main is deployed.
- **`forklift take` names the other open tasks**, with their commit messages and the files they change, so that two agents don't start the same request under two names.
- **A stopped check, landing or publish names the programs it started that still run**, such as a test server that keeps its port. `forklift status` lists them, and `forklift clean --programs` stops them once you agree.
- **The demo is paused for tests that can't run beside it**, and starts again after them on the same data: name these tasks in `"pause"` of `"demo"`. `forklift demo --pause` does it by hand.
- `forklift doctor` warns when a workflow deploys a folder that git ignores and that no step of the same job builds.
- **An agent no longer just waits for a busy machine.** `forklift wait <run>` follows a run on GitHub, and says `WAITING TOO LONG - try to find another way` when a job gets no machine within 5 minutes. The agent then looks for one, such as building on your computer, and tells you which. `forklift wait "<what>" -- <command>` does the same for anything else.
- **A project moves to another computer.** `forklift export` puts everything that git doesn't hold in one encrypted file: ignored files, signing keys of your home folder, work that was never pushed. `forklift import` puts it back in a clone.
- forklift finds these by itself, from the technologies of the project. The export refuses while it isn't decided about a file that it can't tell, and is read again and compared once written: a file that changed, came or went meanwhile stops it, and nothing is left.
- `forklift check`, `forklift land` and `forklift doctor` name a new key or file that nobody decided about.
- When a project has a similar script, `forklift init` and `forklift update` have the agent ask you whether forklift should take over.
- The guides say more about builds: judge a setting with real commits, time every kind of build, optimize the libraries that slow tests down, check types incrementally, build no empty test programs, and report what was tried without success.
- `forklift doctor` gives advice about speed, marked `!`, which never makes it fail: SQLite that Rust debug builds don't optimize, and type checks that start from nothing each time.

### Fixed

- `forklift give` no longer refuses because of an agent's shell that only stands in the worktree: it waits a moment for it, or says that it runs nothing.
- A run that is stopped ends at once, also when a program that it started keeps its output open.
- `forklift doctor` no longer asks for a lock file when the `package.json` at the root has no dependencies.
- In a worktree, `forklift doctor` goes by the `forklift.json` of its branch, as `check` and `land` do: what you decide there counts at once.

## 0.3.0 (2026-12-30)

### Added

- **The agent shows the result.** It starts `forklift demo` itself and gives you the address: you never type a command to see a change. `forklift done` refuses while the demo doesn't run.
- `forklift demo --restart` starts the demo again on the same data, between two tries.
- A demo also works for a change made in the main checkout, and the notification holds its address.
- `forklift done --no-demo="<why>"`, for a change that the demo doesn't show.
- This changelog, also on the website, where every page shows the current version.

### Changed

- forklift moved to `github.com/Element-3-Labs/forklift`. The old address still leads there.
- The README is short, and leads to the website. The whole documentation is in `DOCUMENTATION.md`.
- What a demo made is removed once the task is merged or given back.
- When a check fails on a test that already failed in the full run, forklift says that your branch is most likely not the cause.
- When forklift refuses because of an edit of `forklift.json` that is not committed, it says so.

### Fixed

- A check that was stopped no longer counts as a failure.
- `forklift doctor` accepts a deploy whose first step checks that the commit is on main.

## 0.2.0 (2026-12-30)

The first version with a number.

- **Permanent worktrees**, taken for a task and given back after, with their builds kept.
- **Merges in turn**, each checked on top of the branch it goes to.
- **Releases, and your agreement before each merge**, with deploys through `env/` branches.
- **One queue** for the heavy work of the whole computer, and results that aren't made twice.
- **Only the tests about a change** in a worktree, and the full run apart.
- **Progress, notifications and numbers**: `forklift follow`, `forklift watch`, `forklift stats`.
- **Nothing lost**: `forklift rescue` brings back what was saved before a worktree was removed.
- **Guidelines** that agents read with `forklift guide`, and a skill for Claude Code.
- **A website**, with the documentation and an install in one command.
