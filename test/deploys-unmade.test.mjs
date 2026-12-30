import assert from "node:assert/strict";
import { test } from "node:test";
import { deploysUnmade } from "../src/doctor.mjs";
import { ok, repo } from "./helpers.mjs";

const flow = (...steps) => `on:\n  push:\n    branches: [main]\njobs:\n  test:\n    steps:\n      - run: npm run build\n  deploy:\n    steps:\n      - uses: actions/checkout@v7\n${steps.map((s) => `      - ${s}\n`).join("")}`;
const SEND = "run: npx wrangler pages deploy site/dist --project-name=x";
const ignored = (f) => ["dist", "site/dist", "build"].includes(f);

test("a folder that is deployed but never built in that job is found", () => {
  const found = (...steps) => deploysUnmade(flow(...steps), ignored);
  assert.deepEqual(found("run: npm test", SEND), ["site/dist"], "another job builds it, on another computer");
  assert.deepEqual(found("run: npm test # it runs the build", SEND), ["site/dist"], "only in a comment");
  assert.deepEqual(found(SEND, "run: npm run build"), ["site/dist"], "too late");
  assert.deepEqual(found("run: npx wrangler pages deploy build"), ["build"], "that is its name");
  assert.deepEqual(found("run: npx netlify deploy --prod --dir=./dist/"), ["dist"]);
  assert.deepEqual(found("uses: actions/upload-pages-artifact@v4\n        with:\n          path: dist"), ["dist"]);
});

test("nothing is said of what is built, brought or in git", () => {
  const found = (...steps) => deploysUnmade(flow(...steps), ignored);
  assert.deepEqual(found("run: npm run build --prefix site", SEND), []);
  assert.deepEqual(found("run: npm run build && npx wrangler pages deploy dist"), []);
  assert.deepEqual(found("run: |\n          npm run build\n          npx wrangler pages deploy dist"), []);
  assert.deepEqual(found("uses: actions/download-artifact@v5", SEND), []);
  assert.deepEqual(found("run: npx wrangler pages deploy public"), [], "git has it");
  assert.deepEqual(found("run: npx wrangler deploy"), [], "it names no folder");
  assert.deepEqual(found("uses: actions/cache@v5\n        with:\n          path: dist"), [], "nothing is deployed");
});

test("doctor says which workflow it is", (t) => {
  const files = (steps) => ({ "package.json": {}, ".gitignore": "dist/\n.worktrees\n", ".github/workflows/site.yml": flow(...steps) });
  const about = (steps) => {
    const p = repo(t, files(steps));
    ok(p.w(p.root, "init"));
    return p.w(p.root, "doctor").stdout.match(/. What is deployed is built.*(\n {4}.*)?/)?.[0];
  };
  assert.match(about(["run: npm test", SEND]), /^✗[\s\S]*site\.yml deploys site\/dist/);
  assert.match(about(["run: npm run build", SEND]), /^✓/);
});
