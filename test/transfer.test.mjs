import assert from "node:assert/strict";
import { chmodSync, existsSync, mkdirSync, readFileSync, readlinkSync, realpathSync, statSync, symlinkSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { ok, setup } from "./helpers.mjs";

const put = (file, text, mode = 0o644) => {
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, text);
  chmodSync(file, mode);
};

test("a project moves to another computer: its files, its keys and the work that is on no server", (t) => {
  const p = setup(t);
  p.server();
  put(join(p.root, ".gitignore"), ".worktrees\nbuild\nout\nnode_modules\n.env\ndata\ncurrent\n");
  put(join(p.root, "package.json"), '{ "name": "@team/orchard" }');
  p.commit(p.root, "a", "a");
  p.git(p.root, "push", "-q", "origin", "main");
  // What git ignores, what is made again, and a key that nothing in the project names.
  const env = `KEY=s3cret\nDATA=${p.root}/data\n`;
  put(join(p.root, ".env"), env, 0o600);
  put(join(p.root, "data/deep/file.bin"), Buffer.alloc(300_000, 7));
  symlinkSync("data/deep", join(p.root, "current"));
  put(join(p.root, "node_modules/x/index.js"), "x");
  put(join(p.root, "node_modules/x/test.pem"), "x");
  put(join(p.root, "build/made"), "x");
  put(join(p.home, "orchard-signing/update.key"), "private", 0o600);
  put(join(p.home, "orchard-signing/password.txt"), "hunter2", 0o600);
  put(join(p.home, "orchard-notes/list.txt"), "no key here");
  put(join(p.home, `.claude/projects/${p.root.replace(/[^A-Za-z0-9]/g, "-")}/memory/MEMORY.md`), "remember");
  // Work: a branch never pushed, a stash, a file not committed.
  p.git(p.root, "switch", "-q", "-c", "side");
  p.commit(p.root, "side.txt", "side");
  p.git(p.root, "switch", "-q", "main");
  p.commit(p.root, "b", "not pushed");
  writeFileSync(join(p.root, "a"), "stashed");
  p.git(p.root, "stash", "-q");
  writeFileSync(join(p.root, "new.txt"), "not committed");

  const file = join(p.base, "moved.forklift");
  const said = ok(p.w(p.root, "export", file));
  assert.match(said, /~\/orchard-signing\/update\.key/);
  assert.doesNotMatch(said, /s3cret|hunter2/);
  const password = readFileSync(`${file}.password`, "utf8").trim();
  assert.ok(password.length > 20 && !said.includes(password), "the password is only in its file");
  assert.equal(statSync(file).mode & 0o777, 0o600);
  assert.equal(statSync(`${file}.password`).mode & 0o777, 0o600);
  assert.ok(!readFileSync(file).includes("not committed"));
  assert.equal(p.git(p.root, "for-each-ref", "refs/forklift"), "", "nothing of it stays here");

  // The other computer: another home, another folder.
  const other = join(p.base, "other");
  mkdirSync(other);
  p.git(p.base, "clone", "-q", join(p.base, "server.git"), join(other, "clone"));
  const clone = realpathSync(join(other, "clone"));
  p.env.HOME = other;
  const back = ok(p.w(clone, "import", file, `--password-file=${file}.password`));
  assert.equal(readFileSync(join(clone, ".env"), "utf8"), env);
  assert.equal(statSync(join(clone, ".env")).mode & 0o777, 0o600);
  assert.match(back, /name folders of the other computer[\s\S]*clone\/\.env/);
  assert.deepEqual(readFileSync(join(clone, "data/deep/file.bin")), Buffer.alloc(300_000, 7));
  assert.equal(readlinkSync(join(clone, "current")), "data/deep");
  assert.ok(!existsSync(join(clone, "node_modules")) && !existsSync(join(clone, "build")));
  assert.equal(readFileSync(join(other, "orchard-signing/update.key"), "utf8"), "private");
  assert.ok(!existsSync(join(other, "orchard-notes")));
  assert.equal(readFileSync(join(other, `.claude/projects/${clone.replace(/[^A-Za-z0-9]/g, "-")}/memory/MEMORY.md`), "utf8"), "remember");
  assert.equal(readFileSync(join(clone, "b"), "utf8"), "not pushed", "main went on");
  assert.equal(p.git(clone, "show", "side:side.txt"), "side");
  const ids = p.git(clone, "for-each-ref", "--format=%(refname)", "refs/forklift/rescued").split("\n");
  const holds = (path) => ids.map((r) => p.run(clone, "git", "show", `${r}:${path}`).stdout);
  assert.ok(holds("new.txt").includes("not committed"));
  assert.ok(holds("a").includes("stashed"));

  assert.match(ok(p.w(clone, "import", file, `--password-file=${file}.password`)), /[1-9]\d* were here already/);
  assert.equal(p.git(clone, "for-each-ref", "--format=%(refname)", "refs/forklift/rescued").split("\n").length, ids.length, "twice changes nothing");
});

test("without an answer from the server, every commit goes along", (t) => {
  const p = setup(t);
  p.server();
  p.git(p.root, "push", "-q", "origin", "main");
  p.git(p.root, "remote", "set-url", "origin", join(p.base, "gone.git"));
  const file = join(p.base, "x.forklift");
  assert.match(ok(p.w(p.root, "export", file)), /every commit, since the server didn't answer/);
  p.git(p.base, "init", "-q", "-b", "none", "empty");
  ok(p.w(join(p.base, "empty"), "import", file, `--password-file=${file}.password`));
  assert.equal(p.git(join(p.base, "empty"), "show", "main:src.txt"), "one");
});
