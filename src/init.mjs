// `forklift init`: reads what a project is made of, and writes the least that it needs. What exists already
// is kept. The first time, it also removes what earlier ways of working left (tidy.mjs).
import { existsSync, lstatSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { pointer } from "./guide.mjs";
import { git, pace, project, readJson, Refused, settings, tryGit } from "./project.mjs";
import { tidy } from "./tidy.mjs";
import { takeover } from "./transfer.mjs";

const BEGIN = "<!-- forklift: begin (forklift init writes this part again) -->";
const END = "<!-- forklift: end -->";

// The names that projects give to their own checks.
const OWN = { check: ["check", "verify", "validate"], related: ["test:related", "test:affected", "test:changed"], all: ["test:full", "test:all"] };

/** What the project uses, from the files that git knows: `{ presets, install, warm, builds, tasks, check, full }`. */
export function detect(root) {
  const files = git(root, "ls-files").split("\n");
  const has = (name) => files.includes(name);
  const folders = (name) => files.filter((f) => f === name || f.endsWith(`/${name}`)).map((f) => f.slice(0, -name.length));
  const presets = [];
  const warm = new Set();
  const install = [];
  const builds = [];
  const tasks = {};
  const packages = folders("package.json").map((dir) => ({ dir, json: readJson(join(root, dir, "package.json")) ?? {} }));
  const top = packages.find((p) => p.dir === "")?.json;
  const pm = has("pnpm-lock.yaml") ? "pnpm" : has("yarn.lock") ? "yarn" : has("bun.lock") || has("bun.lockb") ? "bun" : has("package-lock.json") ? "npm" : null;
  if (pm) presets.push(pm);
  const uses = (dep) => packages.filter((p) => p.json.dependencies?.[dep] || p.json.devDependencies?.[dep]);
  // Without a lock file there is nothing to install from, but the commands are there.
  const runner = pm ?? (top ? "npm" : null);
  for (const [dep, preset, dirs] of [
    ["vite", "vite", ["node_modules/.vite"]],
    ["next", "next", [".next"]],
    ["nuxt", "nuxt", [".nuxt", ".output"]],
  ]) {
    const users = uses(dep);
    if (users.length === 0) continue;
    if (users.some((u) => u.dir === "")) presets.push(preset);
    for (const u of users) if (u.dir) for (const d of dirs) warm.add(`${u.dir}${d}`);
  }
  if (runner)
    for (const name of ["lint", "typecheck", "test"])
      if (top?.scripts?.[name]) tasks[name] = { run: `${runner} run ${name}`, ...(name === "test" ? { heavy: true } : {}) };
  // The finished build of the project itself, made once for every worktree. Not Next's: its folder also holds unfinished work.
  const nuxt = files.find((f) => /^nuxt\.config\.\w+$/.test(f));
  const built = nuxt ? ".output" : uses("vite").some((u) => u.dir === "") && !uses("next").length ? "dist" : null;
  if (pm && built && top?.scripts?.build && tryGit(root, "check-ignore", "-q", built) !== null)
    tasks.build = { run: `${pm} run build`, inputs: ["."], outputs: [built], heavy: true };
  if (pm && nuxt) install.push({ when: [nuxt], run: `${pm === "npm" ? "npx --no" : `${pm} exec`} nuxt prepare` });
  // The workspace's folder, not each of its packages: that is where the lock file is.
  const rust = folders("Cargo.lock");
  if (rust.length > 0) presets.push("cargo");
  for (const dir of rust) {
    warm.add(`${dir}target`);
    builds.push({ kind: "cargo", at: dir.replace(/\/$/, "") });
    const at = dir ? ` --manifest-path ${dir}Cargo.toml` : "";
    const id = dir ? `-${dir.replace(/\/$/, "").replace(/\W+/g, "-")}` : "";
    const inputs = [dir || "."];
    const tools = ["rustc -vV"];
    tasks[`clippy${id}`] = { run: `cargo clippy${at} --workspace --all-targets -- -D warnings`, inputs, tools, heavy: true };
    tasks[`cargo-test${id}`] = { run: `cargo test${at} --workspace`, heavy: true };
  }
  if (has("go.mod")) {
    presets.push("go");
    tasks["go-test"] = { run: "go vet ./... && go test ./...", heavy: true };
  }
  if (has("uv.lock")) {
    presets.push("uv");
    tasks.pytest = { run: "uv run pytest", heavy: true };
  }
  if (has("composer.lock")) {
    presets.push("composer");
    if (has("phpunit.xml") || has("phpunit.xml.dist")) tasks.phpunit = { run: "vendor/bin/phpunit", heavy: true };
  }
  // What shows the result of a task: these all take the port in the same way.
  const web = top?.scripts?.dev && ["nuxt", "next", "vite"].some((d) => uses(d).some((u) => u.dir === ""));
  const demo = web ? { run: `${runner} run dev ${runner === "npm" ? "-- " : ""}--port $FORKLIFT_PORT` } : null;
  return { presets, install, warm: [...warm], builds, demo, ...lists(tasks, runner, top?.scripts ?? {}) };
}

/**
 * What is checked before landing, and what in the full run. A project with checks of its own knows best what a change
 * needs: those come before landing, and the slow tasks found here wait for the full run. Nothing is left out of both.
 */
function lists(tasks, runner, scripts) {
  const own = (kind) => OWN[kind].find((name) => runner && scripts[name]);
  const names = Object.keys(tasks);
  if (!own("check") && !own("related")) {
    if (own("all")) tasks[own("all")] = { run: `${runner} run ${own("all")}`, heavy: true };
    return { tasks, check: names, full: own("all") ? [...names, own("all")] : [] };
  }
  const first = ["check", "related"].map(own).filter(Boolean);
  for (const name of [...first, own("all")].filter(Boolean)) tasks[name] = { run: `${runner} run ${name}`, heavy: true };
  const light = names.filter((n) => !tasks[n].heavy);
  return { tasks, check: [...light, ...first], full: [...names, ...first.slice(0, own("check") ? 1 : 0), ...(own("all") ? [own("all")] : [])] };
}

/** Where the project already has its worktrees, or the usual place. */
function folderOf(root) {
  const claude = join(".claude", "worktrees");
  return existsSync(join(root, claude)) || tryGit(root, "check-ignore", "-q", `${claude}/x`) !== null ? ".claude/worktrees" : ".worktrees";
}

// Also as an earlier name of forklift wrote it.
const BLOCK = /<!-- (forklift|worklane): begin\b[^\n]*-->[\s\S]*?<!-- \1: end -->/g;

/** Puts `block` in a file that agents read, in place of what an earlier version wrote there, once. Null: takes it out. */
export function withRules(text, block) {
  const whole = block && `${BEGIN}\n${block}\n${END}`;
  let there = false;
  const out = text.replace(BLOCK, () => {
    if (there || !whole) return "\0";
    there = true;
    return whole;
  }).replace(/\n*\0\n*/g, "\n\n");
  if (there || !whole) return out === text ? text : `${out.trim()}\n`;
  return `${text.trimEnd()}${text.trim() ? "\n\n" : ""}${whole}\n`;
}

/** The files that agents read, and whether the text goes there: not in one that only brings the other in. */
function readByAgents(root) {
  const all = ["AGENTS.md", "CLAUDE.md"].filter((f) => existsSync(join(root, f)));
  const files = all.length > 1 ? all.filter((f) => !lstatSync(join(root, f)).isSymbolicLink()) : all;
  if (files.length === 0) return [{ file: "AGENTS.md", before: "", wanted: true }];
  return files.map((file) => {
    const before = readFileSync(join(root, file), "utf8");
    return { file, before, wanted: !(files.length > 1 && file === "CLAUDE.md" && /^\s*@(\.\/)?AGENTS\.md\s*$/m.test(before)) };
  });
}

/** The lines of the project's own text that also speak of forklift's commands. */
const alsoSaid = (text) => {
  const outside = text.replace(BLOCK, (b) => b.replace(/[^\n]/g, ""));
  return outside.split("\n").flatMap((l, i) => (/`forklift [a-z]+/.test(l) ? [i + 1] : []));
};

// Monitor by its name: a hook for Bash alone hears of it too, but as "Bash", and can't tell them apart.
const HOOKED = { SessionStart: "startup|resume|clear|compact", PreToolUse: "Bash|Monitor", PostToolUse: "", Notification: "", Stop: undefined };
// Claude Code runs hooks in a plain `sh`, which reads no profile: it often lacks the folders of forklift and Node, and the
// hooks would then do nothing. So the usual ones are added, after those that are there. Nothing happens where forklift
// isn't installed; without Node, the person hears it when a session begins.
const FOLDERS = ["$HOME/.local/bin", "/opt/homebrew/bin", "/usr/local/bin", "$HOME/.volta/bin", "$HOME/.asdf/shims", "$HOME/.local/share/mise/shims", "$HOME/.local/share/fnm/aliases/default/bin"];
const NVM = ["2[2-9]", "[3-9][0-9]"].map((v) => `"$HOME"/.nvm/versions/node/v${v}.*/bin`);
const HOOK = `for d in ${[...FOLDERS.map((f) => `"${f}"`), ...NVM].join(" ")}; do PATH="$PATH:$d"; done; export PATH; command -v forklift >/dev/null 2>&1 || exit 0; if command -v node >/dev/null 2>&1; then forklift hook || true; elif grep -q '"SessionStart"'; then echo '{"systemMessage":"The hooks of forklift do not run: they find no Node. Nothing keeps an agent from staying silent here."}'; fi`;
const OURS = /\bforklift hook\b/; // also as an earlier version wrote it

// Claude Code then moves a command that still runs after this time to the background, without stopping it: the agent can speak
// again. With the time after which the hook reminds it, that stays under the limit (`pace`).
const APART = "CLAUDE_CODE_AUTO_BACKGROUND_TIMEOUT_MS";

/** Puts the hooks in Claude Code's settings of the project, beside those that are there. `progress`: as in forklift.json. */
export function withHooks(settings, progress = null) {
  const out = structuredClone(settings ?? {});
  // The file is everybody's: not what one person chose for themselves.
  const { background } = pace({ progress }, {});
  // A value of the project's own stays, until the project says it in forklift.json.
  if (progress === null) out.env = { [APART]: String(background), ...out.env };
  else if (background !== null) out.env = { ...out.env, [APART]: String(background) };
  else if (out.env) {
    delete out.env[APART];
    if (Object.keys(out.env).length === 0) delete out.env;
  }
  out.hooks ??= {};
  for (const [event, matcher] of Object.entries(HOOKED)) {
    const list = (out.hooks[event] ??= []);
    const mine = list.find((g) => g.hooks?.some((h) => OURS.test(h.command)));
    if (mine) {
      for (const h of mine.hooks) if (OURS.test(h.command)) h.command = HOOK;
      // An earlier version asked for less. Not when a hook of the project's own stands beside it.
      if (matcher !== undefined && mine.hooks.length === 1) mine.matcher = matcher;
      continue;
    }
    list.push({ ...(matcher === undefined ? {} : { matcher }), hooks: [{ type: "command", command: HOOK, timeout: 20 }] });
  }
  return out;
}

/** The files that forklift copies into a project and that aren't those of this version: `{ files: [{ file, text, what }], notes }`. */
export function copies(root, { hooks = true, flow = true, progress = null } = {}) {
  const files = [];
  const notes = [];
  for (const { file, before, wanted } of readByAgents(root)) {
    const text = withRules(before, wanted ? pointer({ flow }) : null);
    if (text === before) continue;
    files.push({ file, text, what: "where the agents find the rules" });
    const own = alsoSaid(text);
    if (own.length > 0) notes.push(`${file}: the project's own text also speaks of forklift's commands (line ${own.join(", ")}). Read it: what repeats \`forklift rules\` can go, what says something else is to be decided`);
  }
  if (hooks) {
    const file = ".claude/settings.json";
    const now = existsSync(join(root, file)) ? readJson(join(root, file)) : {};
    // Someone's own settings are never written over.
    if (now === null) notes.push(`${file}: is not valid JSON, so it has no hooks yet. Repair it, then: forklift init`);
    else if (JSON.stringify(withHooks(now, progress)) !== JSON.stringify(now)) files.push({ file, text: `${JSON.stringify(withHooks(now, progress), null, 2)}\n`, what: "the hooks for Claude Code" });
  }
  return { files, notes };
}

export function write(root, files) {
  for (const { file, text } of files) {
    mkdirSync(dirname(join(root, file)), { recursive: true });
    writeFileSync(join(root, file), text);
  }
}

/** `hooks`: as the settings say, unless given. `clean`: also in a project that is set up already. `keep`: never. */
export async function init(cwd, { hooks, clean = false, keep = false } = {}) {
  const root = tryGit(cwd, "rev-parse", "--show-toplevel");
  if (!root) throw new Refused("Not in a git repository: run git init and make a first commit, then again.");
  if (tryGit(root, "rev-parse", "HEAD") === null) throw new Refused("Make a first commit, then again: worktrees are made from one.");
  const said = [];
  const file = join(root, "forklift.json");
  const first = !existsSync(file);
  if (!first) said.push("forklift.json: kept as it is");
  else {
    const { presets, install, warm, builds, tasks, check, full, demo } = detect(root);
    const folder = folderOf(root);
    const main = ["main", "master"].find((b) => tryGit(root, "rev-parse", "--verify", "-q", `refs/heads/${b}`)) ?? git(root, "branch", "--show-current");
    writeFileSync(file, `${JSON.stringify({ main, folder, worktrees: 4, places: 2, presets, install, warm, builds, tasks, check, ...(full.length > 0 ? { full } : {}), ...(demo ? { demo } : {}), ...(hooks === false ? { hooks } : {}) }, null, 2)}\n`);
    said.push(`forklift.json: ${presets.join(", ") || "no known technology"}; checks: ${check.join(", ") || "none found, write them"}${full.length > 0 ? `; full run: ${full.join(", ")}` : ""}`);
  }
  if (first) said.push(readJson(file).demo ? `Demo: ${readJson(file).demo.run}` : 'No demo found: if a program can show a result to the person, name it in "demo"');
  const remote = first ? (readJson(file).full ?? []).filter((n) => OWN.all.includes(n)) : [];
  for (const n of remote) said.push(`Look at "${n}": if it only starts the tests on a server, take it out of "full", which would pass without running them`);
  const folder = (readJson(file)?.folder ?? ".worktrees").replace(/\/$/, "");
  if (tryGit(root, "check-ignore", "-q", `${folder}/x`) === null) {
    const ignore = join(root, ".gitignore");
    const now = existsSync(ignore) ? readFileSync(ignore, "utf8") : "";
    writeFileSync(ignore, `${now}${now && !now.endsWith("\n") ? "\n" : ""}/${folder}/\n`);
    said.push(`.gitignore: ${folder}`);
  }
  const { files, notes } = copies(root, { hooks: hooks ?? readJson(file)?.hooks !== false, flow: readJson(file)?.flow !== false, progress: readJson(file)?.progress });
  write(root, files);
  said.push(...files.map((f) => `${f.file}: ${f.what}`), ...notes);
  const theirs = takeover(root, settings(root));
  if (theirs) said.push("", `forklift export: ${theirs}`);
  if ((first || clean) && !keep) said.push("", ...(await tidy(project(cwd))));
  said.push("", "Read what it wrote, commit it, then: forklift doctor");
  return said.join("\n");
}
