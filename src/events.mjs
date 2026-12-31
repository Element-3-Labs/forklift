// What was done and how long it took, to see where the time goes: a line for each run, in .git/forklift.
import { appendFileSync, mkdirSync, readFileSync, renameSync, statSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { aboutNow } from "./say.mjs";

const MAX = 4 << 20;
const file = (p) => join(p.state, "events.jsonl");

/** Notes one event. Never in the way of the work: what can't be written is left out. */
export function note(p, event) {
  try {
    mkdirSync(p.state, { recursive: true });
    appendFileSync(file(p), `${JSON.stringify({ at: Date.now(), branch: aboutNow() ?? undefined, ...event })}\n`);
    if (statSync(file(p)).size < MAX) return;
    const lines = readFileSync(file(p), "utf8").split("\n");
    writeFileSync(`${file(p)}.${process.pid}`, lines.slice(Math.floor(lines.length / 2)).join("\n"));
    renameSync(`${file(p)}.${process.pid}`, file(p));
  } catch {}
}

export function events(p, since = 0) {
  let text = "";
  try {
    text = readFileSync(file(p), "utf8");
  } catch {}
  return text.split("\n").flatMap((l) => {
    try {
      const e = JSON.parse(l);
      return e.at >= since ? [e] : [];
    } catch {
      return [];
    }
  });
}

/** How long the last runs of the task `name` that passed took, in seconds. */
export const pastRuns = (p, name) => events(p).filter((e) => e.kind === "task" && e.name === name && e.ok && !e.reused && e.seconds > 0).slice(-20).map((e) => e.seconds);

const sum = (list) => list.reduce((n, x) => n + (x ?? 0), 0);
export const median = (list) => {
  const l = [...list].sort((a, b) => a - b);
  const at = l.length / 2;
  return l.length === 0 ? 0 : Number.isInteger(at) ? (l[at - 1] + l[at]) / 2 : l[Math.floor(at)];
};
const time = (s) => (s < 1 ? "0 s" : s < 60 ? `${Math.round(s)} s` : s < 3600 ? `${Math.round(s / 60)} min` : `${(s / 3600).toFixed(1)} h`);

/** A duration as a person says it: `45 s`, `3 min 20 s`, `1 h 05 min`. */
export function lasted(seconds) {
  const s = Math.round(seconds);
  if (s < 60) return `${s} s`;
  if (s < 600) return `${Math.floor(s / 60)} min${s % 60 ? ` ${s % 60} s` : ""}`;
  const m = Math.round(s / 60);
  return m < 60 ? `${m} min` : `${Math.floor(m / 60)} h ${String(m % 60).padStart(2, "0")} min`;
}

/** How long the work on `branch` took since it was taken, and in what, to show the person when it ends. */
export function taskTimes(p, branch, since, now = Date.now()) {
  const mine = events(p, since).filter((e) => e.branch === branch);
  const out = [`⏱ Duration: ${lasted((now - since) / 1000)} since the task started.`];
  const tasks = mine.filter((e) => e.kind === "task");
  const ran = tasks.filter((e) => !e.reused);
  const refused = mine.filter((e) => e.kind === "land" && !e.ok);
  if (ran.length > 0) {
    const failed = ran.filter((e) => !e.ok);
    const waited = sum(tasks.map((e) => e.waited));
    out[0] += ` Commands: ${lasted(sum(ran.map((e) => e.seconds)))} for ${ran.length} runs${failed.length > 0 ? `, of which ${lasted(sum(failed.map((e) => e.seconds)))} in ${failed.length} that failed` : ""}${waited >= 1 ? `; ${lasted(waited)} waiting for a turn` : ""}.`;
    const rows = [...new Set(tasks.map((e) => e.name))].map((name) => {
      const of = ran.filter((e) => e.name === name);
      return { name, of, total: sum(of.map((e) => e.seconds)), skipped: tasks.filter((e) => e.name === name && e.reused).length };
    }).sort((a, b) => b.total - a.total);
    out.push("", "| Command | Runs | Failed | Skipped, passed already | Longest | Total |", "| --- | --- | --- | --- | --- | --- |");
    for (const { name, of, total, skipped } of rows.slice(0, 6))
      out.push(`| ${name.replaceAll("|", "/")} | ${of.length} | ${of.filter((e) => !e.ok).length} | ${skipped} | ${lasted(Math.max(0, ...of.map((e) => e.seconds)))} | ${lasted(total)} |`);
    if (rows.length > 6) out.push("", `And ${rows.length - 6} others, ${lasted(sum(rows.slice(6).map((r) => r.total)))}.`);
  }
  if (refused.length > 0) out.push("", "Merges refused:", ...refused.map((e) => `- ${e.why ?? "no reason noted"}`));
  return out.join("\n");
}

/** Tests that failed and passed on the same code: `Map(name -> times)`. */
export function unstable(all) {
  const out = new Map();
  const add = (n) => out.set(n, (out.get(n) ?? 0) + 1);
  for (const e of all) for (const n of e.retried ?? []) add(n);
  const passed = new Set(all.filter((e) => e.kind === "task" && e.ok && e.tree).map((e) => `${e.name} ${e.tree}`));
  for (const e of all) if (e.kind === "task" && !e.ok && passed.has(`${e.name} ${e.tree}`)) for (const n of e.failed ?? []) add(`${n}`);
  return out;
}

/** Adds up `[file, tests, seconds]` for each file, the most seconds first. */
export function costliest(list) {
  const all = new Map();
  for (const [f, n, s] of list) {
    const [tests, seconds] = all.get(f) ?? [0, 0];
    all.set(f, [tests + n, seconds + s]);
  }
  return [...all].map(([f, [n, s]]) => [f, n, s]).sort((a, b) => b[2] - a[2]);
}

/** The report of `forklift stats`. */
export function stats(p, days = 7) {
  const all = events(p, Date.now() - days * 24 * 3600_000);
  if (all.length === 0) return `Nothing noted in the last ${days} days.`;
  const out = [`Last ${days} days`, ""];
  const tasks = all.filter((e) => e.kind === "task");
  const names = [...new Set(tasks.map((e) => e.name))];
  const typical = new Map(names.map((n) => [n, median(tasks.filter((e) => e.name === n && e.ok && !e.reused).map((e) => e.seconds))]));
  if (names.length > 0) {
    const row = (...c) => `${String(c[0]).padEnd(22)}${c.slice(1).map((x) => String(x).padStart(9)).join("")}`;
    out.push(row("task", "ran", "skipped", "failed", "usual", "total", "waited"));
    const rows = names.map((n) => {
      const mine = tasks.filter((e) => e.name === n);
      const ran = mine.filter((e) => !e.reused);
      return { n, ran, skipped: mine.length - ran.length, total: sum(ran.map((e) => e.seconds)) };
    });
    for (const { n, ran, skipped, total } of rows.sort((a, b) => b.total - a.total))
      out.push(row(n.slice(0, 21), ran.length, skipped, ran.filter((e) => !e.ok).length, time(typical.get(n)), time(total), time(sum(ran.map((e) => e.waited)))));
    const saved = sum(tasks.filter((e) => e.reused).map((e) => typical.get(e.name) || e.before));
    out.push("", `Saved by not repeating what had passed: ${time(saved)}`);
  }
  const takes = all.filter((e) => e.kind === "take");
  if (takes.length > 0) out.push(`Worktrees taken: ${takes.length}, usually ready in ${time(median(takes.map((e) => e.seconds)))}`);
  const lands = all.filter((e) => e.kind === "land");
  if (lands.length > 0) {
    const good = lands.filter((e) => e.ok);
    const together = good.filter((e) => e.together > 1).length;
    out.push(`Landed: ${good.length}${together ? ` (${together} together with others)` : ""}, refused: ${lands.length - good.length}; usually ${time(median(good.map((e) => e.seconds)))}, waited ${time(sum(lands.map((e) => e.waited)))} in all`);
  }
  const slow = new Map();
  for (const e of tasks) for (const [n, s] of e.slow ?? []) slow.set(n, Math.max(slow.get(n) ?? 0, s));
  const top = [...slow].sort((a, b) => b[1] - a[1]).slice(0, 5);
  if (top.length > 0) out.push("", "Slowest tests", ...top.map(([n, s]) => `  ${time(s).padStart(7)}  ${n}`));
  const wide = costliest(tasks.flatMap((e) => e.asked ?? [])).filter(([, , s]) => s >= 1).slice(0, 5);
  if (wide.length > 0) out.push("", "Changed files that cost the most test time", ...wide.map(([f, n, s]) => `  ${time(s).padStart(7)}  ${f} (${n} test${n === 1 ? "" : "s"} run)`));
  const odd = [...unstable(all)].sort((a, b) => b[1] - a[1]);
  if (odd.length > 0) out.push("", "Unstable tests: they failed and passed on the same code", ...odd.slice(0, 10).map(([n, c]) => `  ${String(c).padStart(4)} times  ${n}`));
  return out.join("\n");
}
