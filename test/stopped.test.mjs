import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { test } from "node:test";
import { events } from "../src/events.mjs";
import { BIN, ok, refused, setup, until } from "./helpers.mjs";

/** Starts a command, stops it once its task runs, and returns what it said. */
async function stopped(p, cwd, ...args) {
  const before = p.runs().length;
  const c = spawn(process.execPath, [BIN, ...args], { cwd, env: { ...p.env, SLOW: "1" } });
  let out = "";
  for (const s of [c.stdout, c.stderr]) s.on("data", (d) => { out += d; });
  const end = new Promise((r) => c.on("close", (status) => r({ status, out })));
  await until(() => p.runs().length > before, end);
  c.kill("SIGTERM");
  return end;
}
const kinds = (p) => events({ state: `${p.root}/.git/forklift` }).map((e) => `${e.kind}${e.ok === undefined ? "" : ` ${e.ok}`}`);

test("a command that is stopped from outside says so, and not that its task fails", async (t) => {
  const p = setup(t);
  const dir = ok(p.w(p.root, "take", "a"));
  p.commit(dir, "a.txt", "a");
  const main = p.git(p.root, "rev-parse", "main");
  for (const command of ["check", "land"]) {
    const r = await stopped(p, dir, command);
    assert.equal(r.status, 1, r.out);
    assert.match(r.out, /"check" was stopped from outside \(SIGTERM\)/);
    assert.doesNotMatch(r.out, /fail/);
    if (command === "land") assert.match(r.out, /main did not change/);
  }
  assert.equal(p.git(p.root, "rev-parse", "main"), main);
  assert.ok(!kinds(p).some((k) => /false|trouble/.test(k)), `it counts as no failure: ${kinds(p)}`);
  ok(p.w(dir, "land"));
});

test("a full run that is stopped leaves the last result, and blocks no landing", async (t) => {
  const p = setup(t);
  const dir = ok(p.w(p.root, "take", "a"));
  p.commit(dir, "a.txt", "a");
  const r = await stopped(p, p.root, "full");
  assert.equal(r.status, 1, r.out);
  assert.match(r.out, /was stopped from outside/);
  assert.match(p.w(p.root, "status").stdout, /full +never run/);
  ok(p.w(dir, "land"));
});

test("a task that someone kills is stopped too, one that ends by itself with an error fails", (t) => {
  const p = setup(t, { tasks: { killed: { run: "kill -KILL $$" }, inside: { run: "sh -c 'kill -TERM $$'; exit $?" }, wrong: { run: "exit 3" } }, check: ["wrong"] });
  for (const [name, signal] of [["killed", "SIGKILL"], ["inside", "SIGTERM"]]) refused(p.w(p.root, "run", name), new RegExp(`"${name}" was stopped from outside \\(${signal}\\)`));
  const r = p.w(p.root, "run", "wrong");
  refused(r, /✗ wrong failed/);
  assert.doesNotMatch(r.stderr, /stopped/);
});
