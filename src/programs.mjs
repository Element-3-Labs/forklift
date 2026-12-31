// The programs that run in a folder, and those left behind in worktrees that are gone.
import { execFileSync } from "node:child_process";
import { existsSync, readdirSync, readFileSync, readlinkSync, realpathSync } from "node:fs";
import { basename, join } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import { readJson, writeJson } from "./project.mjs";
import { alive } from "./queue.mjs";

const ps = (what, pid) => {
  try {
    return execFileSync("ps", ["-o", `${what}=`, "-p", String(pid)], { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }).trim();
  } catch {
    return "";
  }
};

/** The name of a program. On Linux, Node names its main thread "MainThread", and `ps` and `lsof` then say that. */
function named(pid, name) {
  if (name !== "MainThread") return name;
  try {
    return basename(readlinkSync(`/proc/${pid}/exe`).replace(/ \(deleted\)$/, ""));
  } catch {
    return name; // gone, or of someone else
  }
}

/** This process, and those that started it. */
export function ancestry() {
  const all = new Set([process.pid]);
  for (let pid = process.ppid; pid > 1; pid = Number(ps("ppid", pid))) all.add(pid);
  return all;
}

/** Whether a process ended. One that nobody asked about since is still in the list. */
export const ended = (pid, since) => born(pid) !== since || /^Z/.test(ps("stat", pid));

/** The processes that write to `file`, without this one and those that started it. Null when nothing here can tell. */
export function writers(file) {
  let found = [];
  if (process.platform === "linux") {
    const to = realpathSync(file);
    const writes = (pid, fd) => /^flags:\s+\d*[12]$/m.test(readFileSync(`/proc/${pid}/fdinfo/${fd}`, "utf8"));
    found = readdirSync("/proc").filter((d) => /^\d+$/.test(d)).filter((pid) => {
      try {
        return readdirSync(`/proc/${pid}/fd`).some((fd) => {
          try {
            return readlinkSync(`/proc/${pid}/fd/${fd}`) === to && writes(pid, fd);
          } catch {
            return false; // closed meanwhile
          }
        });
      } catch {
        return false; // gone, or of someone else
      }
    }).map(Number);
  } else {
    let out;
    try {
      out = execFileSync("lsof", ["-w", "-n", "-P", "-Fpa", "--", file], { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] });
    } catch (e) {
      if (e.code === "ENOENT") return null;
      out = String(e.stdout ?? ""); // it fails when it finds none
    }
    let pid;
    for (const l of out.split("\n")) {
      if (l[0] === "p") pid = Number(l.slice(1));
      if (/^a[wu]/.test(l)) found.push(pid); // not those that only read, such as `tail -f`
    }
  }
  const own = ancestry();
  return [...new Set(found)].filter((pid) => !own.has(pid));
}

/** When a process started: its number alone may belong to another one later. */
export function born(pid) {
  try {
    return execFileSync("ps", ["-o", "lstart=", "-p", String(pid)], { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"], env: { ...process.env, LC_ALL: "C" } }).trim();
  } catch {
    return "";
  }
}

/** Programs whose current folder is in `dir`: `{ pid, command, cwd }`. Not those that started this one, or that are part of the same command (`… | tail`). */
export function programs(dir) {
  let out;
  try {
    out = execFileSync("lsof", ["-w", "-d", "cwd", "-Fpgcn"], { encoding: "utf8", maxBuffer: 1 << 26, stdio: ["ignore", "pipe", "ignore"] });
  } catch (e) {
    out = String(e.stdout ?? "");
  }
  const parents = ancestry();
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
    if ((cwd === dir || cwd.startsWith(`${dir}/`)) && !parents.has(pid) && !ours) found.push({ pid, command: named(pid, command), cwd });
  }
  return found;
}

const SHELL = /^-?(ba|z|da|k|fi)?sh$/;

/** Every process and the one that started it: `[pid, parent]`. Not those that ended and that nobody asked about yet. */
function family() {
  try {
    return execFileSync("ps", ["-axo", "pid=,ppid=,stat="], { encoding: "utf8", maxBuffer: 1 << 26, stdio: ["ignore", "pipe", "ignore"] }).trim().split("\n").map((l) => l.trim().split(/\s+/)).filter(([, , stat]) => !stat?.startsWith("Z")).map(([pid, parent]) => [Number(pid), Number(parent)]);
  } catch {
    return [];
  }
}

/** Those of `found` that only look: `forklift follow`, which ends by itself, and the shells it was started from. */
function looking(found) {
  const by = new Map(found.map((f) => [f.pid, f]));
  const pids = new Set();
  for (const { pid } of found.filter((f) => /^node/.test(f.command) && /\bforklift(\.mjs)? follow$/.test(ps("command", f.pid)))) {
    pids.add(pid);
    for (let up = Number(ps("ppid", pid)); SHELL.test(by.get(up)?.command); up = Number(ps("ppid", up))) pids.add(up);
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

/**
 * What is in the way of giving `dir` back: `{ running, idle }`, as lists of names. The shell of an agent's tool, or of the script that
 * called this, often ends a moment later: shells get `patience` for that. One that then runs nothing only stands there (`idle`).
 */
export async function inTheWay(dir, { patience = 2000 } = {}) {
  const pidOf = (name) => Number(/\((\d+)\)$/.exec(name)[1]);
  const isShell = (name) => SHELL.test(name.replace(/ \(\d+\)$/, ""));
  const first = programsIn(dir);
  if (!first.every(isShell) || first.length === 0) return { running: first, idle: [] };
  // Looked at many times, however slow the computer is: a script between two of its commands has no child for a moment.
  const watched = new Set(first.map(pidOf));
  const busy = new Set();
  let there = watched;
  for (let from = Date.now(), looks = 0; there.size > 0 && (looks < 10 || Date.now() - from < patience); looks++) {
    await sleep(100);
    const all = family();
    for (const [, parent] of all) busy.add(parent);
    there = new Set(all.map(([pid]) => pid).filter((pid) => watched.has(pid)));
  }
  const now = programsIn(dir);
  const living = new Set(family().map(([pid]) => pid)); // one may have ended during that look
  const left = now.filter((n) => living.has(pidOf(n)));
  const idle = left.filter((n) => watched.has(pidOf(n)) && !busy.has(pidOf(n)));
  return { running: left.filter((n) => !idle.includes(n)), idle };
}

/** The processes that have `mark` in their environment. macOS hides that of its own tools. */
function carrying(mark) {
  if (process.platform === "linux")
    return readdirSync("/proc").filter((d) => /^\d+$/.test(d)).filter((d) => {
      try {
        return readFileSync(`/proc/${d}/environ`, "latin1").includes(mark);
      } catch {
        return false; // gone, or of someone else
      }
    }).map(Number);
  try {
    return execFileSync("ps", ["-axEwwo", "pid=,command="], { encoding: "latin1", maxBuffer: 1 << 28, stdio: ["ignore", "pipe", "ignore"] }).split("\n").filter((l) => l.includes(mark)).map((l) => Number.parseInt(l, 10));
  } catch {
    return [];
  }
}

/** `pid` and all that it started, directly or not, as long as those between them live. */
export function descendants(pid) {
  const all = family();
  const found = new Set([pid]);
  for (let before = 0; before !== found.size; ) {
    before = found.size;
    for (const [child, parent] of all) if (found.has(parent)) found.add(child);
  }
  return [...found].map((d) => ({ pid: d, born: born(d) }));
}

/**
 * What a stopped command started and still runs: those of `known` (from `descendants`, before it was stopped), and those with `mark`
 * in their environment, which also finds what detached itself. They get `patience` to end by themselves.
 */
export async function survivors(known, mark, { patience = 2000 } = {}) {
  for (const from = Date.now(); ; await sleep(100)) {
    const there = new Map(known.filter((k) => k.born && born(k.pid) === k.born).map((k) => [k.pid, k.born]));
    for (const pid of carrying(mark)) if (!there.has(pid)) there.set(pid, born(pid));
    const left = [...there].filter(([pid, at]) => at && pid !== process.pid && !/^Z/.test(ps("stat", pid)));
    if (left.length === 0 || Date.now() - from >= patience) return left.map(([pid, at]) => ({ pid, born: at, command: named(pid, ps("comm", pid).split("/").at(-1)), what: ps("command", pid).slice(0, 80) }));
  }
}

const strays = (p) => join(p.state, "strays.json");
const straying = (p) => (readJson(strays(p)) ?? []).filter((s) => born(s.pid) === s.born);

/** Keeps what the stopped command `name` left running, for `forklift status` and `clean --programs`. Returns what to say. */
export function keepStrays(p, name, left) {
  if (left.length === 0) return "";
  const own = new Set(left.map((l) => l.pid));
  writeJson(strays(p), [...straying(p).filter((s) => !own.has(s.pid)), ...left.map((l) => ({ ...l, name }))]);
  return `Still running, started by "${name}" before it was stopped:\n${left.map((l) => `  ${l.what} (${l.pid})`).join("\n")}\nThey may keep a port or a file that the next run needs. Ask the person whether to stop them, then: forklift clean --programs`;
}

/** Programs that still run from a worktree that was removed, or from a command that was stopped: `{ pid, command, what, from, since }`. */
export function leftovers(p) {
  const folder = join(p.root, p.settings.folder);
  const stopped = straying(p).map((s) => ({ ...s, from: `"${s.name}", which was stopped`, since: ps("etime", s.pid) }));
  const gone = programs(folder)
    .map((f) => ({ ...f, from: f.cwd.slice(folder.length + 1).split("/")[0] }))
    .filter((f) => f.from && !existsSync(join(folder, f.from)))
    .filter((f) => !stopped.some((s) => s.pid === f.pid))
    .map((f) => ({ ...f, from: `${f.from}, which is gone`, since: ps("etime", f.pid), what: ps("command", f.pid).slice(0, 80) }));
  return [...gone, ...stopped].filter((f) => f.since);
}
