import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { chrome, tidy } from "../site/look.mjs";
import { problems, sizesOf } from "../src/look.mjs";
import { answers, ports, SERVER } from "./demos.mjs";
import { ok, refused, setup } from "./helpers.mjs";

/** A project whose demo runs, and whose script for the pictures is `look`. */
async function shown(t, look, { server = SERVER, ...demo } = {}) {
  const p = setup(t, { ports: await ports(), demo: { run: "exec node server.cjs", url: "http://127.0.0.1:$FORKLIFT_PORT", look, ...demo } });
  p.commit(p.root, "server.cjs", server);
  t.after(() => p.w(p.root, "demo", "--stop"));
  ok(p.w(p.root, "demo"));
  return p;
}

// As a project's own script, without a browser: it has all it needs in its variables.
const SCRIPT = `
const { writeFileSync, readFileSync } = require("node:fs");
const e = process.env;
if (!readFileSync(e.FORKLIFT_LOOK_PROBE, "utf8").includes("controls")) process.exit(9);
for (const s of e.FORKLIFT_LOOK_SIZES.split(" ")) {
  const [name, size] = s.split("=");
  writeFileSync(e.FORKLIFT_LOOK_OUT + "/" + name + ".png", e.FORKLIFT_LOOK_URL);
  const c = (name, left, right) => ({ name, left, right, top: 0, bottom: 40, with: [] });
  if (name !== "desktop") writeFileSync(e.FORKLIFT_LOOK_OUT + "/" + name + ".json", JSON.stringify({ width: Number(size.split("x")[0]), height: 600, controls: [c('button "Play"', 0, 100), c('button "Queue"', 60, 160)] }));
}`;

test("one command gives a picture for each size, and what overlaps", async (t) => {
  const p = await shown(t, "node look.cjs");
  p.commit(p.root, "look.cjs", SCRIPT);
  const out = ok(p.w(p.root, "look", "--sizes=desktop,phone,500x300", "--path=/songs?x=1"));
  const [, desktop] = /^desktop 1440x900: (.+)$/m.exec(out);
  assert.match(readFileSync(desktop, "utf8"), /^http:\/\/127\.0\.0\.1:\d+\/songs\?x=1$/);
  assert.match(out, /desktop\.png\n {2}overlaps NOT CHECKED/, "never taken for a good result");
  assert.match(out, /^phone 390x844: .*phone\.png\n {2}! button "Play" and button "Queue" overlap by 40x40 px$/m);
  assert.match(out, /^500x300: /m);
  ok(p.w(p.root, "look", "--sizes=phone"));
  assert.ok(!existsSync(desktop), "no picture of an earlier look is left");
  assert.deepEqual(readdirSync(join(p.root, ".git", "forklift", "look", "main")).sort(), ["look.log", "phone.json", "phone.png"]);
  assert.equal(p.git(p.root, "status", "--porcelain"), "");
  ok(p.w(p.root, "demo", "--stop"));
  assert.ok(!existsSync(join(p.root, ".git", "forklift", "look", "main")), "they go with the demo");
});

test("it says clearly why there are no pictures", async (t) => {
  const p = await shown(t, "echo signing in; sleep 60", { wait: 2 });
  refused(p.w(p.root, "look"), /never became ready: .* stopped after 2 seconds[\s\S]*signing in/);
  const set = (look) => writeFileSync(join(p.root, "forklift.json"), JSON.stringify({ ...JSON.parse(readFileSync(join(p.root, "forklift.json"), "utf8")), demo: { run: "x", look } }));
  set("echo wrong password; exit 4");
  refused(p.w(p.root, "look"), /failed with code 4\. It said:\nwrong password/);
  set("true");
  refused(p.w(p.root, "look", "--sizes=phone"), /saved no picture for phone/);
  refused(p.w(p.root, "look", "--sizes=watch"), /"watch" is not a size: there are desktop, phone/);
  refused(p.w(p.root, "look", "--path=x"), /--path is a path of the demo/);
  set(undefined);
  refused(p.w(p.root, "look"), /No "look" in "demo"/);
  set("true");
  ok(p.w(p.root, "demo", "--stop"));
  refused(p.w(p.root, "look"), /The demo doesn't run here\. Start it with forklift demo/);
});

test("what counts as overlapping or leaving the screen", () => {
  const c = (name, left, top, right, bottom, more = {}) => ({ name, left, top, right, bottom, with: [], pins: 0, ...more });
  const said = (...controls) => problems({ width: 375, height: 667, controls });
  assert.deepEqual(said(c("a", 0, 0, 100, 40), c("b", 99, 0, 200, 40)), [], "they only touch");
  assert.deepEqual(said(c("card", 0, 0, 100, 100, { with: [1] }), c("star", 80, 0, 100, 20, { with: [0] })), [], "one belongs to the other");
  assert.deepEqual(said(c("a", 300, 0, 400, 40)), ["a leaves the screen: 25 px at the right"]);
  assert.deepEqual(said(c("a", 300, 0, 400, 40, { scrollX: true }), c("b", 0, 600, 90, 700, { scrollY: true })), [], "scrolling brings them in");
  assert.deepEqual(said(c("menu", -300, 0, -20, 40)), ["menu is wholly outside the screen (left): on purpose?"]);
  assert.match(said(c("bar", 0, 600, 375, 667, { pins: 1 }), c("row", 0, 580, 375, 620, { scrollY: true }))[0], /overlap by 375x20 px \(one stays in place/);
  assert.match(said(c("search", 0, 0, 99, 40, { pins: 2, scrollY: true }), c("link", 0, 20, 99, 60, { pins: 1, scrollY: true }))[0], /\(one stays in place/);
  assert.deepEqual(sizesOf().map((s) => s.name), ["desktop", "phone", "small-phone", "phone-landscape"]);
});

const PAGE = `<!doctype html><meta name="viewport" content="width=device-width"><style>body{margin:0;overflow:hidden;height:100vh}button{position:absolute;height:40px;width:120px}</style>
<button style="left:10px;top:10px">Play</button><button style="right:10px;bottom:20px">New</button><button style="left:200px;top:620px">Queue</button>
<button style="right:-30px;top:200px">Half</button><button style="left:10px;top:10px;opacity:0">Unseen</button><label style="position:absolute;top:300px"><input type="checkbox">Loop</label>
<div style="position:absolute;top:400px;width:300px;height:60px;overflow-x:auto"><button style="left:280px">Carousel</button><button style="left:900px">Later</button></div>`;

test("in a real browser, a button over another on a small phone is found, and nothing that is only hidden or scrolled", { skip: !chrome() && "no Chrome on this computer: name one in CHROME" }, async (t) => {
  const server = `require("node:http").createServer((q, r) => r.setHeader("Content-Type", "text/html").end(${JSON.stringify(PAGE)})).listen(process.env.FORKLIFT_PORT, "127.0.0.1"); setTimeout(() => process.exit(), 60_000)`;
  const p = await shown(t, `node "${join(import.meta.dirname, "../site/look.mjs")}"`, { server });
  assert.match(await answers(ok(p.w(p.root, "demo")).split(" ").at(-1)), /Queue/);
  const said = ok(p.w(p.root, "look", "--sizes=small-phone,desktop")).split("\n").map((l) => l.trim().replace(/: \/.*/, ""));
  const half = '! button "Half" leaves the screen: 30 px at the right';
  assert.deepEqual(said, ["small-phone 375x667", "! the page is 406 px wide, on a screen of 375: something sticks out of it, or it has no viewport", half, '! button "New" and button "Queue" overlap by 75x27 px', "desktop 1440x900", half]);
});

/** The site's script with a program in the place of Chrome. */
function instead(p, program) {
  const file = join(p.base, "chrome");
  writeFileSync(file, `#!/bin/sh\n${program}\n`, { mode: 0o755 });
  return p.run(p.root, "env", `CHROME=${file}`, "LOOK_LIMIT=2", `TMPDIR=${p.base}`, "FORKLIFT_LOOK_SIZES=phone=390x844", process.execPath, join(import.meta.dirname, "../site/look.mjs"));
}
const left = (p) => readdirSync(p.base).filter((f) => f.startsWith("look-"));

test("a browser that ends too early is named with what it said, at once", (t) => {
  const p = setup(t);
  refused(instead(p, "echo no display here >&2; exit 7"), /Chrome ended with code 7, while starting\. It said:\nno display here/);
  assert.deepEqual(left(p), []);
});

test("a browser that never answers, nor ends when it is asked to, doesn't keep the script", (t) => {
  const p = setup(t);
  refused(instead(p, "trap '' TERM; while :; do sleep 0.1; done"), /not done after 2 seconds, while starting/);
  assert.deepEqual(left(p), []);
});

test("the browser's folder is removed also while something still writes there", async (t) => {
  const p = setup(t);
  const dir = join(p.base, "profile");
  mkdirSync(dir);
  const writer = spawn("sh", ["-c", `i=0; while [ $i -lt 300 ]; do i=$((i+1)); mkdir -p "${dir}/d"; echo x > "${dir}/d/$i"; done`], { stdio: "ignore" });
  const ended = new Promise((r) => writer.once("exit", r));
  await tidy(dir);
  await ended;
  await tidy(dir);
  assert.ok(!existsSync(dir));
});
