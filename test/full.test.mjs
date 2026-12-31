import assert from "node:assert/strict";
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { BIN, ok, refused, setup } from "./helpers.mjs";

test("the status says that a full run is under way", (t) => {
  const p = setup(t, { tasks: { a: { run: `node "${BIN}" status > ../status.txt` } }, check: ["a"], full: ["a"] });
  ok(p.w(p.root, "full"));
  assert.match(readFileSync(join(p.root, ".worktrees/status.txt"), "utf8"), /full +under way; before: never run/);
  assert.match(p.w(p.root, "status").stdout, /full +passed on/);
});

test("the full run goes to the end, keeps its log, and runs nothing again on the same commit", (t) => {
  const p = setup(t, {
    tasks: { a: { run: "echo wrong-a; exit 1", heavy: true }, b: { run: "echo then-b", heavy: true } }, check: ["b"], full: ["a", "b"],
  });
  const r = p.w(p.root, "full");
  assert.equal(r.status, 1);
  assert.match(r.stdout, /FAILED \(a\), see (\S+)/);
  assert.match(readFileSync(r.stdout.match(/see (\S+)/)[1], "utf8"), /wrong-a[\s\S]*then-b/);
  assert.match(p.w(p.root, "full").stdout, /nothing to run again/);
  refused(p.w(p.root, "full", "--due"), /no --due any more/);
});

test("while the full checks fail, only a repair lands, and then everybody without another full run", (t) => {
  const p = setup(t);
  p.commit(p.root, "bad", "");
  refused({ ...p.w(p.root, "full"), stderr: "FAILED" }, /FAILED/);
  const dir = ok(p.w(p.root, "take", "a"));
  p.git(dir, "rm", "-q", "bad");
  p.git(dir, "commit", "-qm", "repair");
  refused(p.w(dir, "land"), /full checks fail on main/);
  assert.match(p.w(p.root, "doctor").stdout, /✗ No failed full run waits/);
  assert.match(ok(p.w(dir, "land", "--fix")), /counts as repaired[^\n]*only the next full run proves it/, "no test had a name");
  assert.match(p.w(p.root, "status").stdout, /full +FAILED \(check\) on [^\n]*; repaired since, in [0-9a-f]{8}\n(?! +log)/);
  assert.match(p.w(p.root, "doctor").stdout, /✓ No failed full run waits/);
  p.commit(dir, "c.txt", "c");
  ok(p.w(dir, "land"));
});

test("nothing starts or asks for a full run after a merge, and one that is missing or old is no warning", (t) => {
  const tasks = { some: { run: "true" }, all: { run: 'echo all >> "$LOG"' } };
  const p = setup(t, { flow: true, tasks, check: ["some"], full: ["all"] });
  ok(p.w(p.root, "release", "new", "1.0.0"));
  const said = [];
  const run = (cwd, ...args) => {
    const r = p.w(cwd, ...args);
    said.push(r.stdout, r.stderr);
    return ok(r);
  };
  const merge = (name) => {
    const dir = run(p.root, "take", `feature/${name}`);
    p.commit(dir, `${name}.txt`, name);
    run(dir, "check");
    run(dir, "land", "--to=release/1.0.0");
    run(dir, "give");
    run(dir, "done");
  };
  merge("a");
  run(p.root, "status");
  assert.equal(p.runs(), "");
  assert.doesNotMatch(said.join("\n"), /forklift full/);
  const about = () => p.w(p.root, "doctor").stdout.match(/^.*full run.*$/m)[0];
  assert.match(about(), /^✓/);
  ok(p.w(p.root, "full"));
  const file = join(p.root, ".git/forklift/lanes/full.json");
  const old = JSON.parse(readFileSync(file, "utf8"));
  old.results["release/1.0.0"].at = 0;
  writeFileSync(file, JSON.stringify(old));
  said.length = 0;
  merge("b");
  assert.match(run(p.root, "status"), /full +passed on release\/1\.0\.0, [^\n]*; 1 commit since/);
  assert.match(about(), /^✓/);
  assert.equal(p.runs(), "all\n", "the one that was asked for");
  assert.doesNotMatch(said.join("\n"), /forklift full/);
});
