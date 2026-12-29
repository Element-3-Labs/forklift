# Finding why a workflow is slow

Measure first. Guesses are often wrong, and each cure only treats its own cause.

1. **Where does the time go?** Take one normal task and split it: preparing the folder, waiting, compiling, testing,
   merging. `forklift` prints the time of each task and how long it waited.
2. **Is the computer full?** Compare `uptime` with the number of processors, and look at the swap.
3. **What is built?** Change one line and count what is compiled, in the detailed output. Do it twice: the second time without a
   change must build nothing.
4. **What is tested?** Look at what a small change runs, and at the ten slowest tests.

| What you see | Look at |
| --- | --- |
| Load above the number of processors, or swap in use | `queue` |
| A new worktree takes minutes to be ready | `worktrees` |
| The same code is compiled several times | `caches`, compile once |
| One package is compiled for every change | `structure` |
| A small change runs most tests | `choosing-tests` |
| Tests wait for fixed times, or share data | `choosing-tests`, the last part |
| Branches are tested again and again before a merge | `merging` |

Compare before and after with the same change, twice each, with nothing else running. Processor time (`time`) varies less than
elapsed time on a busy computer. Keep a change only if it helps.

## Where the time went

`forklift stats` answers from what really ran, over the last days (`--days=30`): for each task how often it ran, failed or was skipped, its
usual time and the time spent waiting; how branches landed; the slowest tests; and the unstable ones.

- **Much waiting:** too much is heavy, or too much is asked for. Look at the choice of tests before adding places.
- **Little skipped:** the `inputs` of a task are too wide, or something changes a file at each run.
- **One slow test** often costs more than a hundred others: repair or split it first.
