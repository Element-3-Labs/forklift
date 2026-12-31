// Places that processes take in turn, from every worktree of a project. A place is a file with the
// number of the process that has it; the place of a process that is gone is free. Those that wait
// leave a file with when they came and how long they expect to take.
import { execFileSync } from "node:child_process";
import { linkSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { readJson } from "./project.mjs";

export function alive(pid) {
  try {
    process.kill(pid, 0);
    return true;
  } catch (e) {
    return e.code === "EPERM";
  }
}

/** Takes the place if it is free or its holder is gone. */
function take(place) {
  // Linked in one step, number included: nobody sees a place that is taken but still empty.
  const mine = `${place}.${process.pid}`;
  writeFileSync(mine, String(process.pid));
  try {
    linkSync(mine, place);
    return true;
  } catch (e) {
    if (e.code !== "EEXIST") throw e;
  } finally {
    rmSync(mine, { force: true });
  }
  try {
    const { ino } = statSync(place);
    if (alive(Number(readFileSync(place, "utf8")))) return false;
    // Two may find the same holder gone: only what was looked at is put aside.
    const gone = `${place}.gone-${process.pid}`;
    renameSync(place, gone);
    if (statSync(gone).ino !== ino) {
      try {
        linkSync(gone, place); // another process had just taken it: give it back
      } catch {}
    }
    rmSync(gone, { force: true });
  } catch (e) {
    if (e.code !== "ENOENT") throw e;
  }
  return false; // tried again at the next turn
}

export const PATIENCE = 10 * 60_000;

/**
 * Who goes next: the one that waited longest past the limit, otherwise the shortest job. Those
 * marked `last` only go when nobody else waits.
 */
export function next(all, now = Date.now(), patience = PATIENCE) {
  const normal = all.filter((w) => !w.last);
  const waiting = normal.length > 0 ? normal : all;
  const older = (a, b) => a.at - b.at || a.pid - b.pid;
  const late = waiting.filter((w) => now - w.at >= patience);
  return late.length > 0
    ? late.sort(older)[0]
    : [...waiting].sort((a, b) => a.expected - b.expected || older(a, b))[0];
}

// What a process writes before it renames or links it: its number is in the name.
const PART = /^(?:wait-(\d+)\.new|\d+\.(?:gone-)?(\d+))$/;

/** Those that wait, with what they said of themselves. What a killed process left is removed. */
export function line(dir) {
  const out = [];
  for (const f of readdirSync(dir)) {
    const part = PART.exec(f);
    if (part && !alive(Number(part[1] ?? part[2]))) rmSync(join(dir, f), { force: true });
    const pid = Number(f.match(/^wait-(\d+)$/)?.[1]);
    if (!pid) continue;
    if (!alive(pid)) rmSync(join(dir, f), { force: true });
    else {
      const job = readJson(join(dir, f));
      if (job) out.push({ pid, ...job });
    }
  }
  return out;
}

/** Whether the computer says that memory is short (macOS): then one place is faster than several. */
function pressed() {
  if (process.platform !== "darwin") return false;
  try {
    return Number(execFileSync("sysctl", ["-n", "kern.memorystatus_vm_pressure_level"])) >= 2;
  } catch {
    return false;
  }
}

/** Waits for one of the `places` in `dir`; returns what gives it back, or null once `settled()` says that it isn't needed any more. */
export async function turn(
  dir,
  { places = 1, expected = 300, last = false, every = 300, patience = PATIENCE, short = pressed, waiting = () => {}, about = {}, settled = () => false } = {},
) {
  mkdirSync(dir, { recursive: true });
  const ticket = join(dir, `wait-${process.pid}`);
  const leave = () => rmSync(ticket, { force: true });
  writeFileSync(`${ticket}.new`, JSON.stringify({ at: Date.now(), expected, last, ...about }));
  renameSync(`${ticket}.new`, ticket);
  process.on("exit", leave);
  for (let told = false; ; ) {
    if (settled()) {
      process.off("exit", leave);
      leave();
      return null;
    }
    const mine = next(line(dir), Date.now(), patience)?.pid === process.pid;
    const given = mine && places > 1 && short() ? 1 : places;
    for (let i = 0; mine && i < given; i++) {
      const place = join(dir, String(i));
      if (!take(place)) continue;
      process.off("exit", leave);
      leave();
      if (Object.keys(about).length > 0) writeFileSync(`${place}.json`, JSON.stringify({ ...about, pid: process.pid, at: Date.now() }));
      const free = () => {
        process.off("exit", free);
        rmSync(place, { force: true });
      };
      process.on("exit", free);
      if (!settled()) return free;
      free(); // settled just before the place was given back
      return null;
    }
    if (!told) waiting();
    told = true;
    await new Promise((r) => setTimeout(r, every));
  }
}

/** What the process that has the first place said of itself, and since when. Null when nobody has it, or it said nothing. */
export function holder(dir) {
  try {
    const pid = Number(readFileSync(join(dir, "0"), "utf8"));
    const about = readJson(join(dir, "0.json")); // the last one's stays there
    return about?.pid === pid && alive(pid) ? about : null;
  } catch {
    return null;
  }
}

/** The processes that have a place, or wait for one. */
export function busy(dir) {
  try {
    const held = readdirSync(dir).filter((f) => /^\d+$/.test(f));
    const pids = held.map((f) => Number(readFileSync(join(dir, f), "utf8"))).filter(alive);
    return { working: pids, waiting: line(dir).map((w) => w.pid) };
  } catch {
    return { working: [], waiting: [] };
  }
}
