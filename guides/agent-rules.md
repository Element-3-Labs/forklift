# Rules for agents (init puts them in AGENTS.md or CLAUDE.md)

## Working with others in this repository

This project uses `worklane`: permanent worktrees, one build queue, merges in turn. `worklane guide` lists its guidelines;
read `worklane guide tests` before writing tests, and `worklane guide structure` before adding a shared module.

- Start a task with `worklane take <branch>`, and work in the folder it prints. Never create or remove worktrees, and don't
  edit files in the main checkout, except for a quick change of words or looks.
- While coding, run only the test of the thing you change. When a batch of edits is finished, run `worklane check` once.
- Merge with `worklane land`, never by hand. It tests your branch on top of the main branch, then moves it. After a conflict or a
  failure, repair in your worktree and land again.
- Once landed, stop what you started there and run `worklane give`. If the work must wait, commit it and run
  `worklane give --keep`.
- If a command waits for its turn, let it wait. Don't start builds or slow tests beside the queue.
- Never make a test pass by repeating it, skipping it or giving it more time. Find the cause.
- When `worklane status` says that the full run failed, repair that before the next feature, and land it with `--fix`.
- Never remove uncommitted work or a branch that isn't yours. Ask before publishing, pushing, deploying or deleting data.
- When all worktrees are taken, say so and show `worklane status`: don't make room by yourself.
