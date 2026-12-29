// What is known about each technology. A preset only fills in settings: everything can be written in
// worklane.json instead, and what is written there adds to it.
//   install   commands to run in a worktree when one of the files `when` changed
//   warm      folders of unfinished work, kept in each worktree and never shared
//   cores     environment variables that limit the processors of a build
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
  cargo: { warm: ["target"], cores: ["CARGO_BUILD_JOBS"] },
  go: { cores: ["GOMAXPROCS"] },
  make: { cores: ["CMAKE_BUILD_PARALLEL_LEVEL"] },
  vite: { warm: ["node_modules/.vite"] },
  next: { warm: [".next"] },
  nuxt: { warm: [".nuxt", ".output"] },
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
  return out;
}
