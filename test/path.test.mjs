import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { chmodSync, mkdirSync, readFileSync, symlinkSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { withHooks } from "../src/init.mjs";
import { beforeHook, FOLDERS, usual } from "../src/path.mjs";
import { BIN, ok, setup } from "./helpers.mjs";

/** A home folder with forklift, Node from nvm and a toolchain, and a shell that knows none of them. */
function bare(t, settings = {}) {
  const p = setup(t, { tasks: { check: { run: "FLAG=1 kiln build && true" } }, check: ["check"], ...settings });
  const put = (dir, name, to) => {
    mkdirSync(join(p.home, dir), { recursive: true });
    if (to) return symlinkSync(to, join(p.home, dir, name));
    writeFileSync(join(p.home, dir, name), `#!/bin/sh\necho ${name} of ${dir}\n`);
    chmodSync(join(p.home, dir, name), 0o755);
  };
  put(".local/bin", "forklift", BIN);
  put(".nvm/versions/node/v24.1.0/bin", "node", process.execPath);
  put(".cargo/bin", "kiln");
  const env = { ...p.env, PATH: "/usr/bin:/bin" };
  const file = join(p.base, "env.sh");
  const session = (more = { CLAUDE_ENV_FILE: file }) =>
    JSON.parse(spawnSync("/bin/sh", ["-c", withHooks({}).hooks.SessionStart[0].hooks[0].command], { cwd: p.root, input: JSON.stringify({ hook_event_name: "SessionStart", cwd: p.root }), env: { ...env, ...more }, encoding: "utf8" }).stdout).hookSpecificOutput.additionalContext;
  return { ...p, put, env, file, session };
}

test("after a session began, the agent's own commands find forklift, Node and the toolchains", (t) => {
  const p = bare(t);
  const agent = (command) => spawnSync("/bin/sh", ["-c", `[ ! -e "${p.file}" ] || . "${p.file}"\n${command}`], { cwd: p.root, env: p.env, encoding: "utf8" });
  assert.notEqual(agent("kiln").status, 0, "this shell lacks them at first");
  assert.doesNotMatch(p.session(), /export PATH/, "nothing for the agent to do");
  assert.equal(ok(agent("kiln")), "kiln of .cargo/bin");
  assert.equal(ok(agent("node -v")).startsWith("v"), true);
  assert.match(ok(agent("forklift status")), /lane-1/);
  p.session();
  assert.equal(readFileSync(p.file, "utf8").trim().split("\n").length, 1, "written once, also when the session is resumed");
});

test("nothing takes the place of a program that the shell finds already", (t) => {
  const p = bare(t);
  p.put(".cargo/bin", "ls");
  p.session();
  assert.doesNotMatch(p.run(p.root, "sh", "-c", `. "${p.file}"; ls`).stdout, /of \.cargo/);
  const path = p.run(p.root, "sh", "-c", `PATH="/usr/bin:/bin:${p.home}/.cargo/bin"; . "${p.file}"; echo "$PATH"`).stdout.trim();
  assert.ok(path.startsWith(`/usr/bin:/bin:${p.home}/.cargo/bin:`), path);
  assert.equal(path.split(`${p.home}/.cargo/bin`).length, 2, "what is there isn't added again");
});

test("without that file, the rules bring one line, only when a program is missing", (t) => {
  const p = bare(t);
  const said = p.session({ CLAUDE_ENV_FILE: "" });
  assert.match(said, /doesn't find forklift, .*kiln\. Run this first/);
  const line = /^export PATH=.*$/m.exec(said)[0];
  assert.equal(ok(p.run(p.root, "sh", "-c", `PATH=/usr/bin:/bin; ${line}; kiln`)), "kiln of .cargo/bin");
  const rules = (path) => spawnSync(process.execPath, [BIN, "rules"], { cwd: p.root, env: { ...p.env, PATH: path }, encoding: "utf8" }).stdout;
  assert.match(rules("/usr/bin:/bin"), /^export PATH="\$PATH":/m, "for any other agent, `forklift rules` says it");
  assert.doesNotMatch(rules(`/usr/bin:/bin:${usual(p.root, p.home).join(":")}`), /export PATH/);
});

test("nvm's Node is the version that the project names, then the person's default, then the newest", (t) => {
  const p = bare(t);
  p.put(".nvm/versions/node/v22.9.0/bin", "node");
  p.put(".nvm/versions/node/v22.11.0/bin", "node");
  p.put(".nvm/versions/node/v18.1.0/bin", "node");
  const node = () => usual(p.root, p.home).filter((f) => f.includes(".nvm")).map((f) => f.split("/").at(-2));
  assert.deepEqual(node(), ["v24.1.0"]);
  mkdirSync(join(p.home, ".nvm", "alias"));
  writeFileSync(join(p.home, ".nvm", "alias", "default"), "22\n");
  assert.deepEqual(node(), ["v22.11.0"]);
  writeFileSync(join(p.root, ".nvmrc"), "v24.1.0\n");
  assert.deepEqual(node(), ["v24.1.0"]);
  writeFileSync(join(p.root, ".nvmrc"), "18\n");
  assert.deepEqual(node(), ["v22.11.0"], "too old for forklift itself");
});

test("what the hook added for itself doesn't count as the agent's", () => {
  const own = FOLDERS.map((f) => f.replace("$HOME", "/h"));
  assert.equal(beforeHook(["/usr/bin", ...own, "/h/.nvm/versions/node/v24.1.0/bin"].join(":"), "/h"), "/usr/bin");
  assert.equal(beforeHook("/usr/bin:/h/.local/bin", "/h"), "/usr/bin:/h/.local/bin");
});
