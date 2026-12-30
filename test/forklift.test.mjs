import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { chmodSync, existsSync, mkdirSync, readFileSync, rmSync, utimesSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { fullIsDue } from "../src/land.mjs";
import { next } from "../src/queue.mjs";
import { stepsOf } from "../src/results.mjs";
import { share } from "../src/project.mjs";
import { BIN, ok, refused, setup } from "./helpers.mjs";

test("a result is made once for every worktree, and again when its files change", (t) => {
  const p = setup(t);
  const [a, b] = [ok(p.w(p.root, "take", "a")), ok(p.w(p.root, "take", "b"))];
  const made = () => p.runs().match(/make/g).length;
  ok(p.w(a, "run", "make"));
  assert.match(ok(p.w(b, "run", "make")), /already passed/);
  assert.equal(readFileSync(join(b, "out", "made"), "utf8"), "one");
  assert.equal(made(), 1);
  writeFileSync(join(b, "src.txt"), "two");
  utimesSync(join(b, "src.txt"), new Date(0), new Date(0)); // an old date doesn't fool it
  ok(p.w(b, "run", "make"));
  assert.equal(readFileSync(join(b, "out", "made"), "utf8"), "two");
  assert.equal(readFileSync(join(a, "out", "made"), "utf8"), "one");
  assert.equal(made(), 2);
});

test("install commands run when their files change", (t) => {
  const p = setup(t, { install: [{ when: ["lock"], run: 'echo install >> "$LOG"' }] });
  const n = () => (p.runs().match(/install/g) ?? []).length;
  const dir = ok(p.w(p.root, "take", "a"));
  assert.equal(n(), 1);
  ok(p.w(dir, "give"));
  ok(p.w(p.root, "take", "b"));
  assert.equal(n(), 1);
  ok(p.w(dir, "give"));
  p.commit(p.root, "lock", "2");
  ok(p.w(p.root, "take", "c"));
  assert.equal(n(), 2);
});

test("clean only empties what git ignores, in worktrees that nobody has", (t) => {
  const p = setup(t, { warm: ["build", "src.txt"] });
  const [a, b] = [ok(p.w(p.root, "take", "a")), ok(p.w(p.root, "take", "b"))];
  for (const d of [a, b]) mkdirSync(join(d, "build"));
  ok(p.w(a, "give"));
  ok(p.w(p.root, "clean"));
  assert.ok(existsSync(join(a, "build")), "enough room");
  ok(p.w(p.root, "clean", "--now"));
  assert.deepEqual([a, b].map((d) => existsSync(join(d, "build"))), [false, true]);
  assert.ok(existsSync(join(a, "src.txt")));
});

test("the queue: shortest first, patience, last; and the share of a build", () => {
  const long = { pid: 1, at: 0, expected: 1500 };
  const short = { pid: 2, at: 5, expected: 30 };
  assert.equal(next([long, short], 10, 100), short);
  assert.equal(next([long, short], 101, 100), long);
  assert.equal(next([{ ...short, last: true }, long], 1000, 100), long);
  assert.equal(next([], 1), undefined);
  assert.equal(share(2, 12), 6);
});

test("settings that are wrong are named", (t) => {
  const p = setup(t, { check: ["nothing"] });
  refused(p.w(p.root, "status"), /the task "nothing"/);
  chmodSync(p.root, 0o755);
  refused(p.w(p.base, "status"), /not in a git repository/);
});

/** A repository with these files, committed. */
function repo(t, files) {
  const p = setup(t);
  rmSync(join(p.root, "forklift.json"));
  for (const [f, text] of Object.entries(files)) {
    mkdirSync(dirname(join(p.root, f)), { recursive: true });
    writeFileSync(join(p.root, f), typeof text === "string" ? text : JSON.stringify(text));
  }
  p.git(p.root, "add", "-A");
  p.git(p.root, "commit", "-qm", "files");
  p.settings = () => JSON.parse(readFileSync(join(p.root, "forklift.json"), "utf8"));
  return p;
}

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

test("the README is the only documentation: whole, and about no project", () => {
  const root = join(dirname(BIN), "..");
  const cli = (...args) => spawnSync(process.execPath, [BIN, ...args], { encoding: "utf8" }).stdout;
  const readme = readFileSync(join(root, "README.md"), "utf8");
  const listed = [...cli("guide").matchAll(/^ {2}(\S+)/gm)].map((m) => m[1]);
  assert.ok(listed.length >= 20);
  for (const topic of listed) assert.match(cli("guide", topic), /^## .+\n[\s\S]{200}/, topic);
  assert.doesNotMatch(cli("guide", "worktrees"), /What to test/, "one section only");
  assert.match(cli("guide", "worktrees"), /### Removing one/, "with its parts");
  // Every command and option of the help is explained there.
  const commands = readme.slice(readme.indexOf("\n## Commands\n"), readme.indexOf("<!-- guide:"));
  const help = cli("help");
  for (const [, command] of help.matchAll(/^ {2}([a-z]+)\b/gm)) assert.match(commands, new RegExp(`\`${command}\\b`), command);
  for (const [option] of help.matchAll(/--[a-z-]+[a-z]/g)) assert.ok(commands.includes(option), option);
  // Links go to sections that exist, once each.
  const text = readme.replace(/^```[\s\S]*?^```$/gm, "");
  const anchors = [...text.matchAll(/^#+ (.+)$/gm)].map(([, t]) => t.toLowerCase().replace(/[^\p{L}\p{N}_ -]/gu, "").replaceAll(" ", "-"));
  for (const [, to] of text.matchAll(/\]\(#([^)]+)\)/g)) assert.equal(anchors.filter((a) => a === to).length, 1, to);
  const files = spawnSync("git", ["ls-files", "-co", "--exclude-standard"], { cwd: root, encoding: "utf8" }).stdout.trim().split("\n");
  // Names of projects, companies or people that used it first, hidden here so that this file passes too.
  const names = new RegExp(["ho" + "my", "lith" + "ium", "bos" + "sel", "oliv" + "ier", "/Us" + "ers/"].join("|"), "i");
  for (const f of files) assert.doesNotMatch(readFileSync(join(root, f), "utf8"), names, f);
});

test("what names a guide names one that exists", () => {
  const root = join(dirname(BIN), "..");
  const topics = [...spawnSync(process.execPath, [BIN, "guide"], { encoding: "utf8" }).stdout.matchAll(/^ {2}(\S+)/gm)].map((m) => m[1]);
  const skill = readFileSync(join(root, "SKILL.md"), "utf8");
  assert.match(skill, /^---\nname: forklift\ndescription: ".{50,1000}"\n/);
  for (const text of [skill, readFileSync(join(root, "README.md"), "utf8")])
    for (const [, topic] of text.matchAll(/forklift guide ([a-z][a-z-]*)`/g)) assert.ok(topics.includes(topic), topic);
});

test("light tasks run together, and only what failed is shown", (t) => {
  const tasks = { lint: {}, types: {}, unit: { after: ["types"] }, build: { heavy: true }, e2e: { queued: true }, last: {} };
  assert.deepEqual(stepsOf(Object.keys(tasks), tasks), [["lint", "types"], ["unit"], ["build"], ["e2e"], ["last"]]);
  const p = setup(t, {
    tasks: { a: { run: "sleep 1; echo fine-a" }, b: { run: "sleep 1; echo wrong-b; exit 3" }, c: { run: "sleep 1" }, d: { run: "echo never", after: ["b"] } },
    check: ["a", "b", "c", "d"],
  });
  const start = Date.now();
  const r = p.w(p.root, "check");
  assert.equal(r.status, 1);
  assert.ok(Date.now() - start < 2800, "at the same time");
  assert.match(r.stderr, /── b\nwrong-b[\s\S]*✗ b failed/);
  assert.doesNotMatch(r.stdout + r.stderr, /fine-a|never/);
});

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
