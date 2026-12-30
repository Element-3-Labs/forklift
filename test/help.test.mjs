import assert from "node:assert/strict";
import { test } from "node:test";
import { ok, refused, setup } from "./helpers.mjs";

test("each command explains itself, and runs nothing", (t) => {
  const p = setup(t);
  const help = (...args) => ok(p.w(p.root, ...args));
  assert.match(help("land", "--help"), /^land --to=<branch> [\s\S]*--fix[^\n]*$/);
  assert.match(help("clean", "-h"), /^clean <name>\.\.\.[\s\S]*\n {2}clean \[--now\][\s\S]*--programs/, "both of its forms");
  assert.equal(help("help", "take"), help("take", "x", "--help"));
  assert.match(help("check", "--help"), /^check /);
  assert.match(help("queue", "--help"), /^queue -- <command>/);
  assert.equal(p.runs(), "", "no check ran");
  // Not `echo`, which has a help of its own on Linux.
  assert.equal(help("queue", "--", "sh", "-c", 'echo "$1"', "x", "--help"), "--help", "that one is for the command");
  const all = help("help");
  assert.equal(help("help", "--help"), all);
  for (const [, command] of all.matchAll(/^ {2}(?!help)([a-z]+)\b/gm)) assert.match(help(command, "--help"), new RegExp(`^${command}\\b`), command);
  refused(p.w(p.root, "nothing", "--help"), /No help about "nothing"/);
});
