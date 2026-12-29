# Starting a project

Do this in order; the whole list takes an hour at the start and days later on.

1. **One command for each check**, whatever the technology: `lint`, `typecheck`, `test`. Each exits with an
   error when it fails, and changes nothing.
2. **One lock file**, in git, for each package manager. One version of the tools, written down
   (`packageManager`, `rust-toolchain.toml`, `.nvmrc`, `.python-version`).
3. **Folders by feature**, not by kind: `features/invoices/{page,api,test}` rather than all the pages together.
   Name tests after features. See `structure`.
4. **Settings from the environment**: ports, database, data folder. Then two copies can run side by side.
   Commit a `.env.example`, never the `.env`. See `safety`.
5. **One test that goes through the application** as a user does, from the first feature.
6. `worklane init`, read `worklane.json`, commit, then `worklane doctor`.
7. **The same checks on a server** (`ci`), from a clean checkout.

Not needed yet: choosing tests (`choosing-tests`) before the suite takes several minutes, or splitting packages
before a build is slow.
