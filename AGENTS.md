<!-- forklift: begin (forklift init writes this part again) -->
## Working with others in this repository

This project uses `forklift`: permanent worktrees, one build queue, merges in turn. `forklift guide` lists its guidelines;
read `forklift guide tests` before writing tests, and `forklift guide structure` before adding a shared module.

- Start a task with `forklift take <branch>`, and work in the folder it prints. Never create or remove worktrees, and don't
  edit files in the main checkout, except for a quick change of words or looks.
- While coding, run only the test of the thing you change. When a batch of edits is finished, run `forklift check` once.
- Merge with `forklift land`, never by hand. It tests your branch on top of the main branch, then moves it. After a conflict or a
  failure, repair in your worktree and land again.
- Once landed, stop what you started there and run `forklift give`. If the work must wait, commit it and run
  `forklift give --keep`.
- If a command waits for its turn, let it wait. Start other builds and slow tests with
  `forklift queue -- <command>`, unless the project's own command does it.
- Never make a test pass by repeating it, skipping it or giving it more time. Find the cause.
- When `forklift status` says that the full run failed, repair that before the next feature, and land it with `--fix`.
- To remove a worktree that forklift didn't make: `forklift remove <worktree>`, which saves its work first; never
  `git worktree remove --force`. `forklift rescue` brings saved work back.
- Take ports and a database name from `forklift env` when you start servers by hand.
- Never remove uncommitted work or a branch that isn't yours. Ask before publishing, pushing, deploying or deleting data.
- When forklift says that the disk runs low, ask the person whether to clean: show `forklift space`, the project first, then the whole
  disk. Remove only what they choose.
- When all worktrees are taken, say so and show `forklift status`: don't make room by yourself.

### Telling the person where the work is

`forklift guide reporting` has the details.

- Put a line `**PROGRESS n%** - <what is under way>` in every message until the task is done, and never stay silent for more than
  about 30 seconds: run `check`, `land`, `full` and other long commands in the background,
  follow them with `forklift follow` (Monitor tool in Claude Code), and pass on each line it prints.
- For a task with several steps, name them with `forklift steps "…" "…"`, and move on with `forklift step`. Show the `**OVERALL n%**`
  line it prints.
- To end, run `forklift done` and finish the message with the lines it prints, each on its own line: `**MERGED SUCCESSFULLY**`, then
  `**TASK COMPLETED**`. If the merge is blocked: `**WAITING FOR MERGE**`, with what blocks it.
- The person closes the session on `**TASK COMPLETED**`: never write it while something is left, failing or waiting, or a question
  to them is open.
<!-- forklift: end -->
