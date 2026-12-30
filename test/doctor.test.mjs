import assert from "node:assert/strict";
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { ok, repo, setup } from "./helpers.mjs";

test("doctor names what is missing, with its guide", (t) => {
  const p = repo(t, { "package.json": {}, ".env": "KEY=1" });
  ok(p.w(p.root, "init"));
  const r = p.w(p.root, "doctor");
  assert.equal(r.status, 1);
  assert.match(r.stdout, /✗ There are checks before a merge/);
  assert.match(r.stdout, /✗ No secrets in git[\s\S]*\.env\n {4}forklift guide safety/);
  assert.match(r.stdout, /✓ Agents are told how to work here/);
  for (const [, topic] of r.stdout.matchAll(/forklift guide (\S+)/g)) ok(p.w(p.root, "guide", topic));
});

test("doctor names the ignored .env files that no worktree gets", (t) => {
  const p = repo(t, { "package.json": {}, ".gitignore": ".env*\n.worktrees\n" });
  ok(p.w(p.root, "init"));
  const about = () => p.w(p.root, "doctor").stdout.match(/. The worktrees get the files.*(\n {4}.*)?/)?.[0];
  assert.equal(about(), undefined, "nothing to say without one");
  writeFileSync(join(p.root, ".env.local"), "KEY=1");
  assert.match(about(), /^✗[\s\S]*\.env\.local/);
  writeFileSync(join(p.root, "forklift.json"), JSON.stringify({ ...p.settings(), install: [{ when: ["package.json"], run: "cp ../../.env.local ." }] }));
  assert.match(about(), /^✓/);
});

test("doctor asks for Rust builds with little debug info", (t) => {
  const p = repo(t, { "server/Cargo.lock": "", "server/Cargo.toml": '[workspace]\n[profile.dev.package."*"]\ndebug = false\n' });
  ok(p.w(p.root, "init"));
  const about = () => p.w(p.root, "doctor").stdout.match(/. Rust debug builds.*(\n {4}.*)?/)?.[0];
  assert.match(about(), /^✗[\s\S]*server\/Cargo\.toml/, "the libraries alone aren't enough");
  for (const [value, sign] of [["false", "✓"], ['"line-tables-only"', "✓"], ["true", "✗"]]) {
    writeFileSync(join(p.root, "server/Cargo.toml"), `[profile.dev]\nopt-level = 0\ndebug = ${value} # why\n\n[profile.release]\ndebug = false\n`);
    assert.ok(about().startsWith(sign), value);
  }
});

test("doctor asks for a lock file only where there is something to install", (t) => {
  const p = repo(t, { "package.json": {}, "site/package.json": { devDependencies: { x: "1" } }, "site/package-lock.json": "{}" });
  ok(p.w(p.root, "init"));
  const about = () => p.w(p.root, "doctor").stdout.match(/. One lock file.*(\n {4}.*)?/)?.[0];
  const has = (json) => writeFileSync(join(p.root, "package.json"), JSON.stringify(json));
  assert.equal(about(), undefined, "nothing to install at the root");
  has({ dependencies: {}, scripts: { test: "x" } });
  assert.equal(about(), undefined, "an empty list is nothing");
  for (const json of [{ dependencies: { x: "1" } }, { devDependencies: { x: "1" } }, { workspaces: ["packages/*"] }]) {
    has(json);
    assert.match(about(), /^✗[\s\S]*Commit the lock file/, JSON.stringify(json));
  }
  p.commit(p.root, "package-lock.json", "{}");
  assert.match(about(), /^✓/);
  has({});
  p.commit(p.root, "yarn.lock", "");
  assert.match(about(), /^✗[\s\S]*Keep the one/, "two are one too many, whatever is to be installed");
});

test("doctor judges a worktree by the settings of its own branch", (t) => {
  const p = setup(t);
  const dir = ok(p.w(p.root, "take", "feature/x"));
  const about = (at) => p.w(at, "doctor").stdout.match(/. There are checks before a merge/)?.[0];
  assert.match(about(dir), /^✓/);
  writeFileSync(join(dir, "forklift.json"), JSON.stringify({ ...JSON.parse(readFileSync(join(dir, "forklift.json"), "utf8")), check: [] }));
  assert.match(about(dir), /^✗/, "what the branch brings counts before it is merged");
  assert.match(about(p.root), /^✓/);
});
