import assert from "node:assert/strict";
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { readParcel, writeParcel } from "../src/parcel.mjs";
import { ok, refused, setup } from "./helpers.mjs";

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
