// `forklift doctor`: what can be checked of the guidelines without running anything of the project.
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync, statfsSync } from "node:fs";
import { totalmem } from "node:os";
import { basename, dirname, join } from "node:path";
import { kind, working } from "./branches.mjs";
import { copies } from "./init.mjs";
import { lastFull } from "./land.mjs";
import { asked, gather, takeover } from "./transfer.mjs";
import { git, ownLimit, readJson, tryGit, worktrees } from "./project.mjs";
import { speedAdvice } from "./speed.mjs";

const LOCKS = ["pnpm-lock.yaml", "package-lock.json", "yarn.lock", "bun.lock", "bun.lockb"];

/** Whether the package.json at the root has something to install: only then is there a lock file to commit. */
function installs(root) {
  if (existsSync(join(root, "pnpm-workspace.yaml"))) return true;
  try {
    const about = JSON.parse(readFileSync(join(root, "package.json"), "utf8"));
    return ["dependencies", "devDependencies", "optionalDependencies", "peerDependencies", "workspaces"].some((k) => Object.keys(about[k] ?? {}).length > 0);
  } catch {
    return true; // it can't be read: ask rather than stay silent
  }
}

/** Whether [profile.dev] of this Cargo.toml leaves out most of the debug info. */
const smallDebug = (toml) => {
  const dev = toml.split(/^\s*(?=\[)/m).find((part) => /^\[profile\.dev\]/.test(part)) ?? "";
  return /^\s*debug\s*=\s*(false|0|"none"|"line-(tables|directives)-only")\s*(#.*)?$/m.test(dev);
};

const DEPLOYS = /^\s*(environment:|deploy[\w-]*:\s*$)|^\s*-?\s*(run|uses|name):.*\bdeploy\b(?!\/)|\b(wrangler|vercel|netlify|fly|kubectl|firebase)\b.*\b(deploy|apply)\b/im;

/** The jobs of a workflow, as text, each from its name on. */
function jobsOf(body) {
  const all = /^jobs:[^\S\n]*\n([\s\S]*?)(?=^\S|$(?![\s\S]))/m.exec(body)?.[1] ?? "";
  const indent = /^\s+/.exec(all)?.[0].replace(/\n/g, "");
  return indent ? all.split(new RegExp(`^${indent}(?=[\\w-]+:\\s*$)`, "m")).filter((j) => j.trim()) : [];
}
const stepsOf = (job) => (/^\s*steps:\s*\n([\s\S]*)/m.exec(job)?.[1] ?? "").split(/^\s*- (?=(?:name|uses|run|id|env|with|if|shell|working-directory):)/m).slice(1);

/** Whether each job that deploys first runs a step that fails unless the commit is on main, or waits for a job that does. */
function provesMain(body, main) {
  const jobs = jobsOf(body);
  const proof = new RegExp(`git merge-base --is-ancestor\\s+["']?(\\$\\{?GITHUB_SHA\\}?|HEAD|\\$\\{\\{\\s*github\\.sha\\s*\\}\\})["']?\\s+["']?(refs/remotes/)?origin/${main}["']?(?![\\w/.-])[^\\S\\n]*(\\|\\|[\\s\\S]*\\bexit [1-9]|\\n|$)`);
  const proves = (job) => {
    const steps = stepsOf(job);
    const first = steps.findIndex((s) => /^\s*(?:- )?run:/m.test(s));
    const step = steps[first] ?? "";
    return proof.test(step) && !/^\s*(if|continue-on-error):/m.test(step) && !steps.slice(0, first).some((s) => DEPLOYS.test(s));
  };
  const nameOf = (job) => /^[\w-]+/.exec(job)?.[0];
  const proven = jobs.filter(proves).map(nameOf);
  const waits = (job) => !/always\(\)/.test(job) && proven.some((n) => new RegExp(`^\\s*needs:(?:[^\\n]*|(?:\\s*\\n\\s*- [\\w-]+)*\\s*\\n\\s*- )\\b${n}(?![\\w-])`, "m").test(job));
  const deploying = jobs.filter((j) => DEPLOYS.test(j));
  return deploying.length > 0 && deploying.every((j) => proven.includes(nameOf(j)) || waits(j));
}

// Where a step says which folder it sends: an option or an input, or the word after the command of Cloudflare or Surge.
const SENDS = [
  /\bpages (?:deploy|publish)\s+(?!-)["']?([\w./-]+)/g,
  /\bsurge\s+(?!-)["']?([\w./-]+)/g,
  /--(?:dir|assets|public)[= ]["']?([\w./-]+)/g,
  /^\s*(?:publish_dir|publish-dir|folder|local-dir|path):\s*["']?([\w./-]+)["']?\s*$/gm,
];
const UPLOADS = /\buses:.*(upload-pages-artifact|gh-pages|pages-action|wrangler-action)/;
const MAKES = /\b(build|generate|export|compile|bundle|make|webpack|hugo|jekyll|eleventy)\b|\bdownload-artifact\b/i;

/**
 * The folders that a job of this workflow deploys, that git doesn't have (`ignored(folder)`) and that no step before it makes. Read as
 * text: a step makes something when it says so (`npm run build`), or brings what another job made.
 */
export function deploysUnmade(text, ignored) {
  const body = text.split("\n").filter((l) => !/^\s*#/.test(l)).map((l) => l.replace(/\s#\s.*$/, "")).join("\n");
  const missing = jobsOf(body).flatMap((job) => {
    const steps = stepsOf(job).map((step) => step.replace(/^\s*name:.*$/m, "")); // what a step is called makes nothing
    return steps.flatMap((step, i) => {
      if (!DEPLOYS.test(step) && !UPLOADS.test(step)) return [];
      const sent = SENDS.flatMap((r) => [...step.matchAll(r)]);
      // One step may do both, and the folder itself may be called "build".
      const own = sent.reduce((left, [words]) => left.replace(words, ""), step);
      if ([...steps.slice(0, i), own].some((s) => MAKES.test(s))) return [];
      return sent.map(([, f]) => f.replace(/^\.\/|\/$/g, "")).filter((f) => f && f !== "." && ignored(f));
    });
  });
  return [...new Set(missing)];
}

/**
 * Why a workflow of GitHub may deploy something else than main, or null. It is read as text: only what is usual is known.
 * Deployed is what `env/*`, main or a tag `v*` hold; a workflow that others call is up to those.
 */
export function deploysOther(text, main = "main") {
  const lines = text.split("\n").filter((l) => !/^\s*#/.test(l));
  const body = lines.join("\n");
  if (!DEPLOYS.test(body) || provesMain(body, main)) return null;
  if (new RegExp(`github\\.ref(_name)?\\s*==\\s*['"](refs/heads/)?(${main}|env/[^'"]+)['"]|startsWith\\(\\s*github\\.ref(_name)?\\s*,\\s*['"](refs/heads/)?env/`).test(body)) return null;
  const on = /^["']?on["']?:([\s\S]*?)(?=^\S|$(?![\s\S]))/m.exec(body)?.[1] ?? "";
  if (/\bworkflow_dispatch\b/.test(on)) return "can be started by hand on any branch";
  if (/\bpull_request/.test(on)) return "runs for pull requests";
  if (!/\bpush\b/.test(on)) return null;
  const names = [...on.matchAll(/^\s*branches:\s*(?:\[([^\]]*)\]|((?:\n\s*-.*)+))/gm)].flatMap((m) => (m[1] ?? m[2]).split(m[1] ? "," : "\n")).map((b) => b.replace(/^\s*-?\s*["']?|["']?\s*$/g, "")).filter(Boolean);
  if (names.length === 0) return /^\s*tags:/m.test(on) ? null : "runs for every branch";
  const other = names.filter((b) => b !== main && !b.startsWith("env/"));
  return other.length > 0 ? `runs for ${other.join(", ")}` : null;
}

/** Whether something is to be repaired. Advice never counts, so that it can't block a check or a merge. */
export const fails = (found) => found.some((f) => !f.ok && !f.advice);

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
  // By the time it last took: a suite of seconds may always run whole.
  const whole = settings.full.length > 0 ? [] : settings.check.filter((c) => {
    const { seconds, tests: count } = readJson(join(p.state, "times", `${c}.json`)) ?? {};
    return count > 0 && seconds > 60 && !/related|changed|affected/i.test(settings.tasks[c].run);
  });
  say(whole.length === 0, "The worktrees only run the tests about their change", "choosing-tests", `${whole.join(", ")} runs every test in each worktree and each merge: put a task that chooses in "check", and this one in "full".`);
  const full = lastFull(p, working(p));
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
  if (files.includes("package.json") && (locks.length > 0 || installs(root))) say(locks.length === 1, "One lock file for the JavaScript packages, in git", "dependencies", locks.length === 0 ? "Commit the lock file." : `Keep the one of the package manager in use: ${locks.join(", ")}`);
  const secrets = files.filter((f) => /(^|\/)(\.env(\.(local|production|development))?|.*\.pem|id_rsa|credentials\.json)$/.test(f));
  say(secrets.length === 0, "No secrets in git", "safety", `Take them out, and change what they held: ${secrets.join(", ")}`);
  const theirs = takeover(root, settings);
  const { asks } = settings.transfer.own || theirs ? { asks: [] } : gather(p);
  say(!theirs && asks.length === 0, "The project can move to another computer", "transfer", theirs ? `${theirs[0].toUpperCase()}${theirs.slice(1)}.` : `It isn't decided what forklift export does with these. Write it in "transfer" of forklift.json:\n    ${asked(asks).replaceAll("\n", "\n    ")}`);
  const rules = ["AGENTS.md", "CLAUDE.md"].map(text).join("\n");
  say(/forklift (rules|land)/.test(rules), "Agents are told how to work here", "agent-rules", "Run forklift init: it says in AGENTS.md or CLAUDE.md where the rules are.");
  const stale = copies(root, settings).files.map((f) => f.file);
  say(stale.length === 0, "The rules and hooks are those of this version of forklift", "agent-rules", `forklift update ${JSON.stringify(p.root)} refreshes ${stale.join(", ")}.`);
  if (ownLimit() === undefined) out.push({ ok: false, advice: true, what: "FORKLIFT_PROGRESS can be read", guide: "reporting", todo: `It is "${process.env.FORKLIFT_PROGRESS}", and counts as not set: give seconds, 30 or more, or off.` });
  const ci = files.some((f) => /^(\.github\/workflows\/|\.gitlab-ci\.yml$|\.circleci\/|bitbucket-pipelines\.yml$)/.test(f));
  say(ci, "A server checks what is pushed too", "ci", "Run the same checks there, from a clean checkout.");

  if (settings.flow) {
    say(settings.demo, "The person can try a result without typing a command", "demo", 'Name in "demo" what shows it. A library or a command line needs none: the agent runs it and shows what came out.');
    const flows = files.filter((f) => /^\.github\/workflows\/.*\.ya?ml$/.test(f)).map((f) => [f, text(f)]);
    const loose = flows.map(([f, t]) => [f, deploysOther(t, settings.main)]).filter(([, why]) => why);
    say(loose.length === 0, "Only main is deployed", "ci", `Add the condition of the guide to what deploys, or its first step, which checks the commit: ${loose.map(([f, why]) => `${f} ${why}`).join("; ")}. Read them first: this only looks at the text.`);
    // The folder needn't be there now: git answers by name, also for what is only ignored as a folder ("dist/").
    const absent = (f) => (tryGit(root, "check-ignore", "-q", f) !== null || tryGit(root, "check-ignore", "-q", `${f}/x`) !== null) && !files.some((g) => g === f || g.startsWith(`${f}/`));
    const unmade = flows.map(([f, t]) => [f, deploysUnmade(t, absent)]).filter(([, folders]) => folders.length > 0);
    if (flows.length > 0) say(unmade.length === 0, "What is deployed is built in the same job", "ci", `Git ignores what these deploy, and no step before it seems to build it, so a server doesn't have it: ${unmade.map(([f, folders]) => `${f} deploys ${folders.join(", ")}`).join("; ")}. Add the build to that job. Tests that build may do so in another folder. Read them first: this only looks at the text.`);
    if (flows.length > 0) say(flows.some(([, t]) => /github\.(head_ref|base_ref)|GITHUB_(HEAD|BASE)_REF/.test(t)), "The server refuses pull requests between the wrong branches", "ci", "Add the job of the guide that checks their names.");
    const names = git(p.root, "for-each-ref", "--format=%(refname:lstrip=2)", "refs/heads").split("\n").filter((b) => !kind(p, b));
    say(names.length === 0, "Branches have the names that are used here", "branches", `Ask the person what to do with ${names.join(", ")}: git branch -m <old> feature/<name>, or forklift branches drop <name>.`);
  }

  // The whole debug info of a Rust build is on the disk once for each worktree.
  const heavy = files.filter((f) => /(^|\/)Cargo\.lock$/.test(f)).map((f) => f.replace(/lock$/, "toml")).filter((f) => !smallDebug(text(f)));
  if (files.some((f) => /(^|\/)Cargo\.lock$/.test(f))) say(heavy.length === 0, "Rust debug builds hold little debug info", "caches", `Set debug = false (or "line-tables-only") under [profile.dev] in ${heavy.join(", ")}: every worktree has its own copy.`);
  out.push(...speedAdvice(root, files).map((a) => ({ ...a, todo: `Advice about speed. ${a.todo}`, advice: true })));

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
