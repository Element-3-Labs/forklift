import assert from "node:assert/strict";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { next } from "../src/queue.mjs";
import { ok, repo } from "./helpers.mjs";

test("init finds what a project is made of", (t) => {
  const nuxt = repo(t, { "package.json": { scripts: { lint: "x", test: "y", build: "z" }, devDependencies: { nuxt: "4" } }, "pnpm-lock.yaml": "", "nuxt.config.ts": "", ".gitignore": ".output\n" });
  ok(nuxt.w(nuxt.root, "init"));
  assert.deepEqual(nuxt.settings().presets, ["pnpm", "nuxt"]);
  assert.deepEqual(nuxt.settings().check, ["lint", "test", "build"]);
  assert.deepEqual(nuxt.settings().tasks.build.outputs, [".output"]);
  assert.deepEqual(nuxt.settings().install, [{ when: ["nuxt.config.ts"], run: "pnpm exec nuxt prepare" }]);
  const mixed = repo(t, {
    "package.json": { scripts: { typecheck: "x" } }, "package-lock.json": "{}",
    "apps/web/package.json": { dependencies: { next: "16" } }, "server/Cargo.toml": "", "server/Cargo.lock": "",
  });
  ok(mixed.w(mixed.root, "init"));
  const s = mixed.settings();
  assert.deepEqual(s.presets, ["npm", "cargo"]);
  assert.deepEqual(s.warm, ["apps/web/.next", "server/target"]);
  assert.match(s.tasks["clippy-server"].run, /--manifest-path server\/Cargo\.toml/);
  const bare = repo(t, { "main.c": "" });
  assert.match(ok(bare.w(bare.root, "init")), /no known technology; checks: none found/);
  ok(bare.w(bare.root, "status"));
});

test("init keeps a project's own checks and its folder of worktrees", (t) => {
  const p = repo(t, {
    "package.json": { scripts: { typecheck: "x", test: "y", check: "z", "test:related": "r", "test:full": "f" } }, "pnpm-lock.yaml": "",
    "Cargo.toml": "", "Cargo.lock": "", ".gitignore": ".claude/worktrees/\n",
  });
  assert.match(ok(p.w(p.root, "init")), /Look at "test:full"/);
  const s = p.settings();
  assert.equal(s.folder, ".claude/worktrees");
  assert.deepEqual(s.check, ["typecheck", "check", "test:related"]);
  assert.deepEqual(s.full, ["typecheck", "test", "clippy", "cargo-test", "check", "test:full"], "what is slow is not forgotten");
  assert.equal(readFileSync(join(p.root, ".gitignore"), "utf8").match(/worktrees/g).length, 1);
  ok(p.w(p.root, "status"));
});

test("a project's first settings land with forklift itself", (t) => {
  const p = repo(t, { "a.txt": "a" });
  const first = p.lane("setup");
  p.git(p.root, "worktree", "add", "-q", "-b", "fix/setup", first);
  ok(p.w(first, "init"));
  writeFileSync(join(first, "forklift.json"), JSON.stringify({ tasks: { t: { run: "test -e forklift.json" } }, check: ["t"] }));
  p.git(first, "add", "-A");
  p.git(first, "commit", "-qm", "setup");
  ok(p.w(first, "land", "--to=main"));
  assert.ok(existsSync(join(p.root, "forklift.json")));
  ok(p.w(p.root, "take", "fix/next"));
});

test("init keeps what is there, and can be run again", (t) => {
  const p = repo(t, { "CLAUDE.md": "# Mine\n\nKeep this.\n" });
  ok(p.w(p.root, "init"));
  const once = readFileSync(join(p.root, "CLAUDE.md"), "utf8");
  assert.match(once, /^# Mine\n\nKeep this\.\n[\s\S]*forklift land/);
  writeFileSync(join(p.root, "CLAUDE.md"), `${once.replace("never by hand", "changed")}\nAfter.\n`);
  const settings = readFileSync(join(p.root, "forklift.json"), "utf8");
  ok(p.w(p.root, "init"));
  assert.equal(readFileSync(join(p.root, "CLAUDE.md"), "utf8"), `${once}\nAfter.\n`);
  assert.equal(readFileSync(join(p.root, "forklift.json"), "utf8"), settings);
  assert.equal(readFileSync(join(p.root, ".gitignore"), "utf8").match(/worktrees/g).length, 1);
});

test("init adds the hooks for Claude Code, beside a project's own settings", (t) => {
  const p = repo(t, { ".claude/settings.json": { model: "x" } });
  const file = join(p.root, ".claude/settings.json");
  const text = () => readFileSync(file, "utf8");
  const before = text();
  ok(p.w(p.root, "init", "--no-hooks"));
  assert.equal(text(), before);
  ok(p.w(p.root, "init"));
  assert.equal(text(), before, "that choice stays");
  assert.match(ok(p.w(p.root, "init", "--hooks")), /hooks for Claude Code/);
  const s = p.settings();
  delete s.hooks;
  writeFileSync(join(p.root, "forklift.json"), JSON.stringify(s));
  const once = text();
  assert.equal(JSON.parse(once).model, "x");
  assert.match(once, /forklift hook/);
  assert.doesNotMatch(ok(p.w(p.root, "init", "--hooks")), /hooks for Claude Code/, "nothing to add");
  assert.equal(text(), once);
  writeFileSync(file, "{ // mine");
  assert.match(ok(p.w(p.root, "init")), /not valid JSON/);
  assert.equal(text(), "{ // mine");
});
