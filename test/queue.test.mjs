import assert from "node:assert/strict";
import { spawn, spawnSync } from "node:child_process";
import { existsSync, mkdirSync, readdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { share } from "../src/project.mjs";
import { next } from "../src/queue.mjs";
import { runsTests } from "../src/results.mjs";
import { BIN, ok, refused, setup, until } from "./helpers.mjs";

test("the queue: shortest first, patience, last; and the share of a build", () => {
  const long = { pid: 1, at: 0, expected: 1500 };
  const short = { pid: 2, at: 5, expected: 30 };
  assert.equal(next([long, short], 10, 100), short);
  assert.equal(next([long, short], 101, 100), long);
  assert.equal(next([{ ...short, last: true }, long], 1000, 100), long);
  assert.equal(next([], 1), undefined);
  assert.equal(share(2, 12), 6);
});

test("a script takes a place in the queue, and gives it back however it ends", async (t) => {
  const p = setup(t, { places: 1 });
  const busy = `n=$(cat "$LOG.n" 2>/dev/null || echo 0); echo $((n+1)) > "$LOG.n"; test "$n" = 0 || echo together >> "$LOG"; sleep 0.3; echo 0 > "$LOG.n"`;
  const all = await Promise.all([1, 2, 3].map(() => p.start(p.root, "queue", "--name=x", "--", "sh", "-c", busy)));
  assert.deepEqual(all.map((r) => r.status), [0, 0, 0]);
  assert.doesNotMatch(p.runs(), /together/);
  assert.equal(p.w(p.root, "queue", "--", "sh", "-c", "exit 7").status, 7);
  const inside = p.w(p.root, "queue", "--", process.execPath, BIN, "queue", "--", "echo", "inside");
  assert.match(inside.stdout, /inside/, "never waits for itself");
  refused(p.w(p.root, "queue", "echo"), /forklift queue \[/);

  // Until it is killed: a time of its own could end before a busy computer has looked.
  const c = spawn(process.execPath, [BIN, "queue", "--", "sh", "-c", `while test -d "${p.base}"; do sleep 0.1; done`], { cwd: p.root, env: p.env, stdio: "ignore" });
  await until(() => /1 of 1 places/.test(p.w(p.root, "status").stdout));
  await new Promise((r) => {
    c.on("exit", r);
    c.kill("SIGKILL");
  });
  ok(p.w(p.root, "queue", "--", "true"));
});

test("what a command killed while it wrote leaves is removed, never what a living one writes", (t) => {
  const p = setup(t);
  const gone = spawnSync(process.execPath, ["-e", ""]).pid;
  const at = (...f) => join(p.root, ".git", "forklift", ...f);
  const left = (pid) => [at("queue", `wait-${pid}.new`), at("queue", `0.${pid}`), at("queue", `0.gone-${pid}`), at("progress", `run-${pid}-check.json.${pid}`)];
  for (const d of ["queue", "progress"]) mkdirSync(at(d), { recursive: true });
  for (const f of [...left(gone), ...left(process.pid)]) writeFileSync(f, "");
  ok(p.w(p.root, "status"));
  assert.deepEqual(left(gone).filter(existsSync), []);
  assert.deepEqual(left(process.pid).filter((f) => !existsSync(f)), []);
});

test("a command that runs tests is known by its words", () => {
  for (const c of ["npm test", "cargo test -p x", "go test -run A", "pnpm test:e2e", "npx playwright", "pytest -q", "cd a && npm run test"]) assert.equal(runsTests("x", c), true, c);
  for (const c of ["test -d dist && npm run build", "sh -c test -e a", "until test -e a; do sleep 1; done", "npm run build", "deploy latest"]) assert.equal(runsTests("x", c), false, c);
  assert.equal(runsTests("e2e-related", "node run.mjs"), true, "or by its name");
});

/** Starts `name` in `dir`: it says that it began, then ends once the file `go` is there. */
const held = (p, dir, name) => p.start(dir, "queue", `--name=${name}`, "--", "sh", "-c", `echo began-${name} >> "$LOG"; until test -e "${p.base}/go" || ! test -d "${p.base}"; do sleep 0.05; done; echo ended-${name} >> "$LOG"`);

test("two test runs of one worktree take turns, those of two worktrees and other work don't", async (t) => {
  const p = setup(t, { places: 4 });
  const [a, b] = ["a", "b"].map((n) => ok(p.w(p.root, "take", n)));
  const began = () => p.runs().match(/began-\S+/g) ?? [];
  const waiting = (...dir) => {
    const at = join(p.root, ".git", "forklift", ...dir);
    return existsSync(at) ? readdirSync(at).filter((f) => /^wait-\d+$/.test(f)).length : 0;
  };
  const first = held(p, a, "e2e-one");
  await until(() => began().length === 1, first);
  const second = held(p, a, "unit-tests");
  await until(() => waiting("tests", "lane-1") === 1, second);
  // With little memory left there is only one place: these then wait for that, not for the tests.
  const others = [held(p, b, "e2e-other"), held(p, a, "server")];
  await until(() => began().length - 1 + waiting("queue") === 2, Promise.race(others));
  assert.ok(!began().includes("began-unit-tests"));
  writeFileSync(join(p.base, "go"), "");
  const all = await Promise.all([first, second, ...others]);
  assert.deepEqual(all.map((r) => r.status), [0, 0, 0, 0]);
  assert.deepEqual(all.map((r) => /waiting for the other tests of this worktree/.test(r.out)), [false, true, false, false]);
  assert.match(p.runs(), /ended-e2e-one[\s\S]*began-unit-tests/);
});
