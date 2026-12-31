import assert from "node:assert/strict";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { pointer, rules } from "../src/guide.mjs";
import { hook } from "../src/hook.mjs";
import { withHooks } from "../src/init.mjs";
import { BIN, ok, setup } from "./helpers.mjs";

const block = (name, text) => `<!-- ${name}: begin (${name} init writes this part again) -->\n${text}\n<!-- ${name}: end -->`;

test("the rules are printed by forklift, and given to a session that starts or was summarized", (t) => {
  const p = setup(t);
  const printed = ok(p.plain(p.root, process.execPath, BIN, "rules"));
  assert.equal(printed, rules({ flow: false }));
  assert.match(printed, /forklift take[\s\S]*Telling the person/);
  assert.doesNotMatch(printed, /Branches: nothing is merged/);
  assert.match(rules(), /Branches: nothing is merged/);
  for (const source of ["startup", "resume", "compact"])
    assert.ok(hook({ hook_event_name: "SessionStart", source, cwd: p.root }).hookSpecificOutput.additionalContext.includes(printed), source);
  const old = withHooks({});
  old.hooks.SessionStart[0].matcher = "startup";
  assert.equal(withHooks(old).hooks.SessionStart[0].matcher, "startup|resume|clear|compact");
});

test("the rules name the time that was chosen, and stay as they are without one", () => {
  const said = (progress) => rules({ progress }).replace(/\s+/g, " ");
  assert.match(said(), /- Never stay silent for more than about 30 seconds, a minute at the very most: before writing/);
  assert.equal(said(60), said());
  assert.match(said(120), /Never stay silent for more than about 60 seconds, 120 seconds at the very most: before writing/);
  assert.match(said(false), /- Before writing something long, say so/);
  assert.doesNotMatch(said(false), /stay silent/);
});

test("the rules stay short, and the commands say the rest when it is needed", () => {
  // They are read again in every session of every project: what a command prints at the right moment isn't said here too.
  assert.ok(rules().length < 7700, `${rules().length} characters`);
  assert.ok(pointer().length < 900, `${pointer().length} characters`);
  assert.match(rules(), /Do what its commands print/);
  const lines = rules().split("\n").filter((l) => l.startsWith("- "));
  assert.equal(new Set(lines).size, lines.length);
});

test("only a request that changes files takes a worktree and a branch, in every text that an agent may read alone", () => {
  for (const flow of [true, false]) {
    const text = rules({ flow });
    const first = text.indexOf("Only a task, which changes files");
    assert.ok(first > 0 && first < text.indexOf("Start a task with"), "said before the rule to take one");
    assert.match(text, /start or stop a\s+service[\s\S]*?no `forklift take`, no branch/);
    assert.match(pointer({ flow }), /changes no file[^\n]*start a service[^\n]*no worktree and no branch/);
  }
  assert.doesNotMatch(rules(), /Every new request gets a branch/);
});

test("update puts the pointer in place of the copied rules, once in what each agent reads, and keeps the project's own text", (t) => {
  const p = setup(t);
  const read = (f) => readFileSync(join(p.root, f), "utf8");
  const update = (files) => {
    for (const [f, text] of Object.entries(files)) writeFileSync(join(p.root, f), text);
    return ok(p.w(p.root, "update", p.root));
  };
  const old = block("forklift", "## Working with others\n\n- Old rule.");
  const said = update({ "AGENTS.md": `# Mine\n\n- Land with \`forklift land\` alone.\n\n${old}\n\n## Style\n\n${block("worklane", "older")}\n`, "CLAUDE.md": `@AGENTS.md\n\n${old}\n` });
  const agents = read("AGENTS.md");
  assert.match(agents, /^# Mine\n\n- Land with `forklift land` alone\.\n\n<!-- forklift: begin[\s\S]*`forklift rules`[\s\S]*forklift: end -->\n\n## Style\n$/);
  assert.doesNotMatch(agents, /Old rule|worklane|older/);
  assert.doesNotMatch(agents, /before the person agrees/, "this project has no releases");
  assert.equal(read("CLAUDE.md"), "@AGENTS.md\n", "it brings the other in");
  assert.match(said, /AGENTS\.md: the project's own text also speaks of forklift's commands \(line 3\)/);
  assert.match(ok(p.w(p.root, "update", p.root)), /up to date$/);

  update({ "CLAUDE.md": "# Apart\n" });
  assert.match(read("CLAUDE.md"), /^# Apart\n\n<!-- forklift: begin[\s\S]*`forklift rules`/, "read by itself, so it says it too");
  assert.ok(existsSync(join(p.root, "AGENTS.md")));
});
