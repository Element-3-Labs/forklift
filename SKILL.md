---
name: forklift
description: "Use to make a project's development workflow fast and safe for several agents or people: set up a new or existing repository, audit it, find why builds, tests or merges are slow, choose what to test, share builds between git worktrees, split a large package, write AGENTS.md or CLAUDE.md. Also in a repository that has a forklift.json, to start, check, show and merge a task, prepare or publish a release, deploy, clean branches, or move the project to another computer with its keys and ignored files. Works with any language or framework."
user-invocable: true
argument-hint: "[setup · update · audit · speed · task · release · ideas · move · guide] [topic]"
---

Guidelines for a fast, safe workflow, and the `forklift` command that enforces them.

The command is `<skill-base-dir>/bin/forklift.mjs`, run with `node` from inside the user's project (or `forklift`, when it is
installed). `<skill-base-dir>` is the folder of this file. The documentation is
`<skill-base-dir>/DOCUMENTATION.md`, and `forklift guide <topic>` prints one section of it.

Read `forklift guide principles` first, once per session. Then only the guides that the request needs.

## Commands

| Command | Do |
| --- | --- |
| `setup` | A new project: `forklift guide new-project`. One with code already: `forklift guide existing-project` |
| `update` | `forklift update <the project>`, then "When forklift itself is updated" in `forklift guide existing-project`. All projects only when asked |
| `audit` | `forklift guide audit` |
| `speed` | `forklift stats` and `forklift guide speed`, then the guide that it points to |
| `task` | Only for a request that changes files: to start a service or answer a question, take no worktree and no branch. `forklift rules` and `forklift guide branches`: take a worktree, work, run the tests of what you touch, show it, land once the person agreed (which runs the checks), give back. `forklift guide reporting`: what to tell the person meanwhile. They call it minor or quick: `forklift take <branch> --small`, and follow the short rules that it prints |
| `release` | `forklift guide branches`: create, update, publish or deploy, each once the person agreed. A request to deploy a release covers main, the push and the deployment; then ask about the next release |
| `ideas` | `forklift guide learning`, then `forklift ideas`: show them, build in forklift's own repository those that the person chooses |
| `move` | `forklift guide transfer`: export what git doesn't hold, or import it on the other computer. Never read or print a password |
| `guide <topic>` | Read it and apply it to this project |

Without a command, choose from the request. When nothing fits, run `audit` and propose the three changes that matter most.

## Rules

- **The project decides.** Its own instructions win over these guides. Keep the tools it has; propose a replacement only with a
  measured reason.
- **Look, measure, then change.** Read the project's scripts before writing any. Give numbers from this project, before and after.
- **One change for each merge**, that is useful alone and can be undone.
- **Ask before** changing how everyone works, removing a worktree or branch you didn't make (except in a setup, through `forklift init`), or touching the server's settings.
- Don't set up what the project doesn't need yet: a suite of 30 seconds needs no choice of tests, one developer needs no lanes.
- `forklift init` keeps the project's files, and the first time cleans: old worktrees (their work is saved), builds, results. Before
  it, make sure that nobody works in those worktrees. Setup is over when it has nothing left to clean, `forklift doctor` has no ✗
  that can be repaired now, and `forklift check` passes. Read `forklift.json` after it, and run each check once: what it found may be wrong.
- When a guide is wrong or lacks something, say so to the user, so that it is corrected here for every project.
