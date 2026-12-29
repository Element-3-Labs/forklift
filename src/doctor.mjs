// `forklift doctor`: what can be checked of the guidelines without running anything of the project.
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync, statfsSync } from "node:fs";
import { totalmem } from "node:os";
import { basename, dirname, join } from "node:path";
import { copies } from "./init.mjs";
import { FULL, laneState } from "./lanes.mjs";
import { git, tryGit, worktrees } from "./project.mjs";

const LOCKS = ["pnpm-lock.yaml", "package-lock.json", "yarn.lock", "bun.lock", "bun.lockb"];

/** Whether [profile.dev] of this Cargo.toml leaves out most of the debug info. */
const smallDebug = (toml) => {
  const dev = toml.split(/^\s*(?=\[)/m).find((part) => /^\[profile\.dev\]/.test(part)) ?? "";
  return /^\s*debug\s*=\s*(false|0|"none"|"line-(tables|directives)-only")\s*(#.*)?$/m.test(dev);
};

export function doctor(p) {
  const { here: root, settings } = p;
  const files = git(root, "ls-files").split("\n");
  const out = [];
  const say = (ok, what, guide, todo = "") => out.push({ ok: Boolean(ok), what, guide, todo });
  const text = (f) => (existsSync(join(root, f)) ? readFileSync(join(root, f), "utf8") : "");

  say(settings.check.length > 0, "There are checks before a merge", "tests", 'Name them in "check": lint, types and tests.');
  const tests = Object.entries(settings.tasks).filter(([n, t]) => /test|spec|e2e/i.test(`${n} ${t.run}`));
  say(tests.length > 0, "Tests are part of the checks", "tests", 'Add a task that runs the tests, and name it in "check".');
  say(tests.length === 0 || tests.some(([, t]) => t.heavy || t.queued), "Slow tests wait in the queue", "queue", 'Set "heavy": true on the tasks that compile or run slow tests ("queued": true when they have a queue of their own).');
  say(settings.full.length > 0 || settings.check.every((c) => !/related|changed/i.test(settings.tasks[c].run)), "Something runs every test regularly", "tests", 'The checks choose their tests: name in "full" the tasks that run them all.');
  const full = laneState(p, FULL).result;
  const days = full ? (Date.now() - full.at) / 86_400_000 : null;
  say(!full || (full.ok && days < 3), full ? `The last full run (${full.ok ? "passed" : "failed"}, ${Math.floor(days)} days ago) is recent and passed` : "No full run yet, so none has failed", "tests", full?.ok ? "forklift full --due" : "Repair it, then: forklift full");
  say(tryGit(root, "check-ignore", "-q", `${settings.folder}/x`) !== null, "The worktrees are ignored by git", "worktrees", `Add /${settings.folder}/ to .gitignore.`);
  const old = worktrees(p.root).slice(1).map((w) => w.dir).filter((d) => dirname(d) !== join(p.root, settings.folder) || !/^(lane-\d+|landing|full)$/.test(basename(d)));
  say(old.length === 0, "No worktree is left from before", "worktrees", `forklift remove <worktree> saves its work and removes it: ${old.join(", ")}\n    (forklift init --clean removes them all, and also empties the builds of the main checkout)`);
  // Git doesn't bring them into a worktree. Whether they belong there is for the project to say.
  const env = git(p.root, "ls-files", "-oi", "--exclude-standard", "--directory").split("\n").filter((f) => /(^|\/)\.env(\.[^/]+)?$/.test(f));
  const missing = env.filter((f) => !settings.install.some((i) => i.run.includes(f)));
  if (env.length > 0) say(missing.length === 0, "The worktrees get the files that git ignores and the project reads", "worktrees", `Only the main checkout has ${missing.join(", ")}. If the checks need them, copy them with a command in "install".`);
  const shown = settings.warm.filter((w) => tryGit(root, "check-ignore", "-q", w) === null && tryGit(root, "check-ignore", "-q", `${w}/x`) === null);
  say(shown.length === 0, "Build folders are ignored by git", "caches", `Add to .gitignore: ${shown.join(", ")}`);
  const locks = files.filter((f) => LOCKS.includes(f));
  if (files.includes("package.json")) say(locks.length === 1, "One lock file for the JavaScript packages, in git", "dependencies", locks.length === 0 ? "Commit the lock file." : `Keep the one of the package manager in use: ${locks.join(", ")}`);
  const secrets = files.filter((f) => /(^|\/)(\.env(\.(local|production|development))?|.*\.pem|id_rsa|credentials\.json)$/.test(f));
  say(secrets.length === 0, "No secrets in git", "safety", `Take them out, and change what they held: ${secrets.join(", ")}`);
  const rules = ["AGENTS.md", "CLAUDE.md"].map(text).join("\n");
  say(/forklift land/.test(rules), "Agents are told how to work here", "agent-rules", "Run forklift init: it adds the rules to AGENTS.md or CLAUDE.md.");
  const stale = copies(root, settings).files.map((f) => f.file);
  say(stale.length === 0, "The rules and hooks are those of this version of forklift", "agent-rules", `forklift update ${JSON.stringify(p.root)} refreshes ${stale.join(", ")}.`);
  const ci = files.some((f) => /^(\.github\/workflows\/|\.gitlab-ci\.yml$|\.circleci\/|bitbucket-pipelines\.yml$)/.test(f));
  say(ci, "A server checks what is pushed too", "ci", "Run the same checks there, from a clean checkout.");

  // The whole debug info of a Rust build is on the disk once for each worktree.
  const heavy = files.filter((f) => /(^|\/)Cargo\.lock$/.test(f)).map((f) => f.replace(/lock$/, "toml")).filter((f) => !smallDebug(text(f)));
  if (files.some((f) => /(^|\/)Cargo\.lock$/.test(f))) say(heavy.length === 0, "Rust debug builds hold little debug info", "caches", `Set debug = false (or "line-tables-only") under [profile.dev] in ${heavy.join(", ")}: every worktree has its own copy.`);

  // Big packages that most changes touch are compiled again each time.
  const lines = new Map();
  for (const f of files.filter((f) => /\.(rs|go|kt|swift|java)$/.test(f) && !/(^|\/)tests?\//.test(f))) {
    const pkg = f.split("/src/")[0];
    lines.set(pkg, (lines.get(pkg) ?? 0) + text(f).split("\n").length);
  }
  const large = [...lines].filter(([, n]) => n > 40_000).map(([d, n]) => `${d} (${Math.round(n / 1000)}k lines)`);
  if (lines.size > 0) say(large.length === 0, "No compiled package is very large", "structure", `Measure what a split would save: ${large.join(", ")}`);

  const s = statfsSync(root);
  const free = (s.bavail * s.bsize) / 1024 ** 3;
  say(free >= settings.keepFree, `The disk has room (${Math.round(free)} GB)`, "caches", "forklift space");
  const memory = totalmem() / 1024 ** 3;
  say(memory / settings.places >= 12, `Memory for ${settings.places} heavy jobs at once (${Math.round(memory)} GB)`, "queue", 'Lower "places": when memory is short, one job at a time is faster.');
  if (process.platform === "darwin" || process.platform === "linux") {
    let lsof = true;
    try {
      execFileSync("which", ["lsof"], { stdio: "ignore" });
    } catch {
      lsof = false;
    }
    say(lsof, "lsof is there, to see what runs in a worktree", "worktrees", "Install lsof.");
  }
  return out;
}
