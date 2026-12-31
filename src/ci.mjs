// What the server's own checks said last about main: they run where nobody works, such as on Linux, and see what the checks here can't.
import { tryGit } from "./project.mjs";
import { api } from "./wait.mjs";

const FAILED = ["failure", "timed_out", "startup_failure"];
const TIMEOUT = 20_000;

/** The last run of each workflow that says something: one that was cancelled or skipped doesn't, nor one of somebody's pull request. */
export function lastRuns(runs) {
  const last = new Map();
  for (const r of [...runs].sort((a, b) => Date.parse(b.created_at) - Date.parse(a.created_at)))
    if (r.status === "completed" && !r.event.startsWith("pull_request") && [...FAILED, "success"].includes(r.conclusion) && !last.has(r.path)) last.set(r.path, r);
  return [...last.values()];
}

/** The jobs that failed, each with the step it failed on. */
export const failedOn = (jobs) =>
  jobs.filter((j) => FAILED.includes(j.conclusion)).map((j) => [j.name, j.steps?.find((s) => FAILED.includes(s.conclusion))?.name].filter(Boolean).join(": "));

/** Says which workflows of `branch` failed the last time they ran on main, on GitHub. Nothing when all is well, or without GitHub. */
export function failingOnServer(p, remote, branch) {
  const files = remote ? (tryGit(p.root, "ls-tree", "--name-only", branch, ".github/workflows/") ?? "").split("\n").filter(Boolean) : [];
  if (files.length === 0) return "";
  const { main } = p.settings;
  const ask = (path) => api(p.root, `repos/{owner}/{repo}/actions/${path}`, TIMEOUT);
  try {
    // A workflow that is gone since can't be repaired any more.
    const bad = lastRuns(ask(`runs?branch=${encodeURIComponent(main)}&status=completed&per_page=100`).workflow_runs).filter((r) => FAILED.includes(r.conclusion) && files.includes(r.path));
    if (bad.length === 0) return "";
    const lines = bad.map((r) => {
      const on = failedOn(ask(`runs/${r.id}/jobs?per_page=100`).jobs);
      return `  ${r.name}, ${r.created_at.slice(0, 10)}, on ${r.head_sha.slice(0, 8)}: ${on.join("; ") || r.conclusion}. Its log: gh run view ${r.id} --log-failed`;
    });
    return `Careful: the last run on GitHub failed for ${main}, and the checks here may not see why:\n${lines.join("\n")}\nTell the person now. Unless ${branch} repairs it, the new version has the same fault.`;
  } catch (e) {
    // Another server than GitHub has no answer to give.
    return /github/i.test(tryGit(p.root, "remote", "get-url", remote) ?? "") ? `Whether the last run on GitHub passed for ${main} isn't known: ${e.message.split("\n")[0]}` : "";
  }
}
