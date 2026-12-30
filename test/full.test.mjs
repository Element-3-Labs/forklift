import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { fullIsDue } from "../src/land.mjs";
import { BIN, ok, refused, setup } from "./helpers.mjs";

test("the status says that a full run is under way", (t) => {
  const p = setup(t, { tasks: { a: { run: `node "${BIN}" status > ../status.txt` } }, check: ["a"], full: ["a"] });
  ok(p.w(p.root, "full"));
  assert.match(readFileSync(join(p.root, ".worktrees/status.txt"), "utf8"), /full +under way; before: never run/);
  assert.match(p.w(p.root, "status").stdout, /full +passed on/);
});

test("the full run goes to the end, keeps its log, and says when it is due", (t) => {
  const p = setup(t, {
    tasks: { a: { run: "echo wrong-a; exit 1", heavy: true }, b: { run: "echo then-b", heavy: true } }, check: ["b"], full: ["a", "b"],
  });
  const r = p.w(p.root, "full");
  assert.equal(r.status, 1);
  assert.match(r.stdout, /FAILED \(a\), see (\S+)/);
  assert.match(readFileSync(r.stdout.match(/see (\S+)/)[1], "utf8"), /wrong-a[\s\S]*then-b/);
  assert.match(p.w(p.root, "full", "--due").stdout, /nothing to run again/);
  const day = 24 * 3600_000;
  assert.equal(fullIsDue(null, "x"), true);
  assert.equal(fullIsDue({ commit: "x", ok: false, at: 0 }, "x", day), false, "the same code fails again");
  assert.equal(fullIsDue({ commit: "x", ok: false, at: 0 }, "y", 1), true, "maybe repaired");
  assert.equal(fullIsDue({ commit: "x", ok: true, at: 0 }, "y", 1), false);
  assert.equal(fullIsDue({ commit: "x", ok: true, at: 0 }, "y", day), true);
});

test("while the full checks fail, only a repair lands", (t) => {
  const p = setup(t);
  p.commit(p.root, "bad", "");
  refused({ ...p.w(p.root, "full"), stderr: "FAILED" }, /FAILED/);
  const dir = ok(p.w(p.root, "take", "a"));
  p.git(dir, "rm", "-q", "bad");
  p.git(dir, "commit", "-qm", "repair");
  refused(p.w(dir, "land"), /full checks fail on main/);
  ok(p.w(dir, "land", "--fix"));
  ok(p.w(p.root, "full"));
  p.commit(dir, "c.txt", "c");
  ok(p.w(dir, "land"));
});
