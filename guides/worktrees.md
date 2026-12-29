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
