// What was done and how long it took, to see where the time goes: a line for each run, in .git/forklift.
import { appendFileSync, mkdirSync, readFileSync, renameSync, statSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const MAX = 4 << 20;
const file = (p) => join(p.state, "events.jsonl");

/** Notes one event. Never in the way of the work: what can't be written is left out. */
export function note(p, event) {
  try {
    mkdirSync(p.state, { recursive: true });
    appendFileSync(file(p), `${JSON.stringify({ at: Date.now(), ...event })}\n`);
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

const sum = (list) => list.reduce((n, x) => n + (x ?? 0), 0);
export const median = (list) => {
  const l = [...list].sort((a, b) => a - b);
  const at = l.length / 2;
  return l.length === 0 ? 0 : Number.isInteger(at) ? (l[at - 1] + l[at]) / 2 : l[Math.floor(at)];
};
const time = (s) => (s < 1 ? "0 s" : s < 60 ? `${Math.round(s)} s` : s < 3600 ? `${Math.round(s / 60)} min` : `${(s / 3600).toFixed(1)} h`);

/** Tests that failed and passed on the same code: `Map(name -> times)`. */
export function unstable(all) {
  const out = new Map();
  const add = (n) => out.set(n, (out.get(n) ?? 0) + 1);
  for (const e of all) for (const n of e.retried ?? []) add(n);
  const passed = new Set(all.filter((e) => e.kind === "task" && e.ok && e.tree).map((e) => `${e.name} ${e.tree}`));
  for (const e of all) if (e.kind === "task" && !e.ok && passed.has(`${e.name} ${e.tree}`)) for (const n of e.failed ?? []) add(`${n}`);
  return out;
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
  const odd = [...unstable(all)].sort((a, b) => b[1] - a[1]);
  if (odd.length > 0) out.push("", "Unstable tests: they failed and passed on the same code", ...odd.slice(0, 10).map(([n, c]) => `  ${String(c).padStart(4)} times  ${n}`));
  return out.join("\n");
}
