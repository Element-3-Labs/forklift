# Notes for each technology

`presets` fill in the install command, the build folders and the variables that limit processors. What you write in
`worklane.json` is added to it.

**JavaScript and TypeScript.** Prefer pnpm with several packages: its store is shared by every lane. Run `tsc --noEmit`
apart from the bundler, which doesn't check types. `vitest --changed` and `jest --findRelatedTests` choose unit tests by
imports. A project with Turborepo or Nx keeps it, as a task without `inputs`: it has its own cache.

**Vite, Vue, React.** `node_modules/.vite` stays in its lane. Share `dist` through `outputs`.

**Next.** `.next` stays in its lane. To share the finished build, leave `.next/cache` out of `outputs`. Two development servers can't
run in one folder: one for each lane, each on its own port.

**Nuxt.** `.nuxt` is generated: run `nuxt prepare` after installing (add it to `install`, when `nuxt.config.ts` changes), or
types are missing. Share `.output` through `outputs`.

**Rust.** `target` stays in its lane, with its incremental cache: `rustc` ignores one that comes from another folder.
Always build the whole workspace with the same options: with `-p`, Cargo picks other features and compiles the libraries
again. `debug = "line-tables-only"` halves the size of a debug build. Put integration tests in one program (`tests/it/main.rs`).

**Go.** Its build cache is shared and safe between folders already. Only limit what runs at once.

**Python.** Use `uv`: its store is shared, and `.venv` stays in its lane, because it holds the path of its folder.

**PHP.** `vendor` stays in its lane; Composer shares its downloads. Give each lane its own database.

**Databases.** One server for everyone, one database for each lane or test run. Make test databases from a prepared
template, rather than running every migration each time.

**Browser tests.** One output folder for each run. Limit the workers: the browsers and the application share the processors.
