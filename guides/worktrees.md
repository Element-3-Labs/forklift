# Permanent worktrees

Several people or agents in one folder overwrite each other's work. Each task needs its own folder; but a new folder
for each task starts without its builds, and copies from another folder only replace a part of them.

So the folders stay, and only the branch changes. `forklift take <branch>` gives a free one, `forklift give` returns it.

- **Why it is fast:** git only rewrites the files that differ between two branches, and dates them now. Build tools
  then see exactly what changed, and keep the rest.
- **How many:** as many as there are agents that write code at once, not more. Each keeps its own builds on the disk.
- Nobody edits files in the main checkout, except for a quick change of words or looks: check first that nobody has
  uncommitted work in the same files, and commit only yours.
- Commit in your lane as often as you like. `give` refuses while something would be lost. `give --keep` leaves the
  branch for later: `take` with the same name continues it, in whichever lane is free.
- Before editing a file that everyone shares (lock files, build settings, agent rules), look whether another lane has
  changes in it.
- Stop the servers you started before `give`.

## Two copies running at once

Ask the system for free ports instead of fixing them, name the database after the lane or the process, give each run
its own data folder, and delete what a test run made, also after a failure.

`forklift env` gives each worktree 20 ports of its own from `FORKLIFT_PORT`, and a name in `FORKLIFT_DB`; tasks get them too. Let
the project's settings read them, with the usual values as the default:

```sh
eval "$(forklift env)"
npm run dev -- --port "$FORKLIFT_PORT"
```

## Ready before it is needed

`"prepare": ["build"]` names tasks to run in a worktree that was just given back, once on the newest main branch, at the end of the
queue. The next task then starts with its build done. Whoever needs the worktree meanwhile gets it at once.

## Removing one

`forklift remove <worktree>` works for any worktree of the repository, also those made by hand or by another tool. What isn't committed,
or is on no branch, is saved first: `forklift rescue` lists it and puts it back on a branch. Files that git ignores can't be saved,
so they are named, and stay until you say so.

Programs outlive the folder they were started in. `forklift status` lists those that do, `forklift clean --programs` stops them.
