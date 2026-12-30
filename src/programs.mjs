// The programs that run in a folder, and those left behind in worktrees that are gone.
import { execFileSync } from "node:child_process";
import { existsSync } from "node:fs";
import { join } from "node:path";
import { alive } from "./queue.mjs";

const ps = (what, pid) => {
  try {
    return execFileSync("ps", ["-o", `${what}=`, "-p", String(pid)], { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }).trim();
  } catch {
    return "";
  }
};

/** Programs whose current folder is in `dir`: `{ pid, command, cwd }`. Not those that started this one, or that are part of the same command (`… | tail`). */
export function programs(dir) {
  let out;
  try {
    out = execFileSync("lsof", ["-w", "-d", "cwd", "-Fpgcn"], { encoding: "utf8", maxBuffer: 1 << 26, stdio: ["ignore", "pipe", "ignore"] });
  } catch (e) {
    out = String(e.stdout ?? "");
  }
  const parents = new Set([process.pid]);
  for (let pid = process.ppid; pid > 1; pid = Number(ps("ppid", pid))) parents.add(pid);
  const group = Number(ps("pgid", process.pid));
  const found = [];
  let pid;
  let ours;
  let command;
  for (const l of out.split("\n")) {
    if (l[0] === "p") pid = Number(l.slice(1));
    if (l[0] === "g") ours = Number(l.slice(1)) === group;
    if (l[0] === "c") command = l.slice(1);
    if (l[0] !== "n") continue;
    const cwd = l.slice(1).replace(/ \(deleted\)$/, ""); // as Linux says
    if ((cwd === dir || cwd.startsWith(`${dir}/`)) && !parents.has(pid) && !ours) found.push({ pid, command, cwd });
  }
  return found;
}

/** Those of `found` that only look: `forklift follow`, which ends by itself, and the shells it was started from. */
function looking(found) {
  const by = new Map(found.map((f) => [f.pid, f]));
  const pids = new Set();
  for (const { pid } of found.filter((f) => /^node/.test(f.command) && /\bforklift(\.mjs)? follow$/.test(ps("command", f.pid)))) {
    pids.add(pid);
    for (let up = Number(ps("ppid", pid)); /^-?(ba|z|da|k|fi)?sh$/.test(by.get(up)?.command); up = Number(ps("ppid", up))) pids.add(up);
  }
  return pids;
}

/**
 * The same as a list of names. What only lived for a moment, such as the start of another command, doesn't count,
 * nor does `forklift follow`: it is what agents are told to run.
 */
export function programsIn(dir) {
  const found = programs(dir);
  if (found.length === 0) return [];
  const idle = looking(found);
  execFileSync("sleep", ["0.3"]);
  return found.filter((f) => !idle.has(f.pid) && alive(f.pid)).map((f) => `${f.command} (${f.pid})`);
}

/** Programs that still run from a worktree that was removed: `{ pid, command, cwd, from, since }`. */
export function leftovers(p) {
  const folder = join(p.root, p.settings.folder);
  return programs(folder)
    .map((f) => ({ ...f, from: f.cwd.slice(folder.length + 1).split("/")[0] }))
    .filter((f) => f.from && !existsSync(join(folder, f.from)))
    .map((f) => ({ ...f, since: ps("etime", f.pid), what: ps("command", f.pid).slice(0, 80) }))
    .filter((f) => f.since);
}
