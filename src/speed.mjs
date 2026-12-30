// What `forklift doctor` advises about the speed of builds. It is read as text: when the answer isn't certain, nothing is said.
import { existsSync, readFileSync, statSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join, relative } from "node:path";

const KEY = /"[^"]*"|'[^']*'|[\w-]+/g;
const keys = (path) => (path.match(KEY) ?? []).map((k) => k.replace(/^["']|["']$/g, ""));

/** Whether [profile.dev] of this Cargo.toml (or .cargo/config.toml) says how much to optimize this package, by itself or with others. */
export function optimizes(toml, name) {
  let table = [];
  for (const line of toml.split("\n")) {
    const header = /^\s*\[+([^\]]+)\]+\s*(#.*)?$/.exec(line);
    if (header) {
      table = keys(header[1]);
      continue;
    }
    // Tables may also stand on one line: `package = { libsqlite3-sys = { opt-level = 3 } }`.
    const inside = [table];
    for (const [, key, opens] of line.replace(/#.*/, "").matchAll(/((?:"[^"]*"|'[^']*'|[\w.-])+)\s*=\s*(\{)?|\}/g)) {
      if (!key) {
        inside.pop();
        continue;
      }
      const path = [...(inside.at(-1) ?? []), ...keys(key)];
      if (opens) inside.push(path);
      if (path[0] !== "profile" || path[1] !== "dev" || path.at(-1) !== "opt-level") continue;
      const of = path[2] === "package" ? path[3] : null;
      if (path.length === 3 || of === "*" || of === name || of?.startsWith(`${name}@`)) return true;
    }
  }
  return false;
}

/** Whether this Cargo.lock compiles SQLite: without `cc`, libsqlite3-sys takes the one of the system, which is optimized. */
export const compilesSqlite = (lock) => lock.split("[[package]]").some((p) => /^name = "libsqlite3-sys"$/m.test(p) && /^\s*"cc( [^"]*)?",?$/m.test(p));

/** JSON with comments and commas at the end, as TypeScript reads it. Null when it can't be read. */
function readConfig(file) {
  try {
    const plain = readFileSync(file, "utf8").replace(/^\uFEFF/, "")
      .replace(/("(?:\\.|[^"\\])*")|\/\/.*|\/\*[\s\S]*?\*\//g, (_, string) => string ?? "")
      .replace(/("(?:\\.|[^"\\])*")|,(?=\s*[}\]])/g, (_, string) => string ?? "");
    return JSON.parse(plain);
  } catch {
    return null;
  }
}

const isFile = (f) => statSync(f, { throwIfNoEntry: false })?.isFile() ?? false;

/** The file that `extends` names, or null: a package may not be installed here. */
function extended(from, name) {
  if (/^\.{0,2}\//.test(name)) {
    const file = name.startsWith("/") ? name : join(dirname(from), name);
    return [file, `${file}.json`].find(isFile) ?? null;
  }
  for (const wanted of [name, `${name}.json`, `${name}/tsconfig.json`])
    try {
      const file = createRequire(from).resolve(wanted);
      if (file.endsWith(".json")) return file;
    } catch {} // the next way to write it
  return null;
}

/** What a tsconfig says of this option, from "extends" too: its value, undefined when nothing does, or null when that can't be read. */
function option(file, name, depth = 0) {
  const config = depth < 10 ? readConfig(file) : null;
  if (!config) return null;
  if (config.compilerOptions?.[name] !== undefined) return config.compilerOptions[name];
  for (const base of [config.extends ?? []].flat().reverse()) { // the last one wins
    const from = extended(file, base);
    const value = from ? option(from, name, depth + 1) : null;
    if (value !== undefined) return value;
  }
  return undefined;
}

/** The tsconfig that `tsc` reads in this folder: the closest one above, inside the project. */
function closest(root, dir) {
  for (let at = dir; !relative(root, at).startsWith(".."); at = dirname(at)) if (isFile(join(at, "tsconfig.json"))) return join(at, "tsconfig.json");
  return null;
}

const RUNNERS = /^(npx|bunx|pnpm|yarn|bun|exec|run|cross-env|[A-Z_]+=\S*)$/;

/**
 * Whether each `tsc --noEmit` of a script, run in `dir`, keeps what it found for the next time. Null when there is none, or when it isn't certain.
 */
export function checksIncrementally(script, root, dir) {
  if (/[$`"'\\]|\bcd\s/.test(script)) return null; // another folder, or words that only the shell knows
  const answers = script.split(/&&|\|\||[;|&]/).map((command) => {
    const words = command.trim().split(/\s+/);
    const at = words.findIndex((w) => !RUNNERS.test(w));
    if (!/^(\S*\/)?tsc$/.test(words[at] ?? "")) return null;
    const args = words.slice(at + 1);
    const flags = args.map((a) => (a.startsWith("-") ? a.toLowerCase().replace(/^--/, "-") : ""));
    const has = (...names) => names.some((n) => flags.includes(`-${n}`));
    if (!has("noemit") || has("b", "build", "w", "watch")) return null;
    if (has("incremental", "i", "composite", "tsbuildinfofile")) return true;
    // With files to check, tsc reads no tsconfig. A word may also be the value of an option: that isn't certain.
    let project = null;
    for (let i = 0; i < args.length; i++) {
      if (/^-(p|project)$/.test(flags[i])) project = args[++i] ?? "";
      else if (!flags[i] && !/^(true|false)$/.test(args[i])) return null;
    }
    let file = project === null ? closest(root, dir) : join(dir, project);
    if (project !== null && !isFile(file)) file = join(file, "tsconfig.json");
    const config = file && readConfig(file);
    // One that only lists others checks nothing by itself.
    if (!config || (Array.isArray(config.files) && config.files.length === 0 && !config.include)) return null;
    const [incremental, composite] = [option(file, "incremental"), option(file, "composite")];
    if (incremental === null || composite === null) return null;
    // "incremental": false is a decision, and "composite" turns it on by itself.
    return incremental !== undefined || composite === true;
  }).filter((a) => a !== null);
  return answers.length === 0 ? null : answers.every(Boolean);
}

/** `[{ ok, what, guide, todo }]` for a project with these files, those that git has. */
export function speedAdvice(root, files) {
  const text = (f) => (existsSync(join(root, f)) ? readFileSync(join(root, f), "utf8") : "");
  const out = [];
  const rust = files.filter((f) => /(^|\/)Cargo\.lock$/.test(f) && compilesSqlite(text(f))).map((f) => f.replace(/Cargo\.lock$/, "")).filter((d) => text(`${d}Cargo.toml`));
  /** Cargo also reads the profiles of .cargo/config.toml, there and in the folders above. */
  const settingsOf = (d) => {
    const above = d.split("/").slice(0, -1).map((_, i, all) => `${all.slice(0, i + 1).join("/")}/`);
    return [`${d}Cargo.toml`, ...["", ...above].flatMap((a) => [`${a}.cargo/config.toml`, `${a}.cargo/config`])];
  };
  const slow = rust.filter((d) => !settingsOf(d).some((f) => optimizes(text(f), "libsqlite3-sys"))).map((d) => `${d}Cargo.toml`);
  if (rust.length > 0) out.push({
    ok: slow.length === 0, what: "Rust debug builds optimize SQLite", guide: "technologies",
    todo: `Tests that open a database may be much slower without it. Add to ${slow.join(", ")}: [profile.dev.package.libsqlite3-sys], and under it opt-level = 3. Measure the tests before and after.`,
  });
  const checks = files.filter((f) => /(^|\/)package\.json$/.test(f)).flatMap((f) => {
    const script = readConfig(join(root, f))?.scripts?.typecheck;
    const ok = typeof script === "string" ? checksIncrementally(script, root, dirname(join(root, f))) : null;
    return ok === null ? [] : [{ f, ok }];
  });
  const whole = checks.filter((c) => !c.ok).map((c) => c.f);
  if (checks.length > 0) out.push({
    ok: whole.length === 0, what: "Type checks are incremental", guide: "technologies",
    todo: `Add to tsc in "typecheck" of ${whole.join(", ")}: --incremental --tsBuildInfoFile node_modules/.cache/tsc.tsbuildinfo (another file for each tsconfig). Measure after a real edit.`,
  });
  return out;
}
