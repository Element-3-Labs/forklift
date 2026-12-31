import assert from "node:assert/strict";
import { test } from "node:test";
import { follow } from "../src/follow.mjs";
import { project } from "../src/project.mjs";
import { ok, refused, setup } from "./helpers.mjs";

/** What follow says at `dir`, waiting `first` ms for something to run. */
async function followed(dir, first) {
  const said = [];
  await follow(project(dir), { first, say: (text) => said.push(text) });
  return said.join("\n");
}

test("follow says that nothing runs, instead of ending in silence", async (t) => {
  const p = setup(t);
  assert.match(await followed(p.root, 10), /^🦺 Nothing runs here, after waiting 0 s for it\. If a command was just started/);
});

test("follow says why the command it was started beside was refused", async (t) => {
  const p = setup(t);
  const dir = ok(p.w(p.root, "take", "a"));
  const other = ok(p.w(p.root, "take", "b"));
  refused(p.w(dir, "run", "nothing"), /No task "nothing"/);
  assert.match(await followed(dir, 10), /Last: run was refused \d+ s ago: No task "nothing"/);
  assert.doesNotMatch(await followed(other, 10), /refused/, "that was in another worktree");
});

test("follow doesn't wait to the end when the command is refused meanwhile", { timeout: 60_000 }, async (t) => {
  const p = setup(t);
  const said = followed(p.root, 3_600_000);
  refused(await p.start(p.root, "run", "nothing"), /No task "nothing"/);
  assert.match(await said, /^🦺 Nothing runs here\. Last: run was refused/);
});

test("follow tells a check that passed before it looked", async (t) => {
  const p = setup(t);
  ok(p.w(p.root, "check"));
  assert.match(await followed(p.root, 10), /Last: check passed \d+ s ago$/);
});
