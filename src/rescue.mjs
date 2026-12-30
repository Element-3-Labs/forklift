// Work that would be lost is kept first, as a commit that no branch shows: `forklift rescue` brings it back.
import { copyFileSync, existsSync, mkdtempSync, rmSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { checkName } from "./branches.mjs";
import { git, Refused, tryGit } from "./project.mjs";

export const REFS = "refs/forklift/rescued";

/** The files of a checkout as they are now, not committed ones included, as a tree of git. Its index isn't touched. */
export function treeOf(dir) {
  const folder = mkdtempSync(join(tmpdir(), "forklift-index-"));
  const index = join(folder, "index");
  try {
    const own = git(dir, "rev-parse", "--path-format=absolute", "--git-path", "index");
    // A copy knows which files didn't change: only the others are read.
    if (existsSync(own)) copyFileSync(own, index);
    const run = (...args) => execFileSync("git", args, { cwd: dir, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"], env: { ...process.env, GIT_INDEX_FILE: index } }).trim();
    run("add", "-A");
    return run("write-tree");
  } finally {
    rmSync(folder, { recursive: true, force: true });
  }
}

/** What is only in the checkout `dir`, as a commit: files not committed, commits that no branch holds. `{ commit, name }`, or null. */
export function workIn(dir, name, why = `Kept by forklift before removing ${name}.`) {
  const head = git(dir, "rev-parse", "HEAD");
  const files = git(dir, "status", "--porcelain");
  const held = git(dir, "for-each-ref", "--contains", head, "--count=1", "refs/heads", "refs/remotes");
  if (!files && held) return null;
  const branch = git(dir, "branch", "--show-current");
  let commit = head;
  if (files)
    commit = git(
      dir, "-c", "user.name=forklift", "-c", "user.email=forklift@localhost",
      "commit-tree", treeOf(dir), "-p", head, "-m", `Work of ${branch || name} that was not committed\n\n${why}`,
    );
  return { commit, name: branch || name };
}

/** Keeps it. Returns its id, or null. */
export function save(p, dir, name) {
  const work = workIn(dir, name);
  return work && keep(p, work.commit, work.name);
}

/** Keeps the commits of a branch that is about to be removed. Returns its id. */
export const keepBranch = (p, branch) => keep(p, git(p.root, "rev-parse", `refs/heads/${branch}`), branch);

/** Keeps a commit under a name that is free. Returns its id. */
export function keep(p, commit, name) {
  const day = new Date().toISOString().slice(0, 16).replace(/[-:]/g, "").replace("T", "-");
  const base = `${day}-${name.replace(/[^\w.-]+/g, "-")}`;
  let id = base;
  for (let i = 2; tryGit(p.root, "rev-parse", "--verify", "-q", `${REFS}/${id}`) !== null; i++) id = `${base}-${i}`;
  git(p.root, "update-ref", `${REFS}/${id}`, commit);
  return id;
}

/** What is kept: `{ id, when, files }`. */
export function rescued(p) {
  const out = git(p.root, "for-each-ref", "--sort=-creatordate", "--format=%(refname:lstrip=3)%09%(creatordate:relative)%09%(objectname)", REFS);
  return out.split("\n").filter(Boolean).map((l) => {
    const [id, when, commit] = l.split("\t");
    return { id, when, files: git(p.root, "diff-tree", "--no-commit-id", "--name-only", "-r", commit).split("\n").filter(Boolean).length };
  });
}

/** Puts what was kept as `id` on a new branch. */
export function restore(p, id, branch) {
  if (tryGit(p.root, "rev-parse", "--verify", "-q", `${REFS}/${id}`) === null) throw new Refused(`Nothing is kept as "${id}": see forklift rescue.`);
  if (tryGit(p.root, "check-ref-format", "--branch", branch) === null) throw new Refused(`"${branch}" can't be the name of a branch.`);
  checkName(p, branch);
  if (tryGit(p.root, "branch", branch, `${REFS}/${id}`) === null) throw new Refused(`The branch ${branch} exists already: choose another name.`);
}

export function drop(p, id) {
  if (tryGit(p.root, "rev-parse", "--verify", "-q", `${REFS}/${id}`) === null) throw new Refused(`Nothing is kept as "${id}": see forklift rescue.`);
  git(p.root, "update-ref", "-d", `${REFS}/${id}`);
}
