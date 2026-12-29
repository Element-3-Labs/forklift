import assert from "node:assert/strict";
import { spawn, spawnSync } from "node:child_process";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, statSync, utimesSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { test } from "node:test";
import { fullIsDue } from "../src/land.mjs";
import { next } from "../src/queue.mjs";
import { stepsOf } from "../src/results.mjs";
import { share } from "../src/project.mjs";

const BIN = join(dirname(fileURLToPath(import.meta.url)), "..", "bin", "worklane.mjs");

/** A project with a `check` that fails when a file named `bad` exists, and logs each run. */
function setup(t, more = {}) {
  const base = realpathSync(mkdtempSync(join(tmpdir(), "worklane-")));
  t.after(() => rmSync(base, { recursive: true, force: true, maxRetries: 5 }));
  const root = join(base, "project");
  mkdirSync(root);
  const log = join(base, "runs");
  writeFileSync(log, "");
  const env = {
    ...process.env, WORKLANE_CACHE: join(base, "cache"), WORKLANE_HELD: "", LOG: log,
    GIT_AUTHOR_NAME: "t", GIT_AUTHOR_EMAIL: "t@t", GIT_COMMITTER_NAME: "t", GIT_COMMITTER_EMAIL: "t@t", GIT_CONFIG_GLOBAL: "/dev/null",
  };
  const run = (cwd, command, ...args) => spawnSync(command, args, { cwd, env, encoding: "utf8" });
  const git = (cwd, ...args) => {
    const r = run(cwd, "git", ...args);
    assert.equal(r.status, 0, `git ${args.join(" ")}: ${r.stderr}`);
    return r.stdout.trim();
  };
  const w = (cwd, ...args) => run(cwd, process.execPath, BIN, ...args);
  const start = (cwd, ...args) =>
    new Promise((resolve) => {
      const c = spawn(process.execPath, [BIN, ...args], { cwd, env });
      let out = "";
      for (const s of [c.stdout, c.stderr]) s.on("data", (d) => { out += d; });
      c.on("close", (status) => resolve({ status, out }));
    });
  const commit = (cwd, file, text) => {
    writeFileSync(join(cwd, file), text);
    git(cwd, "add", "-A");
    git(cwd, "commit", "-qm", file);
  };
  git(root, "init", "-q", "-b", "main");
  writeFileSync(join(root, ".gitignore"), ".worktrees\nbuild\nout\n");
  writeFileSync(join(root, "worklane.json"), JSON.stringify({
    worktrees: 2, keepFree: 0, warm: ["build"],
    tasks: {
      check: { run: 'echo run >> "$LOG"; ls | tr "\\n" " " >> "$LOG"; sleep ${SLOW:-0}; test ! -e bad' },
      make: { inputs: ["src.txt"], run: 'echo make >> "$LOG"; mkdir -p out; cp src.txt out/made', outputs: ["out"], heavy: true },
    },
    check: ["check"], ...more,
  }));
  commit(root, "src.txt", "one");
  return { base, root, env, git, w, start, commit, runs: () => readFileSync(log, "utf8"), lane: (n) => join(root, ".worktrees", n) };
}
const ok = (r) => {
  assert.equal(r.status, 0, r.stderr + r.stdout);
  return r.stdout.trim();
};
const refused = (r, about) => {
  assert.equal(r.status, 1, r.stdout);
  assert.match(r.stderr ?? r.out, about);
};

test("two agents get different worktrees, a third is told who has them", async (t) => {
  const p = setup(t);
  const [a, b] = await Promise.all([p.start(p.root, "take", "a"), p.start(p.root, "take", "b")]);
  assert.deepEqual([a.status, b.status], [0, 0], a.out + b.out);
  assert.notEqual(a.out, b.out);
  refused(p.w(p.root, "take", "c"), /No free worktree[\s\S]*lane-1 {2}[ab], for/);
  refused(p.w(p.root, "take", "main"), /can't be the name/);
});

test("a worktree is only given back when nothing is lost", (t) => {
  const p = setup(t);
  const dir = ok(p.w(p.root, "take", "a"));
  writeFileSync(join(dir, "new.txt"), "x");
  refused(p.w(dir, "give"), /uncommitted work[\s\S]*new\.txt/);
  p.commit(dir, "new.txt", "x");
  refused(p.w(dir, "give"), /not in main/);
  assert.match(ok(p.w(dir, "give", "--keep")), /a keeps its commits/);
  assert.equal(p.git(p.root, "show", "a:new.txt"), "x");
  assert.equal(ok(p.w(p.root, "take", "a")), dir, "the same folder, with the branch");
  assert.equal(readFileSync(join(dir, "new.txt"), "utf8"), "x");
});

test("a worktree with a program running in it, or with someone's work, is left alone", async (t) => {
  const p = setup(t);
  const dir = ok(p.w(p.root, "take", "a"));
  const child = spawn("sleep", ["30"], { cwd: dir, detached: true }); // as a server started by an earlier command
  t.after(() => child.kill());
  await new Promise((r) => child.on("spawn", r));
  refused(p.w(dir, "give"), /Still running in lane-1: sleep/);
  child.kill();
  await new Promise((r) => child.on("exit", r));
  // The command that it is a part of doesn't count.
  const piped = spawnSync("sh", ["-c", `"${process.execPath}" "${BIN}" give | cat`], { cwd: dir, env: p.env, encoding: "utf8" });
  assert.match(piped.stdout, /lane-1 is free/, piped.stderr);
  writeFileSync(join(dir, "mine.txt"), "x"); // without taking it
  assert.equal(ok(p.w(p.root, "take", "b")), p.lane("lane-2"));
  refused(p.w(p.root, "take", "c"), /lane-1: has uncommitted work/);
  assert.ok(existsSync(join(dir, "mine.txt")));
});

test("builds stay in the worktree, and what differs between two branches is dated now", (t) => {
  const p = setup(t);
  p.commit(p.root, "same.txt", "s");
  const dir = ok(p.w(p.root, "take", "a"));
  mkdirSync(join(dir, "build"));
  writeFileSync(join(dir, "build", "cache"), "warm");
  const old = new Date(1e12);
  p.commit(dir, "src.txt", "two");
  ok(p.w(dir, "land"));
  ok(p.w(dir, "give"));
  p.commit(p.root, "src.txt", "three");
  utimesSync(join(dir, "src.txt"), old, old);
  utimesSync(join(dir, "same.txt"), old, old);
  assert.equal(ok(p.w(p.root, "take", "b")), dir);
  assert.equal(readFileSync(join(dir, "build", "cache"), "utf8"), "warm");
  assert.equal(readFileSync(join(dir, "src.txt"), "utf8"), "three");
  assert.ok(Date.now() - statSync(join(dir, "src.txt")).mtimeMs < 60_000, "a build tool sees that it changed");
  assert.equal(statSync(join(dir, "same.txt")).mtimeMs, 1e12, "and that this one didn't");
});

test("land: checked on top of main, main's checkout keeps its own changes", (t) => {
  const p = setup(t);
  const dir = ok(p.w(p.root, "take", "a"));
  p.commit(dir, "a.txt", "a");
  p.commit(p.root, "b.txt", "b"); // main moved since
  writeFileSync(join(p.root, "src.txt"), "being edited");
  ok(p.w(dir, "land"));
  assert.match(p.runs(), /run\na\.txt b\.txt/, "checked with both");
  assert.equal(readFileSync(join(p.root, "a.txt"), "utf8"), "a");
  assert.equal(readFileSync(join(p.root, "src.txt"), "utf8"), "being edited");
  assert.equal(p.git(dir, "rev-parse", "HEAD"), p.git(p.root, "rev-parse", "main"));
  ok(p.w(dir, "give"));
  assert.equal(p.git(p.root, "branch", "--list", "a"), "");
});

test("a failed check, a conflict and uncommitted work leave main as it was", (t) => {
  const p = setup(t);
  const dir = ok(p.w(p.root, "take", "a"));
  const before = p.git(p.root, "rev-parse", "main");
  writeFileSync(join(dir, "x"), "");
  refused(p.w(dir, "land"), /Commit your work first/);
  p.commit(dir, "bad", "");
  refused(p.w(dir, "land"), /"check" fails once it is on top of main/);
  assert.equal(p.git(p.root, "rev-parse", "main"), before);
  p.git(dir, "rm", "-q", "bad");
  p.commit(dir, "src.txt", "mine");
  p.commit(p.root, "src.txt", "theirs");
  const moved = p.git(p.root, "rev-parse", "main");
  refused(p.w(dir, "land"), /Conflicts with main[\s\S]*src\.txt/);
  assert.equal(p.git(p.root, "rev-parse", "main"), moved);
  assert.equal(readFileSync(join(dir, "src.txt"), "utf8"), "mine");
});

test("two branches land one after the other, each checked with what came before", async (t) => {
  const p = setup(t);
  const [a, b] = ["a", "b"].map((n) => {
    const dir = ok(p.w(p.root, "take", n));
    p.commit(dir, `${n}.txt`, n);
    return dir;
  });
  p.env.SLOW = "0.4";
  const r = await Promise.all([p.start(a, "land"), p.start(b, "land")]);
  assert.deepEqual(r.map((x) => x.status), [0, 0], r.map((x) => x.out).join());
  assert.equal(p.runs().match(/run/g).length, 2, "no check was run twice");
  assert.match(p.runs(), /a\.txt b\.txt/);
  assert.ok(existsSync(join(p.root, "a.txt")) && existsSync(join(p.root, "b.txt")));
});

test("a landing killed halfway changes nothing and blocks nobody; main moved by hand is checked again", async (t) => {
  const p = setup(t);
  const dir = ok(p.w(p.root, "take", "a"));
  p.commit(dir, "a.txt", "a");
  const before = p.git(p.root, "rev-parse", "main");
  const started = async (n) => {
    while ((p.runs().match(/run/g) ?? []).length < n) await new Promise((r) => setTimeout(r, 20));
  };
  const c = spawn(process.execPath, [BIN, "land"], { cwd: dir, env: { ...p.env, SLOW: "2" } });
  await started(1);
  c.kill("SIGKILL");
  await new Promise((r) => c.on("exit", r));
  assert.equal(p.git(p.root, "rev-parse", "main"), before);
  p.env.SLOW = "0.6";
  const second = p.start(dir, "land");
  await started(2);
  p.commit(p.root, "by-hand.txt", "x");
  const r = await second;
  assert.equal(r.status, 0, r.out);
  assert.match(r.out, /main moved meanwhile/);
  assert.match(p.runs(), /a\.txt by-hand\.txt/);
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
  rmSync(join(p.root, "worklane.json"));
  for (const [f, text] of Object.entries(files)) {
    mkdirSync(dirname(join(p.root, f)), { recursive: true });
    writeFileSync(join(p.root, f), typeof text === "string" ? text : JSON.stringify(text));
  }
  p.git(p.root, "add", "-A");
  p.git(p.root, "commit", "-qm", "files");
  p.settings = () => JSON.parse(readFileSync(join(p.root, "worklane.json"), "utf8"));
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

test("a project's first settings land with worklane itself", (t) => {
  const p = repo(t, { "a.txt": "a" });
  const first = p.lane("setup");
  p.git(p.root, "worktree", "add", "-q", "-b", "setup", first);
  ok(p.w(first, "init"));
  writeFileSync(join(first, "worklane.json"), JSON.stringify({ tasks: { t: { run: "test -e worklane.json" } }, check: ["t"] }));
  p.git(first, "add", "-A");
  p.git(first, "commit", "-qm", "setup");
  ok(p.w(first, "land"));
  assert.ok(existsSync(join(p.root, "worklane.json")));
  ok(p.w(p.root, "take", "next"));
});

test("init keeps what is there, and can be run again", (t) => {
  const p = repo(t, { "CLAUDE.md": "# Mine\n\nKeep this.\n" });
  ok(p.w(p.root, "init"));
  const once = readFileSync(join(p.root, "CLAUDE.md"), "utf8");
  assert.match(once, /^# Mine\n\nKeep this\.\n[\s\S]*worklane land/);
  writeFileSync(join(p.root, "CLAUDE.md"), `${once.replace("never by hand", "changed")}\nAfter.\n`);
  const settings = readFileSync(join(p.root, "worklane.json"), "utf8");
  ok(p.w(p.root, "init"));
  assert.equal(readFileSync(join(p.root, "CLAUDE.md"), "utf8"), `${once}\nAfter.\n`);
  assert.equal(readFileSync(join(p.root, "worklane.json"), "utf8"), settings);
  assert.equal(readFileSync(join(p.root, ".gitignore"), "utf8").match(/worktrees/g).length, 1);
});

test("doctor names what is missing, with its guide", (t) => {
  const p = repo(t, { "package.json": {}, ".env": "KEY=1" });
  ok(p.w(p.root, "init"));
  const r = p.w(p.root, "doctor");
  assert.equal(r.status, 1);
  assert.match(r.stdout, /✗ There are checks before a merge/);
  assert.match(r.stdout, /✗ No secrets in git[\s\S]*\.env\n {4}worklane guide safety/);
  assert.match(r.stdout, /✓ Agents are told how to work here/);
  for (const [, topic] of r.stdout.matchAll(/worklane guide (\S+)/g)) ok(p.w(p.root, "guide", topic));
});

test("the guides: listed, linked, and about no project", () => {
  const root = join(dirname(BIN), "..");
  const list = spawnSync(process.execPath, [BIN, "guide"], { encoding: "utf8" }).stdout;
  const readme = readFileSync(join(root, "README.md"), "utf8");
  for (const [, topic] of list.matchAll(/^ {2}(\S+)/gm)) assert.ok(readme.includes(`guides/${topic}.md`), topic);
  const files = spawnSync("git", ["ls-files", "-co", "--exclude-standard"], { cwd: root, encoding: "utf8" }).stdout.trim().split("\n");
  // Names of projects, companies or people that used it first, hidden here so that this file passes too.
  const names = new RegExp(["ho" + "my", "lith" + "ium", "bos" + "sel", "oliv" + "ier", "/Us" + "ers/"].join("|"), "i");
  for (const f of files) assert.doesNotMatch(readFileSync(join(root, f), "utf8"), names, f);
});

test("the skill only names guides that exist, and guides only name guides that exist", () => {
  const root = join(dirname(BIN), "..");
  const topics = [...spawnSync(process.execPath, [BIN, "guide"], { encoding: "utf8" }).stdout.matchAll(/^ {2}(\S+)/gm)].map((m) => m[1]);
  const skill = readFileSync(join(root, "SKILL.md"), "utf8");
  assert.match(skill, /^---\nname: worklane\ndescription: ".{50,1000}"\n/);
  for (const [, topic] of skill.matchAll(/guides\/([\w-]+)\.md/g)) assert.ok(topics.includes(topic), topic);
  for (const f of topics)
    for (const [, topic] of readFileSync(join(root, "guides", `${f}.md`), "utf8").matchAll(/(?:worklane guide|[Ss]ee) `?([a-z-]+)`/g))
      assert.ok(topics.includes(topic), `${f} names ${topic}`);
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
