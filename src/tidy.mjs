// A project starts clean: what earlier ways of working left is removed when it is set up. Nothing that can't be
// made again is lost: work is saved first (`forklift rescue`), and what can't be saved stays, and is named.
import { existsSync, readdirSync, realpathSync, rmdirSync, rmSync } from "node:fs";
import { basename, join } from "node:path";
import { kind, mergedInto, targets } from "./branches.mjs";
import { emptyIn, laneFolder, laneState, remove } from "./lanes.mjs";
import { DEPENDENCIES } from "./presets.mjs";
import { git, Refused, worktrees } from "./project.mjs";
import { busy } from "./queue.mjs";

/** Removes the worktrees, their merged branches, the builds of the main checkout and the kept results. Returns what to say. */
export async function tidy(p) {
  const { folder, warm, tasks } = p.settings;
  if (["queue", "landing", "full"].some((q) => busy(join(p.state, q)).working.length > 0))
    throw new Refused("Something is being built or landed: clean when it has ended (forklift status).");
  const said = [];
  const kept = [];
  git(p.root, "worktree", "prune");
  for (const { dir, locked } of worktrees(p.root).slice(1)) {
    const name = basename(dir);
    const own = existsSync(laneFolder(p, name)) && realpathSync(laneFolder(p, name)) === realpathSync(dir);
    const task = own && laneState(p, name).branch;
    if (realpathSync(dir) === p.here) kept.push(`${name}: you are in it`);
    else if (task) kept.push(`${name}: ${task} is in progress there`);
    else if (locked) kept.push(`${name}: it is locked (git worktree unlock ${dir})`);
    else
      try {
        const r = await remove(p, dir);
        // As when a worktree is given back: a branch whose commits are all in main holds nothing more.
        const merged = r.branch && !targets(p).includes(r.branch) && kind(p, r.branch) !== "env" && mergedInto(p, `refs/heads/${r.branch}`);
        if (merged) git(p.root, "branch", "-q", "-D", r.branch);
        const branch = !r.branch ? "" : merged ? `; its branch ${r.branch} was merged, and is removed` : `; its branch ${r.branch} stays`;
        said.push(`Removed the worktree ${name}${branch}${r.id ? `; its work is saved: forklift rescue ${r.id} <branch>` : ""}`);
      } catch (e) {
        kept.push(`${name}: ${(e instanceof Refused ? e.message : String(e.stderr || e.message)).trim().replaceAll("\n", "\n  ")}`);
      }
  }
  // Folders that git no longer knows would be in the way of new worktrees.
  const place = join(p.root, folder);
  const known = new Set(worktrees(p.root).map((w) => w.dir));
  for (const e of existsSync(place) ? readdirSync(place, { withFileTypes: true }) : []) {
    const dir = join(realpathSync(place), e.name);
    if (!e.isDirectory() || known.has(dir)) continue;
    if (readdirSync(dir).length === 0) rmdirSync(dir);
    else kept.push(`${folder}/${e.name}: git doesn't know this folder, so its work can't be saved. Look at it, then delete it`);
  }
  // What is installed isn't a build: the main checkout goes on working.
  const builds = [...warm, ...Object.values(tasks).flatMap((t) => t.outputs ?? [])].filter((w) => !DEPENDENCIES.includes(w));
  const emptied = emptyIn(p.root, [...new Set(builds)]);
  if (emptied.length > 0) said.push(`Emptied the builds of the main checkout: ${emptied.join(", ")} (start again what was running from them)`);
  if (existsSync(p.cache)) {
    rmSync(p.cache, { recursive: true, force: true });
    said.push("Emptied the results that forklift kept");
  }
  if (said.length === 0 && kept.length === 0) said.push("Nothing to clean: no old worktree, build or result");
  if (kept.length > 0) said.push("", "Not clean yet. Kept:", ...kept.map((k) => `- ${k}`), "Once that is settled: forklift init --clean");
  return said;
}
