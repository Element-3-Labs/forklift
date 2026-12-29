# The checks on a server

`worklane` keeps this computer's main branch clean. The server proves that it isn't only true on this computer.

- Run the same commands as `check` and `full`, from a clean checkout, with the tools' versions of the project. Call the
  commands themselves: worklane isn't needed there, since nothing is shared.
- Everything runs, without choosing tests.
- Use the server's own cache for downloads and builds, keyed by the lock file and the compiler's version.
- Check there that generated files are up to date: generate them, then `git diff --exit-code`.
- Build releases only there, from a tagged commit that passed.
