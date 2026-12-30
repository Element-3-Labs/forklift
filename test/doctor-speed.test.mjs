import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { fails } from "../src/doctor.mjs";
import { checksIncrementally, compilesSqlite, optimizes, speedAdvice } from "../src/speed.mjs";
import { ok, repo } from "./helpers.mjs";

const lock = (...deps) => `version = 4\n\n[[package]]\nname = "cc"\nversion = "1.0.0"\n\n[[package]]\nname = "libsqlite3-sys"\nversion = "0.30.1"\ndependencies = [\n${deps.map((d) => ` "${d}",\n`).join("")}]\n`;
const SQLITE = lock("cc", "pkg-config");
const TSC = "tsc --noEmit";

/** A folder with these files; an object is written as JSON. */
function folder(t, files) {
  const root = mkdtempSync(join(tmpdir(), "forklift-speed-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  for (const [f, content] of Object.entries(files)) {
    mkdirSync(dirname(join(root, f)), { recursive: true });
    writeFileSync(join(root, f), typeof content === "string" ? content : JSON.stringify(content));
  }
  return root;
}
const advice = (t, files) => speedAdvice(folder(t, files), Object.keys(files)).map((a) => [a.what, a.ok]);

test("a setting for SQLite, for all packages or for the whole dev profile counts", () => {
  for (const toml of [
    "[profile.dev.package.libsqlite3-sys]\nopt-level = 3",
    '[profile.dev.package."libsqlite3-sys"] # why\ndebug = false\nopt-level = "s"',
    '[profile.dev.package."libsqlite3-sys@0.30.1"]\nopt-level = 3',
    '[profile.dev.package."*"]\nopt-level = 1',
    "[profile.dev]\ndebug = false\nopt-level = 1 # quick",
    "[profile.dev.package]\nlibsqlite3-sys = { opt-level = 3 }",
    '[profile.dev]\npackage."*".opt-level = 2',
    "[profile.dev]\npackage = { libsqlite3-sys = { opt-level = 3 } }",
    "[profile]\ndev = { opt-level = 1 }",
  ]) assert.equal(optimizes(toml, "libsqlite3-sys"), true, toml);
});

test("a setting for something else doesn't count", () => {
  for (const toml of [
    "", "[profile.dev]\ndebug = false", "[profile.dev]\n# opt-level = 1", "[profile.release]\nopt-level = 3",
    "[profile.dev.package.image]\nopt-level = 3", "[profile.dev.package]\nimage = { opt-level = 3 }", "[profile.dev.build-override]\nopt-level = 3",
    "[profile.dev]\ndebug = false\n[[bin]]\nopt-level = 3",
  ]) assert.equal(optimizes(toml, "libsqlite3-sys"), false, toml);
});

test("SQLite of the system isn't compiled", () => {
  assert.equal(compilesSqlite(SQLITE), true);
  assert.equal(compilesSqlite(lock("pkg-config", "vcpkg")), false);
  assert.equal(compilesSqlite('[[package]]\nname = "cc"\n'), false);
});

test("Rust: it warns, is content once the setting is there, and says nothing without SQLite", (t) => {
  const RUST = "Rust debug builds optimize SQLite";
  const bare = "[workspace]\n";
  const set = "[profile.dev.package.libsqlite3-sys]\nopt-level = 3\n";
  assert.deepEqual(advice(t, { "server/Cargo.lock": SQLITE, "server/Cargo.toml": bare }), [[RUST, false]]);
  assert.deepEqual(advice(t, { "server/Cargo.lock": SQLITE, "server/Cargo.toml": bare + set }), [[RUST, true]]);
  assert.deepEqual(advice(t, { "server/Cargo.lock": SQLITE, "server/Cargo.toml": bare, ".cargo/config.toml": set }), [[RUST, true]], "Cargo reads it too");
  assert.deepEqual(advice(t, { "Cargo.lock": SQLITE, "Cargo.toml": bare, "crates/db/Cargo.toml": set }), [[RUST, false]], "only the root of the workspace counts");
  assert.deepEqual(advice(t, { "Cargo.lock": '[[package]]\nname = "serde"\n', "Cargo.toml": bare }), []);
});

test("tsc: incremental may be in the script, in the tsconfig or in what it extends", (t) => {
  const says = (script, files, dir = "") => {
    const root = folder(t, files);
    return checksIncrementally(script, root, join(root, dir));
  };
  const plain = { "tsconfig.json": '{\n  // strict, "always"\n  "compilerOptions": { "strict": true, "paths": { "@/*": ["./src/*"] }, },\n}' };
  const on = { compilerOptions: { incremental: true } };
  assert.equal(says(TSC, plain), false);
  assert.equal(says("npx tsc --noEmit --pretty && eslint .", plain), false);
  assert.equal(says(`${TSC} --incremental --tsBuildInfoFile node_modules/.cache/tsc.tsbuildinfo`, plain), true);
  assert.equal(says(`${TSC} --incremental && ${TSC}`, plain), false, "one of the two");
  assert.equal(says(TSC, { "tsconfig.json": on }), true);
  assert.equal(says(TSC, { "tsconfig.json": { compilerOptions: { composite: true } } }), true, "composite turns it on");
  assert.equal(says(TSC, { "tsconfig.json": { compilerOptions: { incremental: false } } }), true, "a decision");
  assert.equal(says(`${TSC} -p tsconfig.app.json`, { "tsconfig.json": on, "tsconfig.app.json": {} }), false, "the other isn't read");
  assert.equal(says(`${TSC} --project app`, { "app/tsconfig.json": on }), true);
  assert.equal(says(TSC, { "tsconfig.json": on, "app/package.json": {} }, "app"), true, "the closest one above");
  const chain = (base) => ({ "app/tsconfig.json": { extends: "../base" }, "base.json": { extends: ["./a.json", "./b.json"] }, "a.json": on, "b.json": base });
  assert.equal(says(TSC, chain({}), "app"), true);
  assert.equal(says(TSC, { ...chain({}), "a.json": {} }, "app"), false);
  const shared = { "tsconfig.json": { extends: "@acme/ts/base.json" }, "node_modules/@acme/ts/package.json": { name: "@acme/ts" } };
  assert.equal(says(TSC, { ...shared, "node_modules/@acme/ts/base.json": on }), true);
  assert.equal(says(TSC, { ...shared, "node_modules/@acme/ts/base.json": {} }), false);
});

test("tsc: nothing is said of what isn't certain, or of another command", (t) => {
  const root = folder(t, { "tsconfig.json": {}, "bad.json": "{", "missing.json": { extends: "@acme/none" }, "gone.json": { extends: "./.nuxt/tsconfig.json" }, "list.json": { files: [], references: [{ path: "./app" }] } });
  for (const script of [
    "tsc -b", "tsc -b --noEmit", "tsc --build --noEmit", "tsc --noEmit --watch", "tsc", "vue-tsc --noEmit", "pnpm -r typecheck", "nuxt typecheck", "cd app && tsc --noEmit",
    "tsc --noEmit -p $CONFIG", "tsc --noEmit src/a.ts", "tsc --noEmit -p nowhere.json", ...["bad", "missing", "gone", "list"].map((f) => `${TSC} -p ${f}.json`),
  ]) assert.equal(checksIncrementally(script, root, root), null, script);
  assert.equal(checksIncrementally(TSC, folder(t, {}), root), null, "no tsconfig");
});

test("TypeScript: it warns, is content once the setting is there, and says nothing without such a script", (t) => {
  const TS = "Type checks are incremental";
  const project = (scripts) => ({ "app/package.json": { scripts }, "app/tsconfig.json": {} });
  assert.deepEqual(advice(t, project({ typecheck: TSC })), [[TS, false]]);
  assert.deepEqual(advice(t, project({ typecheck: `${TSC} --incremental` })), [[TS, true]]);
  assert.deepEqual(advice(t, project({ typecheck: "tsc -b" })), []);
  assert.deepEqual(advice(t, project({ build: TSC })), []);
});

test("doctor shows it as advice, which doesn't make it fail", (t) => {
  const p = repo(t, { "Cargo.lock": SQLITE, "Cargo.toml": "[profile.dev]\ndebug = false\n", "package.json": { scripts: { typecheck: TSC } }, "tsconfig.json": {} });
  ok(p.w(p.root, "init"));
  const { stdout } = p.w(p.root, "doctor");
  assert.match(stdout, /^! Rust debug builds optimize SQLite\n {4}Advice.* Cargo\.toml: .*opt-level = 3.*\n {4}forklift guide technologies$/m);
  assert.match(stdout, /^! Type checks are incremental\n {4}Advice.* package\.json: --incremental .*\n {4}forklift guide technologies$/m);
  assert.equal(fails([{ ok: true }, { ok: false, advice: true }]), false);
  assert.equal(fails([{ ok: false }, { ok: false, advice: true }]), true);
});
