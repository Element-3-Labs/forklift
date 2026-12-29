# Telling the person where the work is

A person who follows several agents reads little of each. The same short lines, in the same place, tell at a glance who is
moving, who waits, and which session can be closed.

## While working

- Every message holds a progress line until the task is done, from the first one: also while reading and writing code.
- Never stay silent for more than about 30 seconds. Start anything longer in the background, and report while it runs.
- `forklift progress` gives the line for `check`, `run`, `land`, `full` and what went through `forklift queue`. Copy it as it is.

```
**PROGRESS 62%** - browser (5 of 5): 275 of 445 tests - __about 4 min left__
```

- For work that no command measures, write the line yourself: `**PROGRESS n%** - <step in a few words>`. Name what takes time
  now, not the whole task. Base `n` on what can be counted: files, tests, pages done out of all.
- Give the time left only with a basis, such as the pace so far or an earlier run. Otherwise leave it out.
- Never write 100% while something is left: say that the step is done, and go on.

### Never silent, whatever happens

An agent that waits for a command says nothing, and one that works may forget to. So don't rely on memory:

- **Follow long commands.** Start them in the background, then `forklift follow`: it prints a line every 25 seconds, and ends with
  what it follows. Run it with what wakes the agent at each line (in Claude Code, the Monitor tool), and pass each line on.
- **Hooks for Claude Code.** `forklift init` adds them (`--no-hooks`: not) to the project's `.claude/settings.json`. They refuse a long forklift
  command that would block the conversation, remind the agent after 30 seconds without a word, and refuse `**TASK COMPLETED**`
  while something is left.
- **Notifications** on the person's desktop, as below.
- **`forklift watch`** in a terminal shows every worktree live, without asking any agent.

### Notifications

The title is `[project]`, an icon and what happened, such as `[shop] 🔀 Merged`; the text begins with the task. Those that need the person sound like an alert; those without a
sound can wait.

| Icon | Name | When | Sound |
| --- | --- | --- | --- |
| 🏁 | `completed` | The whole session is completed, and can be closed (hooks) | yes |
| ✅ | `step` | A step of a task is done (`forklift step`) | no |
| 🔀 | `merged` | A branch is merged | yes |
| ⛔ | `refused` | A merge is refused: conflict, failed check | alert |
| ⏸️ | `blocked` | The agent ends with `**WAITING FOR MERGE**` (hooks) | alert |
| 🙋 | `needed` | The agent asks something, or waits for a permission (hooks) | alert |
| 🚧 | `taken` | A task can't start: every worktree is taken | alert |
| 💾 | `low` | The disk runs low: an agent will ask what to clean | alert |
| 🟢 | `passed` | The full run passed | no |
| 🔴 | `failed` | The full run failed | alert |

Those marked (hooks) need the hooks that `forklift init` adds; run it again in a project that has older hooks. `"notify": false` turns all of them
off for a project, `"notify": { "step": false }` only that one, and `FORKLIFT_NOTIFY=off` all of them for a person.
`FORKLIFT_NOTIFY=/path/to/program` sends them elsewhere: it gets the title, the text and the name.

## A task with several steps

Name them once, in the worktree of the task. `forklift status` then shows them to everybody.

```sh
forklift steps "Read the code" "Server" "App" "Land"
forklift step 40%    # how far this one is
forklift step        # the next one
```

Each prints the line to show when a step starts or ends, not every 30 seconds. Without a worktree, write it yourself:

```
**OVERALL 35%** - step 2 of 4: Server
```

## At the end

Run `forklift done`, after giving the worktree back. It refuses while files are not committed, commits are not merged, a command
still runs or steps are left, and says which. Then it prints the lines that end the message, each on its own line:

| Line | Means |
| --- | --- |
| `**MERGED SUCCESSFULLY**` | The branch landed, after its checks |
| `**WAITING FOR MERGE**` | The work is ready but something blocks it: say what, and what is needed |
| `**TASK COMPLETED**` | Always the last line. Nothing is lost if the session is closed now |

The person closes the session on `**TASK COMPLETED**`. The command can't know everything: never write it while something that was
asked is missing, a check fails, or a question to the person is open. Say what is left instead.

The last report says, in a few lines: what changed for the person, what ran and its result, what was skipped and why, and what
they have to decide. A failure is said first, with its cause.
