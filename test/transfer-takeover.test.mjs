import assert from "node:assert/strict";
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { ok, refused, repo } from "./helpers.mjs";

const ASKS = /ASK THE PERSON whether forklift export and import should take over/;

test("init, update and doctor ask before forklift takes over a similar script, until it is answered", (t) => {
  const p = repo(t, { "package.json": { scripts: { "secrets:export": "node pack.mjs" } }, "scripts/save.sh": "#!/bin/sh\nzip -e out.zip .env certs/app.p12\n" });
  const first = ok(p.w(p.root, "init", "--keep"));
  assert.match(first, ASKS);
  assert.match(first, /secrets:export \(package\.json\), save \(scripts\/save\.sh\)/);
  p.git(p.root, "add", "-A");
  p.git(p.root, "commit", "-qm", "forklift");
  assert.match(p.w(p.root, "update", p.root).stdout, ASKS);
  assert.match(p.w(p.root, "doctor").stdout, /✗ The project can move to another computer[\s\S]*ASK THE PERSON/);
  // They keep theirs.
  writeFileSync(join(p.root, "forklift.json"), JSON.stringify({ ...p.settings(), transfer: { own: "npm run secrets:export" } }));
  for (const c of [["init", "--keep"], ["update", p.root], ["doctor"]]) assert.doesNotMatch(p.w(p.root, ...c).stdout, ASKS);
  refused(p.w(p.root, "export", join(p.base, "x")), /a command of its own.*npm run secrets:export/);
});

test("other scripts bring no question", (t) => {
  const p = repo(t, {
    "package.json": { scripts: { "db:migrate": "x migrate", "db:backup": "pg_dump x", export: "next export", build: "tar czf app.tgz dist", import: "node import-products.mjs", move: "forklift export" } },
    "scripts/release.sh": "# never pack .env with tar\ntar czf app.tgz dist\n", "Makefile": "migrate:\n\t./migrate up\nbackup:\n\tpg_dump app\n",
    "src/export-keys.mjs": "", "scripts/check.sh": "test -f .env\n",
  });
  assert.doesNotMatch(ok(p.w(p.root, "init", "--keep")), ASKS);
});
