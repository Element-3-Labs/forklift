import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { readParcel, writeParcel } from "../src/parcel.mjs";
import { BIN, ok, refused, setup, until } from "./helpers.mjs";

/** An export of a project with an ignored file, and a clone to import it in. */
function start(t) {
  const p = setup(t, {});
  writeFileSync(join(p.root, ".gitignore"), ".worktrees\n.env\nlocal\n");
  p.commit(p.root, "a", "a");
  writeFileSync(join(p.root, ".env"), "KEY=theirs");
  mkdirSync(join(p.root, "local"));
  writeFileSync(join(p.root, "local/x"), "x");
  const file = join(p.base, "x.forklift");
  const clone = join(p.base, "clone");
  p.git(p.base, "clone", "-q", p.root, clone);
  return { ...p, file, clone, bring: (from = file, ...more) => p.w(clone, "import", from, `--password-file=${file}.password`, ...more) };
}

test("a wrong password or a damaged file brings nothing", (t) => {
  const p = start(t);
  ok(p.w(p.root, "export", p.file));
  const wrong = join(p.base, "wrong");
  writeFileSync(wrong, "not-the-password\n");
  refused(p.w(p.clone, "import", p.file, `--password-file=${wrong}`), /password is wrong, or the file is damaged/);
  const whole = readFileSync(p.file);
  const bad = join(p.base, "bad.forklift");
  for (const at of [100, Math.floor(whole.length / 2), whole.length - 1]) {
    const other = Buffer.from(whole);
    other[at] ^= 1;
    writeFileSync(bad, other);
    refused(p.bring(bad), /damaged|another version/);
  }
  writeFileSync(bad, whole.subarray(0, whole.length - 40));
  refused(p.bring(bad), /damaged/);
  writeFileSync(bad, "something else");
  refused(p.bring(bad), /was not written by forklift export/);
  assert.ok(!existsSync(join(p.clone, ".env")) && !existsSync(join(p.clone, "local")));
  assert.deepEqual(readdirSync(join(p.clone, ".git/forklift")).filter((f) => f.startsWith("import")), [], "what was read is gone");
  refused(p.w(p.clone, "import", p.file), /--password-file/);
});

test("a file that is here and differs stays, unless it is replaced, which saves it", (t) => {
  const p = start(t);
  ok(p.w(p.root, "export", p.file));
  writeFileSync(join(p.clone, ".env"), "KEY=mine");
  refused(p.bring(), /are here already, and differ[\s\S]*\.env/);
  assert.ok(!existsSync(join(p.clone, "local")), "all or nothing");
  const said = ok(p.bring(p.file, "--replace"));
  assert.equal(readFileSync(join(p.clone, ".env"), "utf8"), "KEY=theirs");
  assert.equal(readFileSync(join(said.match(/replaced is in (.*)/)[1], "project/.env"), "utf8"), "KEY=mine");
});

test("an export never overwrites, nor goes into the project", (t) => {
  const p = start(t);
  refused(p.w(p.root, "export", join(p.root, "x.forklift")), /Not in the project/);
  ok(p.w(p.root, "export", p.file));
  refused(p.w(p.root, "export", p.file), /exists already/);
});

test("a file made to write elsewhere is refused", async (t) => {
  const p = start(t);
  ok(p.w(p.root, "export", p.file));
  const password = readFileSync(`${p.file}.password`, "utf8").trim();
  const about = { kind: "about", project: "x", root: "/x", home: "/h", at: "2026-01-01", branches: {}, work: [] };
  const outside = join(p.base, "outside");
  mkdirSync(outside);
  symlinkSync(outside, join(p.clone, "link"));
  let n = 0;
  for (const [kind, path] of [["project", "../x"], ["project", "/tmp/x"], ["project", ".git/hooks/post-checkout"], ["project", "sub/.GIT/config"], ["project", "link/x"], ["home", "~/../x"], ["home", "x"], ["memory", "../../x"], ["else", "x"]]) {
    const bad = join(p.base, `bad-${n++}`);
    await writeParcel(bad, password, [{ about }, { about: { kind: "project", path: "fine", mode: 0o644, time: 0 }, content: [Buffer.from("x")] }, { about: { kind, path, mode: 0o644, time: 0 }, content: [Buffer.from("x")] }]);
    refused(p.bring(bad), /Nothing was imported/);
    assert.ok(!existsSync(join(p.clone, "fine")), `${kind} ${path}`);
  }
  assert.deepEqual(readdirSync(outside), []);
});

test("content of any size comes back the same", async (t) => {
  const p = start(t);
  const file = join(p.base, "sizes");
  const parts = [0, 1, 65_536, 3_000_000].map((n) => Buffer.alloc(n, "ab1"));
  await writeParcel(file, "pässword", parts.map((b, i) => ({ about: { i }, content: [b] })));
  const back = [];
  // The same letter, written in two ways.
  await readParcel(file, "pa\u0308ssword", ({ i }) => ({ write: (b) => { back[i] = Buffer.concat([back[i] ?? Buffer.alloc(0), b]); } }));
  parts.forEach((b, i) => assert.ok(b.equals(back[i] ?? Buffer.alloc(0)), String(b.length)));
  rmSync(file);
});

/**
 * Exports, and runs `change` (code) in that process at a moment that is always the same: `written`, when the finished file is opened to be
 * compared with the disk, or `begun`, once it is known what goes in and before any of it is read.
 */
function exportWhile(p, moment, change) {
  const hook = join(p.base, "hook.mjs");
  writeFileSync(hook, `
    import fs from "node:fs";
    import { syncBuiltinESMExports } from "node:module";
    const name = ${JSON.stringify({ written: "openSync", begun: "createWriteStream" }[moment])};
    const real = fs[name];
    fs[name] = (path, ...rest) => {
      if (path === ${JSON.stringify(p.file)}) {
        fs[name] = real;
        syncBuiltinESMExports();
        process.chdir(${JSON.stringify(p.root)});
        ${change};
        fs.writeFileSync(${JSON.stringify(join(p.base, "changed"))}, "");
      }
      return real(path, ...rest);
    };
    syncBuiltinESMExports();`);
  const r = p.plain(p.root, "env", `NODE_OPTIONS=--import=${hook}`, process.execPath, BIN, "export", p.file);
  assert.ok(existsSync(join(p.base, "changed")), `the change was made: ${r.stderr}`);
  return r;
}

for (const [what, moment, change, named] of [
  ["a file that changes", "written", 'fs.writeFileSync(".env", "KEY=other!")', ".env"],
  ["a new ignored file", "written", 'fs.writeFileSync("local/new", "x")', "local/new"],
  ["a file that goes", "written", 'fs.rmSync("local/x")', "local/x"],
  ["a file that goes before it is read", "begun", 'fs.rmSync("local/x")', "local/x"],
  ["a link that leads elsewhere", "written", 'fs.rmSync("local/link"); fs.symlinkSync("other", "local/link")', "local/link"],
]) test(`${what} during the export: it fails, names it, and leaves nothing`, (t) => {
  const p = start(t);
  symlinkSync("x", join(p.root, "local/link"));
  const r = exportWhile(p, moment, change);
  refused(r, /Files changed while they were exported/);
  assert.ok(r.stderr.includes(`exported: ${named}.`), r.stderr);
  assert.deepEqual(readdirSync(p.base).filter((f) => f.startsWith("x.forklift")), []);
});

const FIRST = "A password for the file (it can't be opened without): ";
const AGAIN = "Again: ";

/**
 * `forklift export` in a terminal of its own, made by `script`, which macOS and Linux both have. `types(text)` types, `shows(text)` waits for it
 * on the screen, `ends()` gives the exit code and all that was shown. Nothing outlives the test, nor 60 seconds.
 */
function inTerminal(t, p) {
  const pidFile = join(p.base, "pid");
  const inner = 'echo $$ > "$PID_FILE"; exec "$NODE" "$BIN" export "$FILE"';
  const script = process.platform === "linux" ? 'script -qec "$INNER" /dev/null' : 'script -q /dev/null sh -c "$INNER"';
  // `script` of macOS refuses a socket, which is what node gives as a pipe: hence `cat`. It ends when its input does.
  const c = spawn("sh", ["-c", `cat 2>/dev/null | { ${script}; echo "[exit $?]"; }`], {
    cwd: p.root, detached: true, env: { ...p.env, SHELL: "/bin/sh", INNER: inner, PID_FILE: pidFile, NODE: process.execPath, BIN, FILE: p.file },
  });
  let shown = "";
  let over = false;
  const closed = new Promise((resolve) => c.on("close", () => resolve({ out: shown })));
  for (const s of [c.stdout, c.stderr]) s.setEncoding("utf8").on("data", (d) => {
    shown += d;
    if (/\[exit \d+\]/.test(shown)) c.stdin.end();
  });
  c.stdin.on("error", () => {}); // it ended before all was typed
  const pid = () => Number(existsSync(pidFile) && readFileSync(pidFile, "utf8"));
  const kill = (id) => {
    try {
      if (id) process.kill(id, "SIGKILL");
    } catch {} // it is gone
  };
  const stop = () => {
    if (over) return;
    kill(pid()); // in a session of its own
    kill(-c.pid);
  };
  const limit = setTimeout(stop, 60_000);
  t.after(() => {
    clearTimeout(limit);
    stop();
  });
  return {
    types: (text) => c.stdin.write(text),
    shows: (text) => until(() => shown.includes(text), closed),
    ends: async () => {
      await closed;
      over = true;
      assert.throws(() => process.kill(pid(), 0), { code: "ESRCH" }, "forklift has ended");
      assert.throws(() => process.kill(-c.pid, 0), { code: "ESRCH" }, "and what ran it");
      return { status: Number(shown.match(/\[exit (\d+)\]/)?.[1] ?? -1), shown };
    },
  };
}
/** What follows the first question on the screen, to the end: whatever is echoed would be there. */
const after = (shown) => shown.slice(shown.indexOf(FIRST) + FIRST.length).replaceAll("\r", "");
const none = (p) => assert.deepEqual(readdirSync(p.base).filter((f) => f.startsWith("x.forklift")), []);

test("in a terminal, the password is asked for twice and never shown, also when both answers come at once", async (t) => {
  for (const atOnce of [true, false]) {
    const p = start(t);
    const s = inTerminal(t, p);
    await s.shows(FIRST);
    // A letter too many, taken back.
    if (atOnce) s.types("Zebra-4711\rZebra-4711\r");
    else {
      s.types("Zebra-4711Q\x7f\r");
      await s.shows(AGAIN);
      s.types("Zebra-4711\r");
    }
    const { status, shown } = await s.ends();
    assert.equal(status, 0, shown);
    assert.ok(after(shown).startsWith(`\n${AGAIN}\n`), `nothing between the questions: ${JSON.stringify(shown)}`);
    assert.doesNotMatch(shown, /Zeb|4711/);
    assert.ok(!existsSync(`${p.file}.password`), "the person knows it");
    writeFileSync(join(p.base, "typed"), "Zebra-4711\n");
    ok(p.w(p.clone, "import", p.file, `--password-file=${join(p.base, "typed")}`));
  }
});

test("in a terminal, two different passwords and a short one are refused", async (t) => {
  for (const [typed, why] of [["Zebra-4711\rZebra-4712\r", /were not the same/], ["Zebra-4\rZebra-4\r", /At least 8 characters/]]) {
    const p = start(t);
    const s = inTerminal(t, p);
    await s.shows(FIRST);
    s.types(typed);
    const { status, shown } = await s.ends();
    assert.equal(status, 1, shown);
    assert.match(shown, why);
    assert.doesNotMatch(shown, /Zeb|471/);
    none(p);
  }
});

test("in a terminal, Ctrl-C at either question stops, and leaves no file", async (t) => {
  for (const [typed, question] of [["Zeb\x03", FIRST], ["Zebra-4711\rZeb\x03", AGAIN]]) {
    const p = start(t);
    const s = inTerminal(t, p);
    await s.shows(FIRST);
    s.types(typed);
    const { status, shown } = await s.ends();
    assert.equal(status, 1, shown);
    assert.match(shown, /Stopped\./);
    assert.ok(shown.includes(question));
    assert.doesNotMatch(shown, /Zeb|471/);
    none(p);
  }
});
