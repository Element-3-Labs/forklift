import assert from "node:assert/strict";
import { readdirSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { ABOUT, GUARDS, holding, related } from "../scripts/related.mjs";

const root = join(import.meta.dirname, "..");
const all = readdirSync(join(root, "test")).filter((f) => f.endsWith(".test.mjs")).map((f) => f.replace(".test.mjs", ""));
const names = (...files) => [...related(files, all).tests.keys()].sort();

test("a change asks for the tests about it, and never for all of them", () => {
  assert.deepEqual(names("src/space.mjs"), ["clean", "space"]);
  assert.deepEqual(names("test/queue.test.mjs"), ["queue"]);
  assert.deepEqual(names("DOCUMENTATION.md"), ["guide"]);
  assert.deepEqual(names("site/src/index.html"), ["guide"]);
  assert.deepEqual(names("README.md", "SKILL.md", "assets/forklift-logo.png"), []);
  assert.ok(names("src/release.mjs").includes("release-publish"));
  for (const f of ["bin/forklift.mjs", "test/helpers.mjs", "new/thing.txt"]) assert.deepEqual(names(f), [...GUARDS].sort(), f);
});

test("every module is placed, and every test named in the table exists", () => {
  const files = readdirSync(join(root, "src")).map((f) => `src/${f}`);
  assert.deepEqual(related(files, all).unknown, []);
  assert.deepEqual([...GUARDS, ...Object.values(ABOUT).flat()].filter((t) => !all.includes(t)), []);
});

test("the tests that failed are found by their names", () => {
  assert.deepEqual(holding(["it lands"], { land: 'test("it lands", ...)', queue: 'test("it waits", ...)' }), ["land"]);
});
