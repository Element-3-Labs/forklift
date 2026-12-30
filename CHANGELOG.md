# Changelog

What changed in each version of forklift, for those who use it. The newest is first.

## 0.3.0 (2026-12-30)

### Added

- **The agent shows the result.** It starts `forklift demo` itself and gives you the address: you never type a command to see a change. `forklift done` refuses while the demo doesn't run.
- `forklift demo --restart` starts the demo again on the same data, between two tries.
- A demo also works for a change made in the main checkout, and the notification holds its address.
- `forklift done --no-demo="<why>"`, for a change that the demo doesn't show.
- This changelog, also on the website, where every page shows the current version.

### Changed

- forklift moved to `github.com/Element-3-Labs/forklift`. The old address still leads there.
- The README is short, and leads to the website. The whole documentation is in `DOCUMENTATION.md`.
- What a demo made is removed once the task is merged or given back.
- When a check fails on a test that already failed in the full run, forklift says that your branch is most likely not the cause.
- When forklift refuses because of an edit of `forklift.json` that is not committed, it says so.

### Fixed

- A check that was stopped no longer counts as a failure.
- `forklift doctor` accepts a deploy whose first step checks that the commit is on main.

## 0.2.0 (2026-12-30)

The first version with a number.

- **Permanent worktrees**, taken for a task and given back after, with their builds kept.
- **Merges in turn**, each checked on top of the branch it goes to.
- **Releases, and your agreement before each merge**, with deploys through `env/` branches.
- **One queue** for the heavy work of the whole computer, and results that aren't made twice.
- **Only the tests about a change** in a worktree, and the full run apart.
- **Progress, notifications and numbers**: `forklift follow`, `forklift watch`, `forklift stats`.
- **Nothing lost**: `forklift rescue` brings back what was saved before a worktree was removed.
- **Guidelines** that agents read with `forklift guide`, and a skill for Claude Code.
- **A website**, with the documentation and an install in one command.
