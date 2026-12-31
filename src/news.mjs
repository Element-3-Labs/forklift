// What those who merge at the same time have to know of each other: who has the turn, what came in meanwhile, and that
// something landed in the files that another task changes too.
import { existsSync, readFileSync, renameSync, rmSync } from "node:fs";
import { basename, join } from "node:path";
import { lasted } from "./events.mjs";
import { baseNow, few, filesOf, laneFolder, laneState, names } from "./lanes.mjs";
import { git, readJson, tryGit, writeJson } from "./project.mjs";
import { holder, line } from "./queue.mjs";

const lines = (text) => (text ?? "").split("\n").filter(Boolean);
const changed = (dir, from, to) => lines(tryGit(dir, "diff", "--name-only", "--no-renames", from, to));
const said = (p, range) => lines(git(p.root, "log", "--no-merges", "--format=%s", range));
const both = (a, b) => a.filter((f) => b.includes(f));
const commits = (n) => `${n} commit${n === 1 ? "" : "s"}`;

/** Who merges now, and who waits beside this process: `{ now, waiting }`. `now` is null when nobody does. */
export function merging(p) {
  const turns = join(p.state, "landing");
  const h = holder(turns);
  return {
    now: h?.branch ? `${h.branch} into ${h.to}, for ${lasted((Date.now() - h.at) / 1000)}` : null,
    waiting: existsSync(turns) ? line(turns).filter((t) => t.branch && t.pid !== process.pid).sort((a, b) => a.at - b.at).map((t) => t.branch) : [],
  };
}

/** What to say to who has to wait for the turn. */
export function whoMerges(p) {
  const { now, waiting } = merging(p);
  return `${now ? `Being merged now: ${now}` : "Another branch is landing"}.${waiting.length > 0 ? ` Also waiting: ${waiting.join(", ")}.` : ""} Waiting for the turn; then this one goes on top of the newest version, is checked there, and only then merged.`;
}

/** What `to`, at `at`, got since the work at `tip` began or was last brought up to date. Empty when nothing. */
export function cameIn(p, tip, to, at) {
  const base = tryGit(p.root, "merge-base", tip, at);
  const news = base && base !== at ? said(p, `${base}..${at}`) : [];
  if (news.length === 0) return "";
  const same = both(changed(p.root, base, at), changed(p.root, base, tip));
  return `${to} got ${commits(news.length)} that this branch didn't have: ${few(news, 3)}.${same.length > 0 ? ` Both change ${few(same, 6)}.` : " None in the same files."} Checking on top of that.`;
}

const file = (p, lane) => join(p.state, "news", `${lane}.json`);

/**
 * Leaves word for the open tasks that change the same files as what `to` just got, `from..commit`. By whoever has the
 * turn, so one at a time. Returns the branches that were told. Never in the way of a merge that is done.
 */
export function tell(p, { to, from, commit, landed }) {
  try {
    const files = changed(p.root, from, commit);
    const told = [];
    for (const lane of names(p)) {
      const { branch } = laneState(p, lane);
      if (!branch || landed.includes(branch) || !existsSync(join(laneFolder(p, lane), ".git")) || baseNow(p, lane) !== to) continue;
      const same = both(files, filesOf(p, branch, lane));
      if (same.length === 0) continue;
      writeJson(file(p, lane), [...(readJson(file(p, lane)) ?? []).filter((n) => n.branch === branch), { branch, to, commit, landed, files: same }]);
      told.push(branch);
    }
    return told;
  } catch {
    return [];
  }
}

/** What was left for the task of this worktree, once: empty when nothing, or when it has it already. */
export function heard(p) {
  const at = file(p, basename(p.here));
  if (p.here === p.root || !existsSync(at)) return "";
  const mine = `${at}.${process.pid}`;
  let all;
  try {
    renameSync(at, mine); // two may look at once: one of them says it
    all = JSON.parse(readFileSync(mine, "utf8"));
  } catch {
    return "";
  } finally {
    rmSync(mine, { force: true });
  }
  const { branch } = laneState(p, basename(p.here));
  const news = all.filter((n) => n.branch === branch && tryGit(p.here, "merge-base", "--is-ancestor", n.commit, "HEAD") === null);
  if (news.length === 0) return "";
  const { to } = news.at(-1);
  return `${news.map((n) => `${n.landed.join(", ")} was just merged into ${n.to}, and changes files that you change too: ${few(n.files, 6)}.`).join("\n")}\nBefore you go on with these files: commit your work, bring it in (git rebase ${to}), read what changed there, and run the tests of both. Tell the person in one line.`;
}
