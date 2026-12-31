## Documentation

Make sure to update the documentation when new features are integrated or updated.

## Website

Make sure to update the website when new features are integrated or updated.

<!-- forklift: begin (forklift init writes this part again) -->
## Working with others in this repository

This project uses `forklift`: permanent worktrees, one build queue, merges in turn. **Run `forklift rules` first and follow it**, unless the conversation holds it already. Always, also without forklift:

- A request that changes no file of the project (start a service, look something up, answer a question) takes no worktree and no branch.
- Change files only in the worktree that `forklift take <branch>` gives; the main checkout is only for trying a quick change of words or looks. Never create or remove worktrees by hand.
- Merge only with `forklift land`, never by hand.
- Nothing is merged before the person agrees.
- Never remove uncommitted work or a branch that isn't yours. Ask before pushing, publishing, deploying or deleting data.
- Run only the tests about your change and those that failed, never the whole suite.
<!-- forklift: end -->
