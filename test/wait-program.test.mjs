import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { appendFileSync, closeSync, openSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { hook } from "../src/hook.mjs";
import { findsItself } from "../src/wait.mjs";
import { ok, refused, setup, until } from "./helpers.mjs";

let tasks = 0;
/** A command that runs in the background with its output in a file, as an agent's tool does it. With `mark`, that adds how it ended. */
function background(t, p, command, mark) {
  const log = join(p.base, `${++tasks}-task.output`);
  const out = openSync(log, "w");
  const c = spawn("sh", ["-c", command], { cwd: p.root, stdio: ["ignore", out, out] });
  closeSync(out);
  c.on("exit", (code) => mark && appendFileSync(log, `\n[${code === null ? "killed" : `exited with code ${code}`}]\n`));
  t.after(() => c.kill("SIGKILL"));
  return { log, pid: c.pid, stop: () => c.kill("SIGKILL") };
}

test("a command that fails after a second is reported as failed within seconds, with its last lines", async (t) => {
  const p = setup(t);
  const { log } = background(t, p, "echo compiling; sleep 1; echo 'no rustc here' >&2; exit 3", true);
  const began = Date.now();
  const { status, out } = await p.start(p.root, "wait", "the build", `--log=${log}`);
  assert.equal(status, 1);
  assert.match(out, /the build: FAILED with code 3, ended after \d+ s\. The end of .*task\.output:\ncompiling\nno rustc here\n$/);
  assert.ok(Date.now() - began < 6000, `${Date.now() - began} ms`);
  assert.match(p.w(p.root, "wait", "the build", `--log=${log}`).stdout, /FAILED with code 3, had ended already/, "also when it ended before");
});

test("one that passes is said so, and one that was stopped neither", async (t) => {
  const p = setup(t);
  const good = background(t, p, "sleep 1; echo '[exited with code 9] is only text'", true);
  assert.match(ok(await p.start(p.root, "wait", "it", `--log=${good.log}`).then((r) => ({ ...r, stdout: r.out }))), /it: passed, ended after/);
  const long = background(t, p, "echo going; exec sleep 60", true);
  const going = p.start(p.root, "wait", "it", `--log=${long.log}`);
  setTimeout(long.stop, 500);
  const { status, out } = await going;
  assert.equal(status, 2);
  assert.match(out, /was stopped, .* neither passed nor failed\.[\s\S]*going/);
});

test("without word of how it ended, the end is seen from its number or from who writes to the file, and nothing is claimed", async (t) => {
  const p = setup(t);
  const ways = [({ log }) => [`--log=${log}`], ({ pid }) => [`--pid=${pid}`], ({ log, pid }) => [`--log=${log}`, `--pid=${pid}`]];
  for (const { status, out } of await Promise.all(ways.map((by) => p.start(p.root, "wait", "it", ...by(background(t, p, "echo hello; sleep 4; echo bye", false)))))) {
    assert.equal(status, 2, out);
    assert.match(out, /it: ended after \d+ s\. Whether it passed isn't known here/);
  }
  const gone = background(t, p, "true", false);
  await until(() => p.run(p.root, "ps", "-p", String(gone.pid)).status !== 0);
  assert.match(p.w(p.root, "wait", "it", `--pid=${gone.pid}`).stdout, /it: had ended already\. Whether it passed isn't known/);
});

test("a wait never matches itself: not its own number, nor its own output or a reader of the file", async (t) => {
  const p = setup(t);
  const self = p.run(p.root, "sh", "-c", `"${process.execPath}" "${join(import.meta.dirname, "../bin/forklift.mjs")}" wait it --pid=$$; exit $?`);
  refused(self, /is this wait itself, or what started it/);
  const log = join(p.base, "log");
  writeFileSync(log, "text\n");
  const reader = spawn("tail", ["-f", log], { stdio: "ignore" });
  t.after(() => reader.kill());
  const own = p.run(p.root, "sh", "-c", `"${process.execPath}" "${join(import.meta.dirname, "../bin/forklift.mjs")}" wait it --log="${log}" >> "${log}" 2>&1; echo "code $?"`);
  assert.equal(own.stdout, "code 2\n");
});

test("a command that can find itself is warned about, one that can't isn't", (t) => {
  for (const c of ["! pgrep -f 'vite build'", "! pgrep -lf vite", "test -z \"$(pgrep node)\"", "! ps aux | grep build", "! ps -ef | grep build | grep -v grep"]) assert.match(findsItself(c), /may find itself/, c);
  for (const c of ["! pgrep -f '[v]ite build'", "! pgrep postgres", "! ps aux | grep '[b]uild'", "ps -p 12 | grep x", "adb get-state", "ls apps | grep x", "test -e steps"]) assert.equal(findsItself(c), "", c);
  const p = setup(t);
  assert.match(ok(p.w(p.root, "wait", "x", "--", "pgrep -f forklift")), /^⚠️ .*--pid=<pid>[\s\S]*x: there, after/);
});

test("what is missing or doesn't go together is refused, and the hook leads to the new form", (t) => {
  const p = setup(t);
  refused(p.w(p.root, "wait", "it", "--log=nowhere"), /There is no file .*nowhere/);
  for (const args of [["it", "--pid=x"], ["it", "--pid=0"], ["--pid=12"], ["it", "--log="], ["it", "--pid=12", "--", "true"]]) refused(p.w(p.root, "wait", ...args), /^forklift wait \[--limit/);
  const stop = hook({ hook_event_name: "Stop", session_id: "s", last_assistant_message: "x", cwd: p.root, background_tasks: [{ id: "b", type: "shell", status: "running", command: "make" }] });
  assert.match(stop.reason, /--log=<its output file>[\s\S]*Never look for it with pgrep/);
});
