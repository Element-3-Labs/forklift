// What forklift copies into projects gets old when forklift changes: `forklift update` refreshes it in all of them.
import { existsSync, readdirSync, realpathSync, rmSync } from "node:fs";
import { basename, join } from "node:path";
import { targets } from "./branches.mjs";
import { copies, write } from "./init.mjs";
import { takeover } from "./transfer.mjs";
import { cacheBase, git, project, readJson, Refused, tryGit, writeJson } from "./project.mjs";

// A file for each project. When it is deleted, the next command there writes it again.
const list = () => join(cacheBase(), "projects");

/** Remembers that forklift is used in this project. */
export function register(p) {
  const file = join(list(), `${basename(p.cache)}.json`);
  try {
    if (!existsSync(file)) writeJson(file, { root: p.root });
  } catch {} // nothing depends on it
}

function known() {
  if (!existsSync(list())) return [];
  return readdirSync(list()).filter((f) => f.endsWith(".json")).flatMap((f) => {
    const root = readJson(join(list(), f))?.root;
    if (root && existsSync(root)) return [root];
    rmSync(join(list(), f), { force: true });
    return [];
  });
}

/** The projects in a folder: itself, or those directly inside. */
function projectsAt(folder) {
  if (!existsSync(folder)) throw new Refused(`There is no folder ${folder}.`);
  const uses = (d) => existsSync(join(d, "forklift.json"));
  const found = uses(folder) ? [folder] : readdirSync(folder, { withFileTypes: true }).filter((e) => e.isDirectory()).map((e) => join(folder, e.name)).filter(uses);
  if (found.length === 0) throw new Refused(`No project uses forklift in ${folder}: forklift init sets one up.`);
  return found;
}

function refresh(root, commit) {
  const p = project(root);
  register(p);
  if (!existsSync(join(p.root, "forklift.json"))) return "not set up on its main branch yet";
  const { files, notes } = copies(p.root, p.settings);
  const question = takeover(p.root, p.settings);
  const more = [...notes, ...(question ? [`forklift export: ${question}`] : [])].map((n) => `; ${n}`).join("");
  if (files.length === 0) return `up to date${more}`;
  const branch = git(p.root, "branch", "--show-current");
  if (!targets(p).includes(branch)) return `LEFT ALONE: its main checkout is on ${branch || "no branch"}, not on ${targets(p).join(" or ")}`;
  const names = files.map((f) => f.file);
  const theirs = names.filter((f) => git(p.root, "status", "--porcelain", "--", f) !== "");
  write(p.root, files);
  const done = `refreshed ${names.join(", ")}`;
  if (!commit) return `${done}: look at it and commit it${more}`;
  if (theirs.length > 0) return `${done}, NOT COMMITTED: ${theirs.join(", ")} had changes already${more}`;
  const ours = names.filter((f) => tryGit(p.root, "check-ignore", "-q", f) === null);
  try {
    if (ours.length === 0) return `${done}${more}`;
    git(p.root, "add", "--", ...ours);
    git(p.root, "commit", "-q", "-m", "chore: update forklift", "--", ...ours);
    return `${done}, and committed${more}`;
  } catch (e) {
    return `${done}, NOT COMMITTED: ${String(e.stderr || e.message).trim().split("\n")[0]}${more}`;
  }
}

/** Refreshes the projects in `folders`, or every one known. Returns `{ said, failed }`. */
export async function update(folders, { commit = false } = {}) {
  const roots = [...new Set((folders.length > 0 ? folders.flatMap(projectsAt) : known()).map((r) => realpathSync(r)))].sort();
  if (roots.length === 0) return { said: ["No project is known yet: they are once forklift ran in them. Or name a folder: forklift update <folder>"], failed: false };
  let failed = false;
  const said = roots.map((root) => {
    let what;
    try {
      what = refresh(root, commit);
    } catch (e) {
      what = `FAILED: ${(e instanceof Refused ? e.message : String(e.stderr || e.message)).trim().split("\n")[0]}`;
    }
    failed ||= /^(FAILED|LEFT ALONE)|NOT COMMITTED/.test(what);
    return `${basename(root)}: ${what}`;
  });
  return { said, failed };
}
