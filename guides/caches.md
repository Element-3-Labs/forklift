# What to share on the disk, and what not

| Kind | Shared? | How |
| --- | --- | --- |
| Downloads: package stores, registries, test browsers | Yes | The package managers do it. Don't move them |
| Finished results: a binary, a built site, a generated client, "these tests passed" | Yes | `inputs` and `outputs` of a task: made once for each version of its files, for every lane |
| Unfinished work: `target`, `.next`, `.nuxt`, `.vite`, `*.tsbuildinfo` | **No** | Stays in its lane (`warm`) |

**Why not share unfinished work:** builds would wait for each other, and one branch's output could be taken for
another's. You would then test the wrong code without knowing. Copying it helps only
to start a new lane, and only when dates are put right: build tools compare dates, so a file that differs could look
already built. `builds` does it (see `settings`); some caches are ignored all the same when they come from another folder.

**Why not in `/tmp`:** systems empty it, at restart or after some days. Results are in `~/.cache/forklift`. Everything
there can be deleted at any time.

## A task whose result is shared

```json
"site": { "run": "npm run build", "inputs": ["src", "public", "package-lock.json"], "outputs": ["dist"], "tools": ["node -v"] }
```

- `inputs` holds **everything** that can change the result: sources, lock file, settings. A file that is missing here
  gives an old result for a new version. When in doubt, take the whole folder.
- `tools` are commands whose output counts too, such as the version of the compiler.
- Leave `inputs` out for a task whose result depends on something else (the network, a database, the date).
- Dates are never looked at, only contents.

## Compile once

- Several commands may compile the same code with other options or features. Give them all the same, and count the runs
  of the compiler in the detailed output: the short one may name a package only once.
- Leave out of a build what the program can read when it runs, in development only: migrations, templates, test data.
  Find it from the folder that the program runs in, never from the path where it was compiled.

## Room

Nothing is removed without asking. Below `keepFree` GB, forklift tells the person (💾), and tells the agent whose command just ended to
ask them, once an hour for all the agents of a project:

1. `forklift space` lists what can be made again, with its size: **first in the project** (builds of free worktrees, kept
   results, builds of the main checkout), **then on the whole disk** (what npm, pnpm, cargo, Homebrew, Xcode and others downloaded or built).
2. Show the list, and ask which to remove. Propose the project first, and the disk only if that isn't enough.
3. `forklift clean <name>...` removes those, and only those. What a program is using is kept, and said.
4. "No" is an answer: `forklift space --later`, and nobody asks again for a day.

Containers, virtual machines, the trash and personal files are not in the list: they may hold what exists nowhere else. On APFS, btrfs and XFS copies share their blocks: folder sizes add up to more than what they use.
Never delete automatically: secrets, uploads, databases, uncommitted work.
