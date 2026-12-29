# Code that several people can change at once

The structure decides how much is built and tested for each change, and how often two people meet in one file.

- **By feature.** One folder holds the pages, logic and tests of a feature. Its name is the name of its tests.
- **One direction.** Features use the shared base; the base never names a feature; features don't use each other
  directly. When the base needs something of a feature, the feature registers it.
- **A small base.** What is there is built and tested again for everyone. Put something there on its second use, not before.
- **Avoid files that every change touches**: central lists, big translation files, a single style sheet. Prefer one file
  for each feature, found by its place. Where a list is needed, keep one line for each entry, sorted.
- **Generated files** are made by one command, checked to be up to date, and never edited.

## Splitting a package that has become too large

When: it is compiled again for most changes, and that takes the time (measure first).

Measure the most it can save before touching any code. Change one line, build, and look at the time of each package
(`cargo build --timings`, the bundler's or the compiler's own report). The large package's share is the limit, and the
real saving is smaller: what depends on the moved feature is still compiled, and the new package too. If builds in a
warm worktree already take seconds, or if features and base use each other in both directions, leave it whole.

1. List what each feature uses, and what uses it. Start with a large one that no other uses.
2. Take the base out first: what the features need, without any feature's name.
3. Move one feature for each merge, on a day when nobody edits it. Export it again under its old name, so that nothing
   else changes.
4. Measure after each. Stop when it brings nothing more.

Features that use each other stay in one package.
