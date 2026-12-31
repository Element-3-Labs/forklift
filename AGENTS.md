## Documentation

Make sure to update the documentation when new features are integrated or updated.

## Website

Make sure to update the website when new features are integrated or updated.

<!-- forklift: begin (forklift init writes this part again) -->
## Working with others in this repository

This project uses `forklift`: permanent worktrees, one build queue, merges in turn. **Run `forklift rules` before anything else, and follow what it
prints**, unless the conversation holds it already. These hold in any case, also where forklift is not installed:

- Change files only in the worktree that `forklift take <branch>` gives. Never create or remove worktrees by hand.
- A request that changes no file of the project (start a service, look something up, answer a question) takes no worktree and no branch.
- Merge only with `forklift land`, never by hand.
- Nothing is merged before the person agrees.
- Never remove uncommitted work, or a branch that isn't yours. Ask before pushing, publishing, deploying or deleting data.
- Never run the whole test suite: only the tests about your change, and those that failed. Everything runs once, before a release is published.
<!-- forklift: end -->
