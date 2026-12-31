// Where programs are, for shells that read no profile: an agent's own often lack the folders of forklift, Node and the toolchains.
// They are always added after those that are there, so that nothing takes the place of what the shell finds already.
import { appendFileSync, existsSync, readdirSync, readFileSync } from "node:fs";
import { homedir } from "node:os";
import { delimiter, join } from "node:path";

/** Those that the hooks add for themselves. The text is in each project's settings: a change here asks for `forklift update`. */
export const FOLDERS = ["$HOME/.local/bin", "/opt/homebrew/bin", "/usr/local/bin", "$HOME/.volta/bin", "$HOME/.asdf/shims", "$HOME/.local/share/mise/shims", "$HOME/.local/share/fnm/aliases/default/bin"];

// Where installers put package managers and toolchains, of any language.
const MORE = [
  "$HOME/Library/Application Support/fnm/aliases/default/bin", "/home/linuxbrew/.linuxbrew/bin", "/opt/local/bin", "$HOME/Library/pnpm", "$HOME/.local/share/pnpm", "$HOME/.yarn/bin", "$HOME/.bun/bin", "$HOME/.deno/bin",
  "$HOME/.cargo/bin", "/usr/local/go/bin", "$HOME/go/bin", "$HOME/.pyenv/shims", "$HOME/.rbenv/shims", "$HOME/.composer/vendor/bin", "$HOME/.config/composer/vendor/bin", "$HOME/.dotnet", "$HOME/.dotnet/tools",
  ...["java", "gradle", "maven", "kotlin"].map((c) => `$HOME/.sdkman/candidates/${c}/current/bin`), "$HOME/.pub-cache/bin", "$HOME/.ghcup/bin",
];

const OLDEST = 22; // that forklift runs with
const read = (file) => {
  try {
    return readFileSync(file, "utf8").trim();
  } catch {
    return "";
  }
};

/** The folder of nvm's Node: the version that the project names, else the person's default, else the newest. Or nothing. */
function nvm(home, root) {
  const all = join(home, ".nvm", "versions", "node");
  const number = (v) => v.slice(1).split(".").map(Number);
  const newest = (existsSync(all) ? readdirSync(all) : [])
    .filter((v) => /^v\d+(\.\d+)*$/.test(v) && number(v)[0] >= OLDEST)
    .sort((a, b) => number(b).map((n, i) => n - (number(a)[i] ?? 0)).find((d) => d !== 0) ?? 0);
  const named = (text) => /^v?\d+(\.\d+)*$/.test(text) && newest.find((v) => `${v}.`.startsWith(`v${text.replace(/^v/, "")}.`));
  const v = [join(root, ".nvmrc"), join(root, ".node-version"), join(home, ".nvm", "alias", "default")].map((f) => named(read(f))).find(Boolean) ?? newest[0];
  return v && join(all, v, "bin");
}

const full = (folder, home) => folder.replace("$HOME", home);

/** The usual folders that exist here. */
export function usual(root, home = homedir()) {
  const [own, ...others] = [...FOLDERS, ...MORE].map((f) => full(f, home));
  return [...new Set([own, nvm(home, root), ...others])].filter((f) => f && !f.includes(delimiter) && existsSync(f));
}

const quoted = (text) => `'${text.replaceAll("'", "'\\''")}'`;

/**
 * Gives them to every later command of the agent, through the file that Claude Code runs before each (`CLAUDE_ENV_FILE`). The
 * shell that reads it looks what it lacks: the hook has another PATH. False when there is no such file.
 */
export function addForAgent(root, file = process.env.CLAUDE_ENV_FILE) {
  if (!file) return false;
  const folders = usual(root);
  const text = `for forklift_dir in ${folders.map(quoted).join(" ")}; do case ":$PATH:" in *":$forklift_dir:"*) ;; *) PATH="$PATH:$forklift_dir" ;; esac; done; unset forklift_dir; export PATH\n`;
  try {
    if (folders.length > 0 && !read(file).includes(text.trim())) appendFileSync(file, text);
    return true;
  } catch {
    return false;
  }
}

/** The programs that the project's own commands start with, and its technologies: those that aren't programs are found nowhere. */
function programsOf({ presets = [], install = [], tasks = {}, demo }) {
  const commands = [...install.map((i) => i.run), ...Object.values(tasks).flatMap((t) => [t.run, ...(t.tools ?? [])]), demo?.run];
  const first = commands.flatMap((c) => String(c ?? "").split(/&&|\|\||[;|\n]/)).map((c) => c.trim().replace(/^(\w+=\S*\s+)+/, "").split(/\s/)[0]);
  return [...new Set(["forklift", "node", ...presets, ...first])].filter((w) => /^[\w.+-]+$/.test(w));
}

/** The PATH as it was before the hook added its folders. */
export function beforeHook(path, home = homedir()) {
  const at = path.lastIndexOf(`${delimiter}${FOLDERS.map((f) => full(f, home)).join(delimiter)}`);
  return at < 0 ? path : path.slice(0, at);
}

/** What to say to an agent whose shell doesn't find a program of the project that is in one of the usual folders, or "". */
export function pathLine(root, settings, path = process.env.PATH ?? "") {
  const there = path.split(delimiter);
  const more = usual(root).filter((f) => !there.includes(f));
  const isIn = (folders, name) => folders.some((f) => f && existsSync(join(f, name)));
  const missing = programsOf(settings).filter((name) => !isIn(there, name) && isIn(more, name));
  if (missing.length === 0) return "";
  return `Your shell doesn't find ${missing.join(", ")}. Run this first, in each new shell:\n\nexport PATH="$PATH":${more.map(quoted).join(":")}`;
}
