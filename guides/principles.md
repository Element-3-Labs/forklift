# A fast, safe workflow for people and agents

The rules that any project can follow, whatever its technology, with or without `worklane`. The other guides explain how.

## Safe

1. **The main branch always works.** Nothing enters it without having been checked on top of its latest version. (`merging`)
2. **Work is never lost.** Nobody deletes or overwrites what they didn't make without looking, and asking. (`safety`)
3. **What is tested is what was written.** No build folder shared between branches; each run has its own ports and data. (`caches`)
4. **Everything runs regularly**, even when each change runs only part of the tests. A failure there comes first. (`tests`)
5. **A tool enforces what matters.** An instruction can be forgotten; a command that refuses can't.
6. **A person decides** what leaves the computer or can't be undone.

## Fast

7. **Measure before changing.** Waiting, compiling and testing have different cures. (`speed`)
8. **Run what a change can break, once.** Remember what passed on the same files. (`choosing-tests`)
9. **Keep builds where they are.** Reuse the folder, not a copy of it. (`worktrees`)
10. **Limit what runs at once.** A full computer makes everyone slower. (`queue`)
11. **Small, separate parts.** A change to one feature builds and tests that feature. (`structure`)

## Agentic

12. **One task, one agent, one branch, one folder.**
13. **One command for each thing**, the same for people, agents and servers, with clear errors that say what to do next.
14. **Written where agents read it**: short rules in `AGENTS.md` or `CLAUDE.md`, the reasons and details elsewhere. (`agents`)
15. **Finished means checked and merged.** What is left, skipped or failing is said plainly.

## When two rules pull apart

Safe wins over fast. When a tool can't tell what a change affects, it runs more, not less. When an agent can't tell whether
something matters to someone, it asks.
