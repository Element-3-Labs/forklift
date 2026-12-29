# Bringing an existing project to these guidelines

Do it in this order. Each step is useful alone: stop when the next one brings nothing.

1. **Measure**: the whole test suite, the ten slowest tests, a build after a one-line change, a build in a new
   checkout. Note the load of the computer (`uptime`) and its swap at that moment.
2. **`forklift init`**, once nobody works in the old worktrees (`git worktree list`). It cleans, as said below. Read what it
   found, correct the commands, commit. Then `forklift doctor`, until nothing is left to repair, and `forklift check`.
3. **Get the whole suite to pass** (`forklift full`). Everything else relies on it: a suite that always fails hides
   the new failures. Repair unstable tests, or delete those that test nothing.
4. **Work in lanes** (`worktrees`) and **merge in turn** (`merging`).
5. **Let two copies run side by side**: ports, database and data folder from the environment.
6. **Share what is slow to make** (`caches`): set `inputs` and `outputs` on such tasks.
7. **Choose the tests** (`choosing-tests`), only if the suite takes more than a few minutes, and only once it passes.
8. **Split what everyone rebuilds** (`structure`).
9. **Measure again** what you measured in 1. Undo what brought nothing.

One step for each merge. Tell the others when a step changes how they work.

## A clean start

The first `forklift init` removes what earlier ways of working left; `forklift init --clean` does it again later, and
`forklift init --keep` leaves everything.

| What | What happens to it |
| --- | --- |
| Worktrees, wherever they are and whoever made them | Removed. What isn't committed, or is on no branch, is saved: `forklift rescue` |
| Their branches | Removed when all their commits are in the main branch. The others stay |
| Builds in the main checkout: `warm` and `outputs` | Emptied, when git ignores them. Installed packages stay |
| Results that forklift kept for this project | Emptied |

It keeps a worktree, and says why, when a program runs there, a task of forklift is in progress, it is locked, or it
holds ignored files that are nowhere else, such as a `.env` that differs from the main checkout's. Settle each with the
person, then run `forklift init --clean` until nothing is kept. Decide with them what to do with the saved work too.

## When forklift itself is updated

The command, the guides and what the hooks do are the same for every project at once. The rules for agents and the list of hooks
are copied into each: `forklift status` and `forklift doctor` say when they are of another version.

`forklift update` refreshes them in the main checkout of every project where forklift was used on this computer; name folders to
choose. It touches nothing else, and leaves alone a project whose main checkout is on another branch. Look at the changes and
commit them, or let `forklift update --commit` commit those files, and only those. Then start new sessions, which read them.

## A project that has its own queue or its own memory of tests

A queue of its own gives way to `forklift queue`. If it must stay, write `"queued": true` on a task that waits for
its turn by itself. Keep its memory of tests when it knows single ones, and leave `inputs` out of such a task. Use one queue for all the heavy work, never two that ignore each other.
