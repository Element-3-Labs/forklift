# Merging in turn

With several branches, the main branch moves while you test. Rebasing and testing again wastes time, and merging
without testing again lets in two changes that are right alone and wrong together.

`forklift land` takes turns. It puts the branch on top of the main branch in a worktree kept for this, runs `check` there,
and moves the main branch only if everything passed. Until then nobody else lands.

- The main branch only ever holds versions that were checked, exactly as they are.
- After a failure or a conflict nothing changed, and the next branch goes on. Repair in your lane, then land again.
- Use it for every merge. A commit made by hand on main during a landing makes it start again.
- Small branches land quickly. Land a part as soon as it is useful alone, rather than a week of work at once.
- No merge commits: the branch's commits are placed on top of main, one after the other.
- `land` works on this computer only, and pushes nothing.

When the last full run failed, only repairs land (`land --fix`): otherwise a second failure hides behind the first.

## Several branches at once

Those that wait when a turn is given land together: they are put on top of each other, checked once, and main moves once. If that
check fails, each is checked by itself, so that only the wrong one is refused. A branch that conflicts with another waits for
its own turn.
