// What a project needs and git doesn't hold: found by itself, from its technologies, its files and the home folder. What can't be told is
// `undecided`, never left out in silence. `forklift export` packs it (move.mjs).
import { existsSync, lstatSync, readdirSync, readFileSync, realpathSync } from "node:fs";
import { homedir } from "node:os";
import { basename, dirname, extname, join, normalize, relative, sep } from "node:path";
import { git, readJson, tryGit, worktrees } from "./project.mjs";
import { glob, madeBy, used } from "./technologies.mjs";

const LARGE = 50 * 1024 ** 2;
/** Files that hold a key or a password, by their name. */
export const KEYLIKE = /(\.(p8|p12|pfx|jks|keystore|pem|key|ppk|mobileprovision|provisionprofile|age|asc|kdbx)|^(keystore|key|signing|secrets?|credentials)\.(properties|json|ya?ml|toml|txt)|^(client_secret|service[-_]?account|google-services|GoogleService-Info)[^/]*\.(json|plist)|^\.env(\.(?!example$|sample$|template$|dist$)[^/]+)?|^\.(npmrc|netrc|pypirc))$/i;
const ENV = /(^|\/)(\.env(\.[^/]+)?|\.envrc|[^/]*\.properties|[^/]*\.env)$/;
// Of the tools and the system: each computer has its own. What a project keeps there is found by its name or its technology.
const COMMON = /^(Library|Applications|\.(cargo|rustup|cache|config|local|npm|nvm|pnpm-store|yarn|bun|deno|volta|asdf|pyenv|rbenv|sdkman|gradle|m2|android|cocoapods|docker|orbstack|colima|claude|codex|cursor|vscode|agents|ssh|gnupg|aws|kube|oh-my-zsh|zshrc|bashrc|bash_profile|profile|zprofile|gitconfig|Trash|npmrc|netrc))(\/|$)/;
const GENERIC = new Set(["app", "web", "site", "server", "api", "client", "core", "main", "test", "tests", "docs", "project", "website", "backend", "frontend", "mobile", "desktop", "demo", "example", "tauri-app", "key", "keys", "update"]);

const slashed = (path) => path.split(sep).join("/");
/** A path in the home folder as `~/…`, which is right on every computer; null outside it. */
export const short = (path) => {
  const from = slashed(relative(homedir(), path));
  return from && !from.startsWith("../") && from !== ".." && !from.startsWith("/") ? `~/${from}` : null;
};
export const long = (path) => (path.startsWith("~/") ? join(homedir(), path.slice(2)) : path);
/** Where Claude Code keeps what it remembers of the project at `root`. */
export const memoryOf = (root) => join(homedir(), ".claude", "projects", root.replace(/[^A-Za-z0-9]/g, "-"), "memory");

const names = (list) => {
  const all = list.map((s) => glob(s.replace(/\/+$/, "")));
  // A folder named there stands for all that it holds.
  return (path) => {
    for (let d = path.replace(/\/+$/, ""); d && d !== "." && d !== "~" && d !== "/"; d = dirname(d)) if (all.some((a) => a.test(d))) return true;
    return false;
  };
};
const kindOf = (path) => {
  try {
    return lstatSync(path);
  } catch {
    return null;
  }
};
const listed = (dir) => {
  try {
    return readdirSync(dir, { withFileTypes: true });
  } catch (e) {
    // The system may not let anyone look into a folder of the home: what is there can't be found.
    if (["EACCES", "EPERM", "ENOENT", "ENOTDIR"].includes(e.code)) return [];
    throw e;
  }
};

/** The files in `path`, itself when it is one. `leave(path)`: not that one. `strict`: a folder that can't be read is an error. */
export function* filesIn(path, leave = () => false, strict = false) {
  const s = kindOf(path);
  if (!s || leave(path)) return;
  if (s.isFile() || s.isSymbolicLink()) yield { path, size: s.isFile() ? s.size : 0 };
  else if (s.isDirectory()) for (const e of (strict ? readdirSync(path) : listed(path).map((e) => e.name)).sort()) yield* filesIn(join(path, e), leave, strict);
}

/** The ignored entries of the checkout `dir`, a folder once: `{ path, folder }`. */
const ignoredIn = (dir) => git(dir, "ls-files", "-oi", "--exclude-standard", "--directory", "-z").split("\0").filter(Boolean).map((f) => ({ path: f.replace(/\/$/, ""), folder: f.endsWith("/") }));

/** What git ignores in `dir`: `{ files, skipped, asks }`. */
function ignored(p, dir, tracked) {
  const { settings } = p;
  const made = madeBy(tracked, (folder) => listed(join(dir, folder)).map((e) => e.name));
  const keep = names(settings.transfer.keep);
  const skip = names(settings.transfer.skip);
  const outputs = names([...settings.warm, ...Object.values(settings.tasks).flatMap((t) => t.outputs ?? [])]);
  const lanes = settings.folder.replace(/\/+$/, "");
  const files = [];
  const skipped = [];
  const asks = [];
  const visit = (path) => {
    const at = join(dir, path);
    const s = kindOf(at);
    if (!s || path === lanes || path === ".git") return [];
    const why = keep(path) ? null : skip(path) ? "skip" : outputs(path) ? "output" : made(path);
    if (why) {
      skipped.push({ path, why });
      // A folder named `build` or `dist` may hold more than builds.
      if (why === "likely" || why === "output")
        for (const f of s.isDirectory() ? filesIn(at, (x) => basename(x) === "node_modules") : [])
          if (KEYLIKE.test(basename(f.path)) && !skip(slashed(relative(dir, f.path))) && !/(^|\/)debug\.keystore$|(^|\/)(intermediates|_deps|deps|fixtures|testdata)\//.test(slashed(f.path)))
            asks.push({ what: slashed(relative(dir, f.path)), why: "looks like a key, in a folder of builds", todo: "keep" });
      return [];
    }
    if (s.isFile() || s.isSymbolicLink()) return [{ path, at, size: s.isFile() ? s.size : 0 }];
    if (!s.isDirectory()) return [];
    if (existsSync(join(at, ".git")) && !keep(path)) {
      asks.push({ what: path, why: "is a repository of its own", todo: "keep-or-skip" });
      return [];
    }
    const inside = listed(at).map((e) => e.name).sort().map((n) => ({ name: `${path}/${n}`, files: visit(`${path}/${n}`) }));
    return inside.flatMap((i) => i.files);
  };
  for (const { path } of ignoredIn(dir)) {
    const found = visit(path);
    const open = found.filter((f) => !keep(f.path));
    const size = open.reduce((n, f) => n + f.size, 0);
    if (size > LARGE) {
      // The folder that weighs, not all that is around it.
      let at = path;
      for (;;) {
        const parts = new Map();
        for (const f of open) if (f.path.startsWith(`${at}/`)) {
          const next = `${at}/${f.path.slice(at.length + 1).split("/")[0]}`;
          parts.set(next, (parts.get(next) ?? 0) + f.size);
        }
        const [most] = [...parts].sort((a, b) => b[1] - a[1]);
        if (!most || most[1] < size * 0.9) break;
        at = most[0];
      }
      asks.push({ what: at, why: `is large (${mb(size)}), and may be made again`, todo: "keep-or-skip" });
    }
    files.push(...found);
  }
  return { files, skipped, asks };
}
export const mb = (bytes) => (bytes < 1024 ? `${bytes} B` : bytes < 1024 ** 2 ? `${Math.round(bytes / 1024)} KB` : bytes < 1024 ** 3 ? `${(bytes / 1024 ** 2).toFixed(1)} MB` : `${(bytes / 1024 ** 3).toFixed(1)} GB`);

/** How the project is called: its folder, its packages, its apps. Not names that any project could have. */
function calledAs(root, tracked) {
  const found = [basename(root)];
  for (const f of tracked) {
    if (/(^|\/)package\.json$/.test(f)) found.push(...(readJson(join(root, f))?.name ?? "").replace(/^@/, "").split("/"));
    if (/(^|\/)tauri\.conf\.json$/.test(f)) found.push(readJson(join(root, f))?.productName ?? "");
  }
  const plain = found.map((n) => String(n).toLowerCase().replace(/[^\p{L}\p{N}]+/gu, "-").replace(/^-|-$/g, ""));
  return [...new Set(plain)].filter((n) => n.length >= 3 && !n.split("-").every((w) => GENERIC.has(w)));
}

/**
 * Keys in the home folder: `{ mine, folders, others }`. Those named after the project are its own; `folders` are too, but hold more than
 * keys; `others` are in the places of its technologies.
 */
function keysAtHome(root, tracked) {
  const home = homedir();
  const called = calledAs(root, tracked);
  const own = (name) => called.some((c) => `-${name.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, "-")}-`.includes(`-${c}-`));
  const places = [...new Set(used(tracked).flatMap((t) => t.keys ?? []))].map((k) => join(home, k));
  const mine = new Set();
  const others = new Set();
  const folders = new Set();
  const look = (dir, depth, { ours = false, place = false } = {}) => {
    const all = listed(dir);
    if (dir !== home && all.some((e) => e.name === ".git")) return; // another project, or this one
    const plain = all.filter((e) => e.isFile()).map((e) => e.name);
    // Beside a key: its public half, its password, what was written about it.
    if (ours && plain.some((n) => KEYLIKE.test(n))) return void (all.length === plain.length && plain.length <= 20 ? mine : folders).add(dir);
    for (const n of plain.filter((n) => KEYLIKE.test(n))) {
      if (own(n)) {
        const stem = n.slice(0, -extname(n).length);
        for (const o of plain) if (o === n || o.startsWith(`${n}.`) || o.startsWith(`${stem}.`)) mine.add(join(dir, o));
      } else if (place) others.add(join(dir, n));
    }
    if (depth === 0) return;
    for (const e of all) {
      const at = join(dir, e.name);
      if (!e.isDirectory() || e.name === "node_modules" || places.includes(at) || COMMON.test(slashed(relative(home, at)))) continue;
      look(at, depth - 1, { ours: ours || own(e.name), place });
    }
  };
  for (const at of places) look(at, 2, { place: true });
  look(home, 2);
  return { mine: [...mine].sort(), folders: [...folders].sort(), others: [...others].sort() };
}

/** Paths of the home folder that the project's own text names, and that exist: `[{ path, by }]`. */
function named(root, here, tracked, packed) {
  const home = homedir();
  const found = new Map();
  const add = (raw, by, from) => {
    let at = raw.replace(/^(~|\$HOME|\$\{HOME\})(?=\/)/, home).replace(/[.,;:]+$/, "");
    if (from && /^\.\.?\//.test(at)) at = join(from, at);
    at = normalize(at).replace(/\/+$/, "");
    const inHome = short(at);
    if (!inHome || COMMON.test(inHome.slice(2)) || found.has(at)) return;
    if (at === root || at.startsWith(`${root}/`) || root.startsWith(`${at}/`) || !existsSync(at)) return;
    // A folder such as ~/Downloads says nothing.
    if (!inHome.slice(2).includes("/") && /^(Desktop|Documents|Downloads|Movies|Music|Pictures|Public)$/.test(inHome.slice(2))) return;
    // Another project comes with git.
    for (let d = at; d.length > home.length; d = dirname(d)) if (existsSync(join(d, ".git"))) return;
    found.set(at, by);
  };
  const PATHS = String.raw`(~|\$HOME|\$\{HOME\}|${home.replace(/[.+*?^${}()|[\]\\]/g, "\\$&")})/[A-Za-z0-9._@+/-]+`;
  for (const l of (tryGit(here, "grep", "-zIoE", "-e", PATHS, "--", ".", ":!forklift.json") ?? "").split("\n")) {
    const cut = l.indexOf("\0");
    if (cut > 0) add(l.slice(cut + 1).replace(/^\d+\0/, ""), l.slice(0, cut));
  }
  for (const f of packed.filter((f) => ENV.test(f.path) && f.size < 1 << 20)) {
    const text = readFileSync(f.at, "utf8");
    for (const [, , value] of text.matchAll(/^\s*(?:export\s+)?([\w.-]+)\s*[=:]\s*["']?([^"'\n#]+)/gm)) if (/^(~|\$HOME|\$\{HOME\}|\/|\.\.?\/)/.test(value.trim())) add(value.trim(), f.path, dirname(f.at));
  }
  return [...found].map(([path, by]) => ({ path, by }));
}

/** The secrets that the workflows on the server use. Their values can't be read back from there. */
function secretsOf(here, tracked) {
  const found = new Set();
  for (const f of tracked.filter((f) => /^\.github\/(workflows|actions)\/.*\.ya?ml$/.test(f) && existsSync(join(here, f))))
    for (const [, name] of readFileSync(join(here, f), "utf8").matchAll(/\bsecrets\.([A-Za-z_]\w*)/g)) if (name !== "GITHUB_TOKEN") found.add(name);
  return [...found].sort();
}

/**
 * All that would go: `{ files, home, memory, skipped, asks, again }`. `files` are those that git ignores, `home` those outside the
 * project, `asks` what nobody decided on: `{ what, why, todo }`.
 */
export function gather(p) {
  const { transfer } = p.settings;
  const tracked = git(p.here, "ls-files", "-z").split("\0").filter(Boolean);
  const main = ignored(p, p.root, tracked);
  const asks = [...main.asks];
  const skip = names(transfer.skip);

  // Work goes on in the worktrees of the tasks: a file that is only there would be missed.
  for (const { dir } of worktrees(p.root).slice(1)) {
    const branch = tryGit(dir, "branch", "--show-current");
    if (!branch || !existsSync(dir)) continue;
    const { files } = ignored(p, dir, tracked);
    // The highest folder that the main checkout doesn't have stands for its files.
    const missing = (path) => {
      if (existsSync(join(p.root, path))) return null;
      const up = dirname(path);
      return up === "." || existsSync(join(p.root, up)) ? path : missing(up);
    };
    for (const what of new Set(files.map((f) => missing(f.path)).filter(Boolean))) asks.push({ what, why: `is only in the worktree of ${branch}`, todo: "copy-or-skip" });
  }

  const wanted = transfer.files.map(long);
  const { mine, folders, others } = keysAtHome(p.root, tracked);
  const covers = (list, path) => list.some((w) => path === w || path.startsWith(`${w}/`));
  for (const w of wanted) if (!existsSync(w)) asks.push({ what: short(w) ?? w, why: '"files" names it, and it doesn\'t exist', todo: "gone" });
  const paths = [...wanted];
  for (const m of mine) if (!covers(paths, m) && !skip(short(m))) paths.push(m);
  const partly = (path) => paths.some((w) => w.startsWith(`${path}/`)) || transfer.skip.some((s) => s.startsWith(`${short(path)}/`));
  for (const o of others) if (!covers(paths, o) && !skip(short(o))) asks.push({ what: short(o), why: "is a key where this project's tools keep theirs, but not named after it", todo: "files-or-skip" });
  for (const f of folders) if (!covers(paths, f) && !skip(short(f)) && !partly(f)) asks.push({ what: short(f), why: "is named after this project, and holds a key and more", todo: "files-or-skip" });
  for (const { path, by } of named(p.root, p.here, tracked, main.files))
    if (!covers(paths, path) && !skip(short(path)) && !partly(path) && !asks.some((a) => a.what === short(path) || a.what.startsWith(`${short(path)}/`))) asks.push({ what: short(path), why: `${by} names it`, todo: "files-or-skip" });

  for (const name of secretsOf(p.here, tracked)) if (!(name in transfer.secrets)) asks.push({ what: name, why: "a secret of the workflows, which can't be read back from the server", todo: "secrets" });
  for (const [name, from] of Object.entries(transfer.secrets))
    if (from.startsWith("~/")) {
      if (!existsSync(long(from))) asks.push({ what: from, why: `"secrets" says that ${name} is there, and it doesn't exist`, todo: "gone" });
      else if (!covers(paths, long(from))) paths.push(long(from));
    }

  const home = [];
  const seen = new Set();
  for (const w of paths) for (const f of filesIn(w, (x) => basename(x) === ".DS_Store" || (short(x) !== null && !wanted.includes(x) && skip(short(x))), true)) {
    if (seen.has(f.path)) continue;
    seen.add(f.path);
    home.push({ path: short(f.path), at: f.path, size: f.size });
  }
  const at = memoryOf(p.root);
  const memory = [...filesIn(at)].map((f) => ({ path: slashed(relative(at, f.path)), at: f.path, size: f.size }));
  const once = new Map(asks.map((a) => [a.what, a]));
  return { files: main.files, home, memory, skipped: main.skipped, asks: [...once.values()], again: used(tracked).map((t) => t.again).filter(Boolean) };
}

const TODO = {
  keep: 'name it in "keep", or in "skip" when it isn\'t needed',
  "keep-or-skip": 'name it in "keep" to take it along, or in "skip" when it can be made again',
  "copy-or-skip": 'copy it to the main checkout, or name it in "skip"',
  "files-or-skip": 'name it in "files" when this project uses it, or in "skip"',
  secrets: 'say in "secrets" where its original is: "~/<file>", which then goes along, or in words',
  gone: "correct it",
};
/** What is undecided, as text, by what to do. */
export function asked(asks) {
  const by = Map.groupBy(asks, (a) => a.todo);
  return [...by].map(([todo, all]) => `${TODO[todo]}:\n${[...Map.groupBy(all, (a) => a.why)].map(([why, same]) => (same.length > 3 || todo === "secrets" ? `  ${same.map((a) => a.what).join(", ")}\n    ${why}` : same.map((a) => `  ${a.what}: ${why}`).join("\n"))).join("\n")}`).join("\n");
}

const DOES = "export|import|pack|unpack|backup|restore|bundle|unbundle|transfer|migrate|save|archive|collect|move";
const WHAT = "env|envs|dotenv|secret|secrets|key|keys|credentials|certs|certificates|machine|computer|laptop|project|untracked|ignored";
const NAMED = new RegExp(`(^|-)(${DOES})-(.*-)?(${WHAT})(-|$)|(^|-)(${WHAT})-(.*-)?(${DOES})(-|$)`);
// On one line: a tool that packs or encrypts, and what is secret.
const PACKS = /\b(zip|tar|gpg|age|7z|openssl +enc)\b.*(\.env\b(?!\.example)|\bsecrets?\b|\.p8\b|\.p12\b|\.keystore\b|\.jks\b)/;
const words = (name) => name.replace(/([a-z])([A-Z])/g, "$1-$2").toLowerCase().replace(/[^a-z0-9]+/g, "-");

/** Scripts with which the project already takes its files that git doesn't hold elsewhere: `[{ name, where }]`. */
export function similar(root) {
  const tracked = git(root, "ls-files", "-z").split("\0").filter(Boolean);
  const text = (f) => {
    const s = kindOf(join(root, f));
    return s?.isFile() && s.size < 1 << 18 ? readFileSync(join(root, f), "utf8") : "";
  };
  const packs = (t) => t.split("\n").some((l) => !/^\s*(#|\/\/|\*)|--exclude/.test(l) && PACKS.test(l));
  const found = [];
  const add = (name, where, body) => {
    if (/\bforklift +(export|import)\b/.test(body)) return;
    if (NAMED.test(words(name)) || packs(body)) found.push({ name, where });
  };
  for (const f of tracked) {
    if (/(^|\/)package\.json$/.test(f)) for (const [name, run] of Object.entries(readJson(join(root, f))?.scripts ?? {})) add(name, f, String(run));
    else if (/(^|\/)(GNUm|M|m)akefile$|(^|\/)\.?justfile$/.test(f)) for (const [, name, body] of text(f).matchAll(/^([\w-]+)[^\n:=]*:(?!=)[^\n]*\n((?:[ \t]+[^\n]*\n?)*)/gm)) add(name, f, body);
    else if (/(^|\/)(scripts?|bin|tools|hack)\/[^/]+$/.test(f) && /(^|\/)[^/.]+$|\.(sh|bash|zsh|ps1|m?js|cjs|ts|mts|py|rb|php)$/.test(f) && !/\.(test|spec)\./.test(f)) add(basename(f).replace(/\.\w+$/, ""), f, text(f));
  }
  return found;
}

/** The question to the person when the project has something similar, once: null when there is nothing, or it was answered. */
export function takeover(root, settings) {
  if (settings.transfer.own !== undefined) return null;
  const found = similar(root);
  if (found.length === 0) return null;
  return `this project seems to have its own way to take keys and files that git doesn't hold to another computer: ${found.map((f) => `${f.name} (${f.where})`).join(", ")}. Read it, then ASK THE PERSON whether forklift export and import should take over (forklift guide transfer). No answer yet: change nothing`;
}
