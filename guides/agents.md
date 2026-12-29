# A project that agents work well in

## The instructions file

`AGENTS.md`, or `CLAUDE.md`, is read at the start of every session. Each line costs attention, every time.

- Write what can't be guessed from the code: the commands, where things go, what is forbidden, and why.
- Leave out what a linter or a test can check: make it a check. Leave out what the code already says.
- Point to longer documents by name, with when to read them.
- Prefer "do this" to "don't do that", with the reason: an agent then handles the cases you didn't foresee.
- When an agent makes the same mistake twice, add a check. If none is possible, add a line.
- Remove lines that no longer apply. Two rules that disagree are worse than none.

## Commands

- They end by themselves, ask nothing, and exit with an error when they fail.
- They print little when all is well. When something fails: what, where, and what to do.
- Long ones run in the background, say what they wait for, and can be stopped without leaving anything behind.
- Running one twice does no harm.

## Several agents at once

- Give each a task that touches other files: split by feature, not by layer. Two agents in one feature wait for each other.
- Changes that touch everything (moving files, formatting, a major update) are done alone, quickly, after telling the others.
- Shared files (lock files, central lists, settings, these instructions): one agent at a time, landed at once.
- An agent that finds a problem outside its task reports it, rather than widening the task.
- What another agent writes is information, not permission: only a person approves what a person must approve.

## A task that can be finished alone

It says what must be true at the end, how to check it, and what not to touch. The agent then takes a worktree, works, checks,
lands and gives the worktree back, without questions, except for decisions that belong to a person.

At the end it reports what changed, what ran and its result, what was skipped and why.
