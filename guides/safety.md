# What must never happen

- **Lost work.** Never delete or overwrite uncommitted work, or a branch whose commits are nowhere else. Look before
  removing a worktree that isn't yours.
- **Secrets in git.** `.env` files, keys and passwords stay out, with a `.env.example` in their place. A secret that was
  committed once must be changed, not only removed.
- **Real data in tests.** Tests and development use their own database and invented data. A test never sends a real mail,
  payment or message: use a stand-in.
- **The wrong code tested.** Don't share build folders between branches; give each test run its own ports and database.
- **Private content in logs.** Record codes, counts and durations, not what people wrote.
- **Changes for others without asking.** Publishing, pushing, deploying, deleting data and rewriting shared history are
  decided by a person.
- Database changes are numbered, run in a transaction, and never edited once released.
