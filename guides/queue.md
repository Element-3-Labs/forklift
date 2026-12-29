# Sharing the computer

This often gains more than any cache. With a load well above the number of processors, everything is slow because too
much runs at once, and tests fail for no reason.

- `"heavy": true` puts a task in the queue: builds, linters that compile, slow tests. `places` says how many run at once.
- The shortest waits least, but a job that waited 10 minutes goes first. `forklift full` always goes last.
- Each build gets its share: the processors divided by the places, through the variables in `cores`.
- A script that builds or tests outside a task takes its place with `forklift queue -- <command>` (`--name=x` to remember its time,
  `--expected=60` in seconds when the script knows better). What it starts itself runs in the same place, so it never waits for itself.
- A project whose contributors don't all have Forklift: one small script runs the command through `forklift queue` when it is
  installed, and directly otherwise.
- **How many places:** two for most computers; one below 24 GB of memory. When memory is short, only one is given anyway.
- Each project has its own queue.
- A command that hides a build (generating a client, starting a development server) belongs in the queue too.
- Don't give tests more time because the computer is full. Run less at once.
- When a check is slow, look where the time goes first: waiting, compiling or testing. The cure differs: `queue`,
  `caches` and `structure`, `choosing-tests`.
