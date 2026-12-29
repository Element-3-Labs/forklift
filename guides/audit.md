# Auditing a project

1. Run `worklane doctor`. It checks what can be read from the files.
2. Look at what it can't see, and read before judging:
   - Does the main branch pass its own checks now? When did everything last run?
   - Take the last 20 commits: how many changed the same few files? Those are the files to split (`structure`).
   - Do two copies of the project run side by side (ports, database, data folder)?
   - Do tests wait for fixed times, depend on their order, or share data?
   - Does the instructions file still say what is true? Try its commands.
   - What do `principles` 1 to 6 miss here?
3. Report in three groups: **what can lose work or let in a fault**, **what wastes the most time** (measured), **what can wait**.
   For each: what you saw, where, and the guide that applies.
4. Repair only what the person asks for, one change for each merge.
