import assert from "node:assert/strict";
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { ok, refused, setup } from "./helpers.mjs";

const put = (file, text) => {
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, text);
};

/** A project, `ask()`: what the export says, and `decide(transfer)`. */
function start(t, files = {}) {
  const p = setup(t);
  put(join(p.root, ".gitignore"), ".worktrees\nbuild\nout\n.env\nlocal\nios\n");
  for (const [f, text] of Object.entries(files)) put(join(p.root, f), text);
  p.commit(p.root, "a", "a");
  const file = join(p.base, "x.forklift");
  const own = JSON.parse(readFileSync(join(p.root, "forklift.json"), "utf8"));
  return {
    ...p, file,
    look: () => p.w(p.root, "export", "--look"),
    asks: (about) => {
      refused(p.w(p.root, "export", file), about);
      assert.ok(!existsSync(file), "nothing is written");
    },
    decide: (transfer) => put(join(p.root, "forklift.json"), JSON.stringify({ ...own, transfer })),
  };
}

test("a new ignored file goes along by itself, a large one is asked about", (t) => {
  const p = start(t);
  put(join(p.root, "local/new.txt"), "x");
  assert.match(ok(p.look()), /^local\/new\.txt$/m);
  put(join(p.root, "local/models/big"), Buffer.alloc(51 * 1024 ** 2));
  p.asks(/local\/models\/big: is large/);
  p.decide({ skip: ["local/models"] });
  assert.doesNotMatch(ok(p.look()), /big/);
  p.decide({ keep: ["local/models"] });
  assert.match(ok(p.look()), /^local\/models\/big$/m);
});

test("a path that the project names in the home folder is asked about", (t) => {
  const p = start(t, { "docs.md": "Put it in `~/vault/token`, see ~/nowhere/x and ~/.cargo/bin.\n" });
  put(join(p.home, "vault/token"), "x");
  put(join(p.home, "other/ca"), "x");
  put(join(p.home, ".cargo/bin/x"), "x");
  put(join(p.root, ".env"), `CA=${p.home}/other/ca\n`);
  p.asks(/~\/vault\/token: docs\.md names it[\s\S]*~\/other\/ca: \.env names it/);
  assert.doesNotMatch(p.look().stdout, /nowhere|cargo/);
  p.decide({ files: ["~/vault"], skip: ["~/other/ca"] });
  assert.match(ok(p.look()), /^~\/vault\/token$/m);
  rmSync(join(p.home, "vault"), { recursive: true });
  p.asks(/~\/vault: "files" names it, and it doesn't exist/);
});

test("keys are looked for where the technologies of the project keep them", (t) => {
  const p = start(t, { "src-tauri/tauri.conf.json": '{ "productName": "Orchard" }' });
  put(join(p.home, ".tauri/orchard.key"), "x");
  put(join(p.home, ".tauri/orchard.key.password"), "x");
  put(join(p.home, ".tauri/someone.key"), "x");
  p.asks(/~\/\.tauri\/someone\.key: is a key where this project's tools keep theirs/);
  p.decide({ skip: ["~/.tauri/*"] });
  assert.doesNotMatch(ok(p.look()), /tauri\//, "what is skipped by name stays out");
  p.decide({ skip: ["~/.tauri/someone.*"] });
  assert.match(ok(p.look()), /~\/\.tauri\/orchard\.key\n~\/\.tauri\/orchard\.key\.password/);
});

test("a folder of data that has the project's name isn't taken without asking", (t) => {
  const p = start(t, { "package.json": '{ "name": "orchard" }' });
  put(join(p.home, "orchard-data/identity.key"), "x");
  put(join(p.home, "orchard-data/images/1.jpg"), "x");
  p.asks(/~\/orchard-data: is named after this project, and holds a key and more/);
});

test("a secret of the workflows needs an origin", (t) => {
  const p = start(t, { ".github/workflows/ci.yml": "env:\n  A: ${{ secrets.UPDATE_KEY }}\n  B: ${{ secrets.GITHUB_TOKEN }}\n  C: ${{ secrets.HOST }}\n" });
  p.asks(/HOST, UPDATE_KEY\n/);
  p.decide({ secrets: { HOST: "made again in the host's settings", UPDATE_KEY: "~/k/update" } });
  p.asks(/"secrets" says that UPDATE_KEY is there, and it doesn't exist/);
  put(join(p.home, "k/update"), "x");
  assert.match(ok(p.look()), /^~\/k\/update$/m);
  assert.match(ok(p.w(p.root, "export", p.file)), /HOST: made again in the host's settings/);
});

test("a key in a folder of builds, and a file only in a task's worktree, are not lost", (t) => {
  const p = start(t, { "package.json": "{}" });
  put(join(p.root, "build/release.p12"), "x");
  p.asks(/build\/release\.p12: looks like a key, in a folder of builds/);
  rmSync(join(p.root, "build"), { recursive: true });
  const lane = ok(p.w(p.root, "take", "task"));
  put(join(lane, "local/only-here/x"), "x");
  p.asks(/local: is only in the worktree of task/);
  put(join(p.root, "local/only-here/x"), "x");
  ok(p.look());
});

test("a folder of builds is known also when git ignores its files one by one", (t) => {
  const p = start(t, { "package.json": "{}", "dist/index.html": "kept in git" });
  writeFileSync(join(p.root, ".gitignore"), ".worktrees\n*.min.js\n*.p12\n");
  p.git(p.root, "commit", "-qam", "ignore");
  put(join(p.root, "dist/a/x.min.js"), "x");
  assert.doesNotMatch(ok(p.look()), /min\.js/);
  put(join(p.root, "dist/a/x.p12"), "x");
  p.asks(/dist\/a\/x\.p12: looks like a key/);
});

test("what a tool wrote is known also when git ignores the tool's own file", (t) => {
  const p = start(t, { "mobile/App.swift": "x", "Podfile": "x" });
  put(join(p.root, "ios/Pods/x"), "x");
  put(join(p.root, "ios/settings.plist"), "x");
  assert.equal(ok(p.look()).split("\n")[0], "ios/settings.plist");
  assert.doesNotMatch(p.look().stdout, /Pods/);
});

test("check and doctor say what is undecided, and check still passes", (t) => {
  const p = start(t);
  const doctor = () => p.w(p.root, "doctor").stdout.match(/. The project can move.*/)[0];
  assert.match(doctor(), /^✓/);
  p.decide({ files: ["~/gone"] });
  assert.match(doctor(), /^✗/);
  const r = p.w(p.root, "check");
  ok(r);
  assert.match(r.stderr, /forklift export would refuse[\s\S]*~\/gone/);
  p.decide({ files: ["in/project"] });
  refused(p.look(), /outside the project/);
});
