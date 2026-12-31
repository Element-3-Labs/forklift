import assert from "node:assert/strict";
import { spawn, spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

// What the person who runs the tests chose for themselves.
delete process.env.FORKLIFT_PROGRESS;
// Those of a session of Claude Code that runs them.
delete process.env.CLAUDE_ENV_FILE;

export const BIN = join(dirname(fileURLToPath(import.meta.url)), "..", "bin", "forklift.mjs");

/** A project with a `check` that fails when a file named `bad` exists, and logs each run. */
export function setup(t, more = {}) {
  const base = realpathSync(mkdtempSync(join(tmpdir(), "forklift-")));
  t.after(() => rmSync(base, { recursive: true, force: true, maxRetries: 5 }));
  const root = join(base, "project");
  mkdirSync(root);
  // Keys are looked for in the home folder: never in that of who runs the tests.
  const home = join(base, "home");
  mkdirSync(home);
  const log = join(base, "runs");
  writeFileSync(log, "");
  const env = {
    ...process.env, HOME: home, FORKLIFT_CACHE: join(base, "cache"), FORKLIFT_CONFIG: join(base, "config"), FORKLIFT_HELD: "", FORKLIFT_RUN: "", FORKLIFT_BASE: "", FORKLIFT_FAILED: "", FORKLIFT_LAST: "", FORKLIFT_LIMIT: "", FORKLIFT_REPORT: "", FORKLIFT_TIMES: "", FORKLIFT_NOTIFY: "off", FORKLIFT_REFRESH: "off", LOG: log,
    GIT_AUTHOR_NAME: "t", GIT_AUTHOR_EMAIL: "t@t", GIT_COMMITTER_NAME: "t", GIT_COMMITTER_EMAIL: "t@t", GIT_CONFIG_GLOBAL: "/dev/null",
  };
  const plain = (cwd, command, ...args) => spawnSync(command, args, { cwd, env, encoding: "utf8" });
  /** Without the sign at the start of what forklift says: say.test looks at that. */
  const unsigned = (text) => text.replace(/🦺 \S+ · /gu, "");
  const run = (...args) => {
    const r = plain(...args);
    return { ...r, stdout: unsigned(r.stdout ?? ""), stderr: unsigned(r.stderr ?? "") };
  };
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
      c.on("close", (status) => resolve({ status, out: unsigned(out) }));
    });
  const commit = (cwd, file, text) => {
    writeFileSync(join(cwd, file), text);
    git(cwd, "add", "-A");
    git(cwd, "commit", "-qm", file);
  };
  /** A server of its own, as `origin`. Returns its folder. */
  const server = () => {
    const dir = join(base, "server.git");
    git(base, "init", "-q", "--bare", "-b", "main", dir);
    git(root, "remote", "add", "origin", dir);
    return dir;
  };
  git(root, "init", "-q", "-b", "main");
  writeFileSync(join(root, ".gitignore"), ".worktrees\nbuild\nout\n");
  writeFileSync(join(root, "forklift.json"), JSON.stringify({
    flow: false, worktrees: 2, keepFree: 0, warm: ["build"],
    tasks: {
      check: { run: 'echo run >> "$LOG"; ls | tr "\\n" " " >> "$LOG"; sleep ${SLOW:-0}; test ! -e bad' },
      make: { inputs: ["src.txt"], run: 'echo make >> "$LOG"; mkdir -p out; cp src.txt out/made', outputs: ["out"], heavy: true },
    },
    check: ["check"], ...more,
  }));
  commit(root, "src.txt", "one");
  return { base, root, home, env, plain, run, git, w, start, commit, server, runs: () => readFileSync(log, "utf8"), lane: (n) => join(root, ".worktrees", n) };
}
/** A repository with these files, committed. */
export function repo(t, files) {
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
export const ok = (r) => {
  assert.equal(r.status, 0, r.stderr + r.stdout);
  return r.stdout.trim();
};
export const refused = (r, about) => {
  assert.equal(r.status, 1, r.stdout);
  assert.match(r.stderr ?? r.out, about);
};
/** Waits for `what`. With `running`, a command from `start`, for as long as that lives: a busy computer is no failure, its end is. */
export const until = async (what, running) => {
  let ended;
  running?.then((r) => { ended = r; });
  for (let i = 0; running || i < 200; i++) {
    const r = what();
    if (r) return r;
    if (ended) assert.fail(`ended before what was waited for: ${ended.out}`);
    await new Promise((r) => setTimeout(r, 50));
  }
  assert.fail("waited for nothing");
};
