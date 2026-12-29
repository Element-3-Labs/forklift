# Bringing an existing project to these guidelines

Do it in this order. Each step is useful alone: stop when the next one brings nothing.

1. **Measure**: the whole test suite, the ten slowest tests, a build after a one-line change, a build in a new
   checkout. Note the load of the computer (`uptime`) and its swap at that moment.
2. **`forklift init`**, read what it found, correct the commands, commit. Then `forklift doctor`.
3. **Get the whole suite to pass** (`forklift full`). Everything else relies on it: a suite that always fails hides
   the new failures. Repair unstable tests, or delete those that test nothing.
4. **Work in lanes** (`worktrees`) and **merge in turn** (`merging`). Finish or give up the old worktrees first; look
   at what each holds before removing it.
5. **Let two copies run side by side**: ports, database and data folder from the environment.
6. **Share what is slow to make** (`caches`): set `inputs` and `outputs` on such tasks.
7. **Choose the tests** (`choosing-tests`), only if the suite takes more than a few minutes, and only once it passes.
8. **Split what everyone rebuilds** (`structure`).
9. **Measure again** what you measured in 1. Undo what brought nothing.

One step for each merge. Tell the others when a step changes how they work.

## A project that has its own queue or its own memory of tests

A queue of its own gives way to `forklift queue`. If it must stay, write `"queued": true` on a task that waits for
its turn by itself. Keep its memory of tests when it knows single ones, and leave `inputs` out of such a task. Use one queue for all the heavy work, never two that ignore each other.
