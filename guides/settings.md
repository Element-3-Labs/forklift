# forklift.json

```json
{
  "main": "main",
  "folder": ".worktrees",
  "worktrees": 4,
  "places": 2,
  "keepFree": 20,
  "presets": ["pnpm", "nuxt"],
  "install": [{ "when": ["nuxt.config.ts"], "run": "pnpm nuxt prepare" }],
  "warm": [".cache"],
  "cores": [],
  "builds": [{ "kind": "cargo", "at": "server" }],
  "tasks": {
    "lint": { "run": "pnpm lint", "inputs": ["."] },
    "build": { "run": "pnpm build", "inputs": ["app", "server", "package.json", "pnpm-lock.yaml", "nuxt.config.ts"], "outputs": [".output"], "heavy": true },
    "related": { "run": "pnpm test:related", "queued": true },
    "everything": { "run": "pnpm test:e2e", "heavy": true }
  },
  "check": ["lint", "build", "related"],
  "full": ["lint", "build", "everything"]
}
```

| Setting | Meaning |
| --- | --- |
| `main` | The branch that everything lands on |
| `folder` | Where the worktrees are, ignored by git |
| `worktrees` | How many tasks at once. Landing and the full run have one more each |
| `places` | How many heavy tasks run at once |
| `keepFree` | GB of free disk below which the person is asked what to clean (`caches`) |
| `presets` | What is known of a technology: see `technologies` |
| `install` | Commands run in a lane when one of the files `when` changed |
| `warm` | Build folders that stay in each lane. Emptied only when asked |
| `cores` | Variables that limit the processors of a build |
| `builds` | Builds that a new lane starts from, copied from the closest one: `kind` (`cargo`) and the folder it is `at` |
| `prepare` | Tasks that make a worktree ready once it is given back |
| `ports` | The first port of the project (`forklift env`); found from its path otherwise |
| `notify` | `false`: no notifications on the desktop. `{ "step": false }`: not that one (see `reporting` for their names) |
| `hooks` | `false`: without the hooks for Claude Code. `forklift init --no-hooks` writes it in a new project |
| `tasks` | See below |
| `check` | The tasks before a merge, in order, the quickest first |
| `full` | The tasks that run everything. Without it, those of `check` |

| Of a task | Meaning |
| --- | --- |
| `run` | The command, from the root of the lane |
| `inputs` | Files and folders (git pathspecs) that decide its result. With it, what passed isn't run again on the same content |
| `outputs` | Ignored files it makes, kept and put back in other lanes |
| `tools` | Commands whose output counts as input, such as `rustc -vV` |
| `heavy` | Waits for a place in the queue |
| `after` | Tasks that must have passed before it. Light tasks that follow each other otherwise run together |
| `queued` | The command waits by itself, through `forklift queue` or a queue of its own |
| `progress` | How to count its tests, when they aren't known: `{ "total": "^Running (\\d+)", "done": "^ok " }`. `total` announces how many come, `done` is a line for each (or captures how many), `percent` captures a percentage |
