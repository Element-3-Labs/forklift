import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, realpathSync, rmSync, utimesSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { reuse } from "../src/reuse.mjs";

const skip = spawnSync("cargo", ["--version"]).status !== 0 || !!process.env.CARGO_TARGET_DIR || process.platform === "win32";
const CARGO = { kind: "cargo", at: "server" };

const write = (root, path, text) => {
  mkdirSync(join(root, path, ".."), { recursive: true });
  writeFileSync(join(root, path), text);
};
const lib = (n) => `pub fn n() -> u32 { ${n} }\n`;
const folders = (t, ...names) => {
  const dir = realpathSync(mkdtempSync(join(tmpdir(), "forklift-reuse-")));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  return names.map((n) => join(dir, n));
};

/** Three crates: the program prints what the two libraries return, and the path it was compiled in. */
function checkout(root) {
  write(root, "server/Cargo.toml", '[workspace]\nresolver = "3"\nmembers = ["crates/*"]\n');
  const crate = (name, deps = "") => write(root, `server/crates/${name}/Cargo.toml`, `[package]\nname = "${name}"\nversion = "0.1.0"\nedition = "2024"\n[dependencies]\n${deps}`);
  crate("one");
  crate("two");
  crate("app", 'one = { path = "../one" }\ntwo = { path = "../two" }\n');
  write(root, "server/crates/one/src/lib.rs", lib(1));
  write(root, "server/crates/two/src/lib.rs", lib(1));
  write(root, "server/crates/app/src/main.rs", 'fn main() { println!("{} {} {}", one::n(), two::n(), env!("CARGO_MANIFEST_DIR")); }\n');
}

function build(root) {
  const r = spawnSync("cargo", ["build", "-v", "--offline", "--manifest-path", join(root, "server/Cargo.toml")], { encoding: "utf8" });
  assert.equal(r.status, 0, r.stderr);
  const [one, two, dir] = execFileSync(join(root, "server/target/debug/app"), { encoding: "utf8" }).trim().split(" ");
  return { one, two, dir, fresh: [...r.stderr.matchAll(/Fresh (\S+)/g)].map((m) => m[1]).sort() };
}

test("a new worktree builds only what differs, whatever the dates say", { skip }, async (t) => {
  const [donor, fresh] = folders(t, "donor", "fresh");
  checkout(donor);
  build(donor);
  if (existsSync(join(donor, "server/target/debug/.fingerprint"))) return t.skip("an older cargo");
  checkout(fresh);
  // Another version of a crate, older than the donor's build: cargo alone would take it for built.
  const other = "server/crates/two/src/lib.rs";
  write(fresh, other, lib(2));
  utimesSync(join(fresh, other), new Date(0), new Date(0));

  assert.equal(await reuse(fresh, CARGO, [join(donor, "none")]), null);
  assert.equal((await reuse(fresh, CARGO, [donor])).different, 1);
  const r = build(fresh);
  assert.deepEqual([r.one, r.two], ["1", "2"], "a file that differs is always built again");
  assert.deepEqual(r.fresh, ["one"]);
  assert.ok(r.dir.startsWith(fresh), "the path of its own worktree");
  assert.equal(await reuse(fresh, CARGO, [donor]), null, "never over a build of its own");
  assert.equal(build(donor).two, "1", "the donor is untouched");
  write(fresh, "server/crates/one/src/lib.rs", lib(3));
  assert.equal(build(fresh).one, "3", "an edit after that is seen as usual");
});

test("everything comes from one worktree, the closest", { skip: process.platform === "win32" }, async (t) => {
  const [far, near, fresh] = folders(t, "far", "near", "fresh");
  for (const c of [far, near, fresh]) checkout(c);
  write(far, "server/crates/one/src/lib.rs", lib(9));
  const built = (c, unit) => write(c, `server/target/debug/build/${unit}/x`, c);
  for (const u of ["serde/one", "one/near"]) built(near, u);
  for (const u of ["serde/one", "serde/two", "image/one", "one/far"]) built(far, u);
  assert.equal((await reuse(fresh, CARGO, [far, near])).donor, near);
  const at = (n) => readdirSync(join(fresh, "server/target/debug/build", n)).sort();
  assert.deepEqual([at("").sort(), at("serde"), at("one")], [["one", "serde"], ["one"], ["near"]]);
});
