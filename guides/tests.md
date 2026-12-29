# What to test, and when

| When | What | Wait for it? |
| --- | --- | --- |
| While coding | The test of the thing being changed, by name | Yes |
| Before landing | `forklift check`: lint, types, unit tests, the slow tests about the change | Yes |
| In `forklift land` | The same, on what main will be | Yes |
| Once a day | `forklift full --due`, after landing: everything, on main, after everyone else's work | No |
| Before a release | Everything, on the exact commit of the release | Yes |

- **Finish a batch of edits, then run `check` once**, rather than one command after each edit.
- **A shared element** (core module, component used everywhere, style, lock file) needs more than its own tests: a few
  *guard* tests that visit every page or call every route, and check that each opens and works.
- **A feature** needs its unit tests, one test that goes through it as a user does, and one for who may *not* use it.
- **A bug** gets a test that fails before the repair.
- Read the result, not only the exit code: a run without one passed test tested nothing.
- Never make a test pass by repeating it, skipping it or giving it more time. Find the cause.
- The full run is what makes choosing tests safe. When it fails, repairing it comes before the next feature. When it
  finds what `check` missed, correct the choice in the same commit.

See `choosing-tests` for suites that take more than a few minutes.

## Unstable tests

A test that fails and passes on the same code costs everyone's trust. `forklift stats` names them: forklift notes which code each run
was about. Repair or delete them before anything else. Two usual causes: the test waits for a time instead of an event, or it
expects one order where the program allows several.
