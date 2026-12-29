// What is known about each technology. A preset only fills in settings: everything can be written in
// forklift.json instead, and what is written there adds to it.
//   install   commands to run in a worktree when one of the files `when` changed
//   warm      folders of unfinished work, kept in each worktree and never shared
//   cores     environment variables that limit the processors of a build
//   checkEnv  environment variables of the tasks in `landing` and `full`, where nobody edits
import { existsSync, readdirSync, readFileSync, rmSync, statSync } from "node:fs";
import { join } from "node:path";

// The incremental cache takes GBs, and only helps who builds again after each edit.
const CARGO_CHECKS = { CARGO_INCREMENTAL: "0" };

export const PRESETS = {
  pnpm: {
    install: [{ when: ["pnpm-lock.yaml"], run: "pnpm install --frozen-lockfile --prefer-offline" }],
    warm: ["node_modules"],
  },
  npm: {
    install: [{ when: ["package-lock.json"], run: "npm ci --prefer-offline --no-audit --no-fund" }],
    warm: ["node_modules"],
  },
  yarn: { install: [{ when: ["yarn.lock"], run: "yarn install --immutable" }], warm: ["node_modules"] },
  bun: { install: [{ when: ["bun.lock", "bun.lockb"], run: "bun install --frozen-lockfile" }], warm: ["node_modules"] },
  uv: { install: [{ when: ["uv.lock"], run: "uv sync --frozen" }], warm: [".venv"] },
  composer: { install: [{ when: ["composer.lock"], run: "composer install" }], warm: ["vendor"] },
  cargo: { warm: ["target"], cores: ["CARGO_BUILD_JOBS"], checkEnv: CARGO_CHECKS },
  go: { cores: ["GOMAXPROCS"] },
  make: { cores: ["CMAKE_BUILD_PARALLEL_LEVEL"] },
  vite: { warm: ["node_modules/.vite"] },
  next: { warm: [".next"] },
  nuxt: { warm: [".nuxt", ".output"] },
};

/** Folders that an install fills: not builds. */
export const DEPENDENCIES = Object.values(PRESETS).flatMap((p) => (p.install ? p.warm : []));

/** Files that tools make for themselves, in any project: never someone's work. */
export const MADE = /(^|\/)(node_modules|\.DS_Store|\.turbo|\.vite|\.next|\.nuxt|\.eslintcache|__pycache__|\.pytest_cache|[^/]*\.tsbuildinfo)$/;

/**
 * Builds that a new worktree can start from (`builds` in forklift.json). Paths are from the folder of the build.
 *   folder   everything the tool writes          copied   the part that is worth copying
 *   locks    open while the tool builds          not      with one of these, it can't be copied
 *   drop     removes from a copy what holds the path of the worktree it comes from
 *   checkEnv as in a preset, for a project that names its build but not the preset
 */
export const BUILDS = {
  cargo: {
    checkEnv: CARGO_CHECKS,
    folder: "target",
    copied: "target/debug/build",
    locks: ["target/debug/.cargo-lock", "target/debug/.cargo-build-lock"],
    // Older versions of cargo keep the rest beside it.
    not: ["target/debug/.fingerprint"],
    drop(dir, donor) {
      const folders = (d) => readdirSync(d).map((n) => join(d, n)).filter((f) => statSync(f).isDirectory());
      const holds = (d) =>
        existsSync(d) &&
        readdirSync(d).some((f) => f.endsWith(".d") && readFileSync(join(d, f), "utf8").split("\n").some((l) => l.startsWith("# env-dep:") && l.includes(donor)));
      for (const crate of folders(dir))
        for (const unit of [crate, ...folders(crate)])
          if (existsSync(unit) && (holds(unit) || holds(join(unit, "out")))) rmSync(unit, { recursive: true, force: true });
    },
  },
};

export function withPresets(settings) {
  const out = { ...settings };
  for (const name of settings.presets) {
    const preset = PRESETS[name];
    if (!preset) throw new Error(`Unknown preset "${name}": there are ${Object.keys(PRESETS).join(", ")}.`);
    out.install = [...(preset.install ?? []), ...out.install];
    out.warm = [...new Set([...out.warm, ...(preset.warm ?? [])])];
    out.cores = [...new Set([...out.cores, ...(preset.cores ?? [])])];
  }
  // What the project writes wins: a variable can be set back.
  const known = [...settings.presets.map((n) => PRESETS[n]), ...settings.builds.map((b) => BUILDS[b.kind])];
  out.checkEnv = Object.assign({}, ...known.map((k) => k?.checkEnv), settings.checkEnv);
  return out;
}
