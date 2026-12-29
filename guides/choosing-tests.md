# Running only the tests that a change can break

For slow tests (browser, API, integration). Leave tests that take seconds alone: always run them all.
The project owns this part, since only it knows which test is about which file. Make it one command, name
it in `check`, and name the command that runs everything in `full`.

## Choosing the tests

Compare the branch with the point where it left the main branch, and include uncommitted and new
files. Then map each changed file to tests:

| Changed file | Tests to run |
| --- | --- |
| A test file | Itself |
| A test helper or fixture | The tests that use it |
| Code of one feature | The tests of that feature |
| A component used by a few pages | The tests of those pages |
| A component, style or hook used everywhere | A few "guard" tests that visit every page |
| A shared module | The tests of the features that use it; everything when most of them do |
| Lockfile, build settings, code that everything stands on | Everything, or the guards for slow browser tests |
| Documents, translations | Nothing |
| A generated file (API client, schema, types) | Nothing: what it is generated from chooses the tests |
| Only lines that declare a module (`mod x;`, a line of an index file) | Nothing: the module's own file chooses |
| Only the value of corners or colors | Only the tests that measure them |
| A file with no known mapping | Everything, and say so |

- Prefer the tool's own graph when it has one (`vitest --changed`, `jest --findRelatedTests`,
  `nx affected`, `turbo --affected`, `bazel`). For browser or API tests, which no import graph
  covers, matching folder and file names works well when tests are named after features.
- Provide a `--list` option that shows what would run **and which file asked for it**, and a way to
  name tests by hand.
- **Look for the files that change in most branches** (module lists, generated clients, registries,
  lockfiles). One of them placed under "everything" cancels the whole system without anyone noticing.
- Skipping generated files needs a check, in the lint or in CI, that they match their source.
- Test the picker itself. Replay it on the last 50 to 100 commits: if most of them run everything,
  look at which files cause it and place them better.

## Remembering what passed

After a run, record each test file that passed, together with the hash of every file of the code at
that moment. Before the next run, skip a chosen test when **the files that differ since its last pass
would not choose it**. Keep the record outside the worktrees so that they all share it.

What keeps this correct:

- Compare with the version where the test really ran. Never carry a skip forward as if it were a
  pass, or small changes add up unnoticed.
- Record passes per test file, even when another file failed. After a fix, only the failed ones run.
- Record nothing if the code was edited during the run, or if the run was interrupted.
- A file that the picker can't place cancels every skip, which is right for a truly unknown file and
  very costly for one that changes all the time. Place generated files and module lists first.
- A test that passed on a retry, or that was never reached, is not a pass.
- The full suite only skips what passed on **exactly** the same code. It is the check on the picker,
  so it can't rely on the picker.
- Provide `--force`.

## Building it

Each part is a small script with its own tests.

### Part 1: the picker

Write it as a function without side effects, so that it can be tested without running anything:

`related(changedFiles, allTests) → { tests: Map<test, the file that asked for it>, unknown: files }`

**Get the changed files.** Take the point where the branch left the main branch, not the main
branch's latest commit, or other people's work counts as yours:

```sh
base=$(git merge-base HEAD main)
git diff --name-only "$base"                  # commits and uncommitted changes
git ls-files --others --exclude-standard      # new files
```

**Map each file.** Apply the first rule that fits, and add up the tests of all the files:

1. A test file: itself.
2. A test helper or fixture: the tests whose source mentions it. If every test uses it, the guards.
3. A document, a translation, a unit test, a generated file: nothing. List the generated files by name.
4. A file where only corner or color values changed: only the tests that measure those (see further). A
   file where only module declarations were added or removed: nothing (see further).
5. A lockfile, build setting or test setting: the guards and the sign-in test, or everything if that
   is affordable.
6. A file in a feature's folder: the tests named after the feature. For a page, also the guards that
   measure pages.
7. A shared component or module: follow the imports up to the pages or features that use it. Up to about
   4, apply rule 6 to each. More, or none found: the guards for browser tests, everything for the others.
   Do it on the server too: a new shared file, whose name no test has, is otherwise unknown.
8. Anything else: everything (or the guards and the sign-in test for slow browser tests), and add the
   file to `unknown` so that the command prints it.

The **guards** are three to five tests that walk every page and check what a shared change can break:
the page opens, nothing overflows, controls are large enough, the keyboard reaches everything.

**Match names by words.** Split file and test names on `-`, `_` and `/`, make words singular, and
ignore those that say nothing (`page`, `index`, `list`, `utils`). A test is about a file when they
share a word. Two additions make this work in practice:

- a small table of aliases, for areas whose tests have other names (`money` → `budget`, `invoice`);
- in a feature with more than about 4 tests, keep only those that match the file's own subject, plus
  the feature's main test (`photos/album-picker` → `photo-albums` and `photos`, not all of `photo-*`);
- for a file whose own subject matches no test, such as the feature's main page, take the subjects
  from the names in the changed lines and of the functions around them. Keep the tests that match them,
  the main test and the page guards. If nothing matches, run all of the feature's tests.

An alias must not be wider than the thing: `share-link` is about the tests of sharing, not about every
test of files.

**Recognize changes of looks.** Read the file at `$base` and now. In both, replace every corner value
with a placeholder, then every color value. If the two texts are then equal, nothing else changed.
Replace values only, so that adding or removing a class still counts as a change. Don't treat as looks
what can hide something or has a meaning: transparency, the color of errors, sizes, spacing.

**Recognize module declarations** in the same way: remove the lines that only declare a module from both
versions. If the texts are then equal, the file asks for nothing. The compiler finds a wrong declaration,
and the declared file is in the list of changes with its own tests. A line with a condition or an
attribute, or a re-export under another name, is a real change.

**The command**, `test:related`:

| Call | Does |
| --- | --- |
| `test:related` | Picks, removes what already passed, prints the list with reasons, runs it |
| `test:related --list` | Prints the list and stops |
| `test:related photos inbox` | Runs the tests with these words in their name |
| `test:related --all` | Picks every test |
| `test:related --force` | Also runs what already passed |

It exits with an error when a test fails **or when the tests could not start**.

**Test the picker** with at least one case per rule above, one that checks that every guard exists, and
one that checks that a page does *not* ask for another feature's tests. Then replay it on the last 50
to 100 commits, and on the branches under way. Read which files ask for the most and how often everything
runs. If that is more than about one commit in ten, place the files that cause it. Do it again every few
weeks: projects grow new shared files.

### Part 2: a run that meets no other

Each run of `test:related`:

1. waits for a place in the queue (`"heavy": true` does it, see the `queue` guide);
2. asks the system for free ports (listen on port 0, note the number, close);
3. creates a database named after its process, and a temporary folder for data;
4. passes all of these to the servers and tests through environment variables;
5. at the end, **also after a failure or a signal**, stops the servers, deletes the database and the
   folder, and gives its place back.

Mind what is still shared inside one worktree: the folder for traces and screenshots (a run empties it
when it starts or ends, and breaks the other one), and development servers that refuse to start twice
in the same folder. Give each run its own output folder, or run only one at a time per worktree.

### Part 3: the memory of what passed

Store one file per version of the code, in a cache folder shared by all worktrees and ignored by git:

```json
{ "files": { "src/a.ts": "<hash>", "src/b.ts": "<hash>" }, "passed": ["photos", "inbox"] }
```

- `files` holds every file that can change a test's result, uncommitted ones included. Leave out
  documents and unit tests. The file's name is a hash of `files`.
- **After a run:** compute the hash again. If it changed during the run, record nothing. Otherwise
  add the tests that passed at the first attempt, read from the tool's JSON report and not from its
  exit code.
- **Before a run**, for each picked test:

```text
for each stored version where the test passed:
    changed = files that differ between that version and now
    if related(changed) has no unknown file and doesn't include the test:
        skip the test
```

- Leave generated files out of `changed`, as rule 3 of the picker does: they must be neither unknown nor
  a reason to run a test again.
- With `--all` or names given by hand, skip only what passed on exactly the same version.
- Write to a temporary file, then rename it, since several runs may write at once. Keep the newest 50.

**Test it:** a relevant change runs the test again, an unrelated one doesn't, a generated file
that changed alone doesn't, and two small changes in a row are compared with the version that really ran.

## Keeping tests fast and reliable

- Each test creates its own data, so that tests can run in parallel in any order.
- Wait for a condition, never for a fixed time.
- Make retry delays, polling and similar timings configurable, and short in tests.
- When each test gets a database, create it from a prepared template instead of replaying every
  migration.
- Treat an unstable test as a bug: fix it, don't rerun it until it passes.
- When a check is slow, measure where the time goes before changing anything. Every run ends with one
  line that splits its time: `waited 9 min, compiled 7 min, tested 1 min`. Each part has its own cure:
  the queue, the builds, the choice of tests.
