import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { BIN } from "./helpers.mjs";

test("DOCUMENTATION.md is the only documentation: whole, and about no project", () => {
  const root = join(dirname(BIN), "..");
  const cli = (...args) => spawnSync(process.execPath, [BIN, ...args], { encoding: "utf8" }).stdout;
  const source = readFileSync(join(root, "DOCUMENTATION.md"), "utf8");
  const listed = [...cli("guide").matchAll(/^ {2}(\S+)/gm)].map((m) => m[1]);
  assert.ok(listed.length >= 20);
  for (const topic of listed) assert.match(cli("guide", topic), /^## .+\n[\s\S]{200}/, topic);
  assert.doesNotMatch(cli("guide", "worktrees"), /What to test/, "one section only");
  assert.match(cli("guide", "worktrees"), /### Removing one/, "with its parts");
  // Every command and option of the help is explained there.
  const commands = source.slice(source.indexOf("\n## Commands\n"), source.indexOf("<!-- guide:"));
  const help = cli("help");
  for (const [, command] of help.matchAll(/^ {2}([a-z]+)\b/gm)) assert.match(commands, new RegExp(`\`${command}\\b`), command);
  for (const [option] of help.matchAll(/--[a-z-]+[a-z]/g)) assert.ok(commands.includes(option), option);
  // Links go to sections that exist, once each.
  const text = source.replace(/^```[\s\S]*?^```$/gm, "");
  const anchors = [...text.matchAll(/^#+ (.+)$/gm)].map(([, t]) => t.toLowerCase().replace(/[^\p{L}\p{N}_ -]/gu, "").replaceAll(" ", "-"));
  for (const [, to] of text.matchAll(/\]\(#([^)]+)\)/g)) assert.equal(anchors.filter((a) => a === to).length, 1, to);
  const files = spawnSync("git", ["ls-files", "-co", "--exclude-standard"], { cwd: root, encoding: "utf8" }).stdout.trim().split("\n");
  // Names of projects, companies or people that used it first, hidden here so that this file passes too.
  const names = new RegExp(["ho" + "my", "lith" + "ium", "bos" + "sel", "oliv" + "ier", "/Us" + "ers/"].join("|"), "i");
  // The site says where the repository is: that address, and nothing else.
  const address = /github\.com\/[\w-]+\/forklift\b/g;
  for (const f of files) assert.doesNotMatch(readFileSync(join(root, f), "utf8").replace(address, ""), names, f);
});

test("what names a guide names one that exists", () => {
  const root = join(dirname(BIN), "..");
  const topics = [...spawnSync(process.execPath, [BIN, "guide"], { encoding: "utf8" }).stdout.matchAll(/^ {2}(\S+)/gm)].map((m) => m[1]);
  const skill = readFileSync(join(root, "SKILL.md"), "utf8");
  assert.match(skill, /^---\nname: forklift\ndescription: ".{50,1000}"\n/);
  for (const text of [skill, readFileSync(join(root, "DOCUMENTATION.md"), "utf8")])
    for (const [, topic] of text.matchAll(/forklift guide ([a-z][a-z-]*)`/g)) assert.ok(topics.includes(topic), topic);
});
