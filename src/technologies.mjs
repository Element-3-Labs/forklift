// What is known of each technology for `forklift export`: what it makes again by itself, and where it has people keep their keys.
//   when    the files of the project that show it is used
//   made    ignored files and folders that it makes again: names, or paths from the folder that holds one of `when`'s files
//   beside  the same for names that could also be someone's own (`build`, `dist`): only next to one of `when`'s files
//   keys    places in the home folder where its keys are kept, for every project of the computer
//   again   what can't be copied, and is to be done on the other computer
import { MADE } from "./presets.mjs";

export const TECHNOLOGIES = {
  javascript: {
    when: /(^|\/)package\.json$/,
    made: ["node_modules", ".turbo", ".vite", ".parcel-cache", ".eslintcache", ".stylelintcache", ".next", ".nuxt", ".output", ".nitro", ".astro", ".svelte-kit", ".angular", ".expo", ".nyc_output", ".pnpm-store", "storybook-static", ".wrangler/tmp", ".vercel/output"],
    beside: ["dist", "build", "out", "coverage", "dist-ssr"],
  },
  playwright: { when: /(^|\/)playwright\.config\.\w+$/, beside: ["test-results", "playwright-report", "blob-report"] },
  rust: { when: /(^|\/)Cargo\.toml$/, beside: ["target"] },
  tauri: {
    when: /(^|\/)tauri\.conf\.json5?$/,
    made: [".tauri"],
    beside: [
      "gen/schemas", "binaries/*-apple-*", "binaries/*-linux-*", "binaries/*-windows-*", "gen/apple/build", "gen/apple/Externals", "gen/android/build", "gen/android/.gradle", "gen/android/buildSrc/build",
      "gen/android/buildSrc/.gradle", "gen/android/tauri.settings.gradle", "gen/android/app/build", "gen/android/app/tauri.build.gradle.kts", "gen/android/app/tauri.properties", "gen/android/app/proguard-tauri.pro",
      "gen/android/app/src/main/assets", "gen/android/app/src/main/jniLibs", "gen/android/app/src/main/java/**/generated",
    ],
    keys: [".tauri"],
  },
  apple: {
    when: /(\.xcodeproj\/|(^|\/)(Package\.swift|Podfile|project\.yml|ExportOptions\.plist|tauri\.conf\.json5?|app\.json|Fastfile)$)/,
    made: [".build", "DerivedData", "xcuserdata", ".swiftpm", "Pods"],
    keys: [".appstoreconnect/private_keys", ".private_keys", "private_keys"],
    again: "Signing certificates that are only in the macOS keychain: export them there as .p12, and name the file in \"files\"",
    // Many projects have an app.json or a project.yml: those of Apple also have one of these.
    also: /\.xcodeproj\/|\.swift$|(^|\/)(Podfile|tauri\.conf\.json5?|Fastfile|ExportOptions\.plist)$/,
  },
  android: { when: /(^|\/)(build|settings)\.gradle(\.kts)?$/, made: [".gradle", ".cxx", ".externalNativeBuild", ".kotlin"], beside: ["build", "captures"], keys: [".android/keystores", "keystores"] },
  maven: { when: /(^|\/)pom\.xml$/, beside: ["target"] },
  python: { when: /(^|\/)(pyproject\.toml|requirements[\w-]*\.txt|setup\.py|Pipfile)$|\.py$/, made: ["__pycache__", ".venv", ".mypy_cache", ".ruff_cache", ".pytest_cache", ".tox", ".nox", ".ipynb_checkpoints", "*.egg-info", "*.pyc"], beside: ["venv", "dist", "build", "htmlcov", ".coverage"] },
  php: { when: /(^|\/)composer\.json$/, made: [".phpunit.result.cache", ".php-cs-fixer.cache"], beside: ["vendor", "storage/framework", "bootstrap/cache"] },
  ruby: { when: /(^|\/)Gemfile$/, beside: ["vendor/bundle", "tmp", ".sass-cache"] },
  dotnet: { when: /\.(cs|fs|vb)proj$/, beside: ["bin", "obj"] },
  elixir: { when: /(^|\/)mix\.exs$/, beside: ["_build", "deps", "cover"] },
  dart: { when: /(^|\/)pubspec\.yaml$/, made: [".dart_tool"], beside: ["build", ".flutter-plugins", ".flutter-plugins-dependencies"] },
  // Its state is not made again: *.tfstate goes along.
  terraform: { when: /\.tf$/, made: [".terraform"] },
  cmake: { when: /(^|\/)CMakeLists\.txt$/, beside: ["build", "cmake-build-*"] },
  zig: { when: /(^|\/)build\.zig$/, made: [".zig-cache", "zig-cache", "zig-out"] },
  cloudflare: { when: /(^|\/)wrangler\.(toml|jsonc?)$/, again: "Cloudflare: wrangler login" },
  vercel: { when: /(^|\/)vercel\.json$/, again: "Vercel: vercel login" },
  firebase: { when: /(^|\/)(firebase\.json|\.firebaserc)$/, again: "Firebase: firebase login" },
  docker: { when: /(^|\/)((docker-)?compose[\w.-]*\.ya?ml|Dockerfile[\w.-]*)$/, again: "Docker volumes and the databases in them are not in the file: bring them with the database's own dump, if they matter" },
  github: { when: /^\.github\/workflows\//, again: "GitHub: gh auth login. The repository's secrets stay on GitHub" },
};

/** `*` within a name, `**` through folders. */
export const glob = (pattern) => new RegExp(`^${pattern.replace(/[.+^${}()|[\]\\?]/g, "\\$&").replace(/\*\*\/|\*\*|\*/g, (m) => (m === "**/" ? "(?:.*/)?" : m === "**" ? ".*" : "[^/]*"))}$`);

/** The technologies of these files. */
export const used = (files) => Object.entries(TECHNOLOGIES).filter(([, t]) => files.some((f) => t.when.test(f)) && (!t.also || files.some((f) => t.also.test(f)))).map(([name, t]) => ({ name, ...t }));

/**
 * Says of an ignored path whether a tool makes it again: `"sure"`, `"likely"` when its name could also be someone's own, or null.
 * `files` are those that git knows; `inside(folder)` the names in a folder, since a tool may also have written the file that shows it.
 */
export function madeBy(files, inside = () => []) {
  const techs = used(files);
  const named = techs.flatMap((t) => (t.beside ?? []).filter((b) => !b.includes("/")).map((b) => ({ is: glob(b), when: t.when })));
  const names = techs.flatMap((t) => (t.made ?? []).map((m) => glob(`**/${m}`)));
  const next = new Map();
  for (const t of techs)
    for (const f of t.beside ? files.filter((f) => t.when.test(f)) : []) {
      const dir = f.includes("/") ? f.slice(0, f.lastIndexOf("/") + 1) : "";
      if (!next.has(dir)) next.set(dir, new Set());
      for (const b of t.beside) next.get(dir).add(b);
    }
  const beside = [...next].flatMap(([dir, all]) => [...all].map((b) => ({ dir, is: glob(b) })));
  /** Git may ignore each file of such a folder rather than the folder. */
  return (whole) => {
    const parts = whole.split("/");
    let found = null;
    for (let i = 1; i <= parts.length && found !== "sure"; i++) found = one(parts.slice(0, i).join("/")) ?? found;
    return found;
  };
  function one(path) {
    if (MADE.test(path) || /(^|\/)\.cache$|\.(log|pid|sock)$/.test(path) || names.some((n) => n.test(path))) return "sure";
    if (beside.some(({ dir, is }) => path.startsWith(dir) && is.test(path.slice(dir.length)))) return "likely";
    const cut = path.lastIndexOf("/");
    const mine = named.filter((n) => n.is.test(path.slice(cut + 1)));
    return mine.length > 0 && inside(path.slice(0, Math.max(cut, 0))).some((f) => mine.some((n) => n.when.test(f))) ? "likely" : null;
  }
}
