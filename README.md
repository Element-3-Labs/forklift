# Forklift

Several people or AI agents on one computer, in one repository, without waiting for each other's builds or breaking the main
branch. It works with any technology, and knows nothing of any particular project: each describes itself in `forklift.json`.

- **Permanent worktrees.** Take one for a task, give it back after. Its builds stay ready.
- **Merges in turn.** The main branch only receives what was tested on top of it.
- **One queue.** Heavy work takes turns, the shortest first, each with its share of the processors.
- **Results made once.** A build or a check that passed isn't run again on the same files, in any worktree.
- **Progress you can follow.** How far each agent is, live, a word from it at least every 30 seconds, and a notification when
  something is merged, fails or is completed.
- **Nothing lost.** What isn't committed is saved before a worktree is removed, and can be brought back.
- **Numbers.** Where the time went, what was saved, which tests are slow or unstable.
- **Guidelines** for new and existing projects, that agents can read: `forklift guide`.

## Install

Node 22 or later, git 2.39 or later, `lsof`. No other dependency. From a copy of this repository:

```sh
ln -s "$PWD/bin/forklift.mjs" ~/.local/bin/forklift
```

As a skill, for agents that support them (Claude Code and others): this repository is the skill's folder.

```sh
ln -s "$PWD" ~/.claude/skills/forklift
```

Then `/forklift setup`, `/forklift audit`, `/forklift speed`, `/forklift task`. The tool does what must be exact, such as whose turn it
is; the skill does what needs judgment.

## Start

```sh
cd my-project
forklift init           # finds the technologies, writes forklift.json, the rules and hooks for agents, cleans what is left from before
forklift doctor         # what to improve, and which guide says how
```

Then, for each task:

```sh
cd "$(forklift take add-search)"
# work, commit
forklift check
forklift land
forklift give
```

The first `init` removes the project's old worktrees, after saving their work, and empties its builds:
[what it cleans](guides/existing-project.md#a-clean-start). `--keep` leaves them.

When the disk runs low, the agents ask before cleaning: `forklift space` lists what can be made again, in the project, then on the
whole disk.

After an update of forklift, `forklift update` refreshes the rules and hooks in every project that uses it here.

`forklift status` shows who has what, and how far it is; `forklift progress` what runs here; `forklift done` whether the task can end. `forklift help` lists the commands.

## Guides

| For | Read |
| --- | --- |
| The rules in short, for any project | [principles](guides/principles.md) |
| A new project | [new-project](guides/new-project.md) |
| An existing project | [existing-project](guides/existing-project.md) |
| The daily work | [worktrees](guides/worktrees.md), [merging](guides/merging.md), [tests](guides/tests.md) |
| Working with agents | [agents](guides/agents.md), [reporting](guides/reporting.md), [agent-rules](guides/agent-rules.md) |
| Improving a project | [audit](guides/audit.md), [speed](guides/speed.md) |
| Speed | [queue](guides/queue.md), [caches](guides/caches.md), [structure](guides/structure.md), [choosing-tests](guides/choosing-tests.md) |
| A clean project | [safety](guides/safety.md), [dependencies](guides/dependencies.md), [ci](guides/ci.md) |
| Reference | [settings](guides/settings.md), [technologies](guides/technologies.md) |

## Where things are

| What | Where |
| --- | --- |
| Settings | `forklift.json`, in git |
| Who has which worktree, the queue | `.git/forklift` |
| Finished results | `~/.cache/forklift` (`FORKLIFT_CACHE` moves it), which can be deleted at any time |

macOS and Linux, both tested on every push. Nothing is sent anywhere, and `forklift` never pushes.

## Working on forklift

`npm test`. Nothing here may name a project that uses it: that belongs in the project's `forklift.json`.
