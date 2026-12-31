// What Claude Code asks before and after its actions (`forklift init` adds it). It keeps the rules that are easy to
// forget: worktrees go through forklift, the person hears something at least every minute (`progress`), and a task is only
// called completed when it is. When anything goes wrong here, the agent goes on as if there were no hook.
import { existsSync } from "node:fs";
import { basename, resolve } from "node:path";
import { kind, releases, releasesElsewhere, remoteOf, serverOf, targets } from "./branches.mjs";
import { demoName, demoOf } from "./demo.mjs";
import { rules } from "./guide.mjs";
import { isSmall, laneState, unfinished } from "./lanes.mjs";
import { trouble } from "./learn.mjs";
import { heard } from "./news.mjs";
import { notify } from "./notify.mjs";
import { addForAgent, beforeHook, pathLine } from "./path.mjs";
import { git, pace, project, tail, tryGit } from "./project.mjs";
import { BREAK, drawn, firstTold, isShown, running } from "./progress.mjs";
import { SIGNED } from "./say.mjs";
import { carried } from "./shell.mjs";

// `--help` runs nothing, unless it belongs to the command after ` -- `.
const HELP = String.raw`(?!(?:(?!\s--\s)[^;&|\n)])*\s(?:--help|-h)(?=[\s;&|)"']|$))`;
const LONG = new RegExp(String.raw`(^|[\s;&|(/])forklift(?:\.mjs)?\s+(check|land|full|run|queue|release\s+(?:publish|sync))\b${HELP}`);

// These say their own lines, for as long as it takes.
const WAIT = new RegExp(String.raw`(^|[\s;&|(/])forklift(?:\.mjs)?\s+wait\b${HELP}`);
const WATCH = new RegExp(String.raw`(^|[\s;&|(])gh\s+run\s+watch\b${HELP}`);

/** The last text that the agent wrote to the person, and when: `{ text, at }`. `asked` is when the person last wrote. */
export function lastSaid(transcript) {
  let said = null;
  let asked = 0;
  for (const l of tail(transcript).split("\n")) {
    let e;
    try {
      e = JSON.parse(l);
    } catch {
      continue;
    }
    if (e.isSidechain) continue;
    const content = e.message?.content;
    if (e.type === "assistant" && Array.isArray(content)) {
      const text = content.filter((c) => c.type === "text").map((c) => c.text).join("\n").trim();
      if (text) said = { text, at: Date.parse(e.timestamp) };
    }
    if (e.type === "user" && (typeof content === "string" || content?.some?.((c) => c.type === "text"))) asked = Date.parse(e.timestamp);
  }
  return { said, asked };
}

const NEEDED = /^(permission_prompt|elicitation_dialog|elicitation_url_dialog|agent_needs_input)$/;

/** The task of the worktree that the agent is in, to begin a text with. Nothing in the main checkout. */
function task(p) {
  if (p.here === p.root) return "";
  const { branch, last } = laneState(p, basename(p.here));
  return `${branch ?? last?.branch ?? basename(p.here)}: `;
}

// What shows the person how far a command is.
const SHOWS = /(^|[\s;&|(/])forklift(?:\.mjs)?\s+(?:follow|wait)\b/;
const FOLLOW = "With the Monitor tool: `forklift follow` for a command of forklift; for another, `forklift wait \"<what>\" --log=<its output file>` (Claude Code named the file when the command went to the background) or `--pid=<pid>`, which ends with it and says whether it passed. Never look for it with pgrep or ps: they find the waiting command itself.";

/** The commands of this session that run in the background while nothing shows the person how far they are. Each is only named once. */
function unheard(p, input) {
  if (pace(p.settings).limit === null) return [];
  const tasks = (input.background_tasks ?? []).filter((t) => t.status === "running");
  if (tasks.some((t) => t.type === "monitor" && SHOWS.test(t.command ?? ""))) return [];
  const mine = tasks.filter((t) => t.type === "shell" && !SHOWS.test(t.command ?? ""));
  const fresh = firstTold(p, mine.map((t) => `${input.session_id}/${t.id}`));
  return mine.filter((t) => fresh.has(`${input.session_id}/${t.id}`));
}

/** Refuses what the agent is about to do, and notes it. */
function deny(reason, input) {
  trouble(input.cwd, "denied", `${reason.split(". ")[0]}: ${input.tool_input.command.slice(0, 200).replaceAll("\n", " ")}`);
  return { hookSpecificOutput: { hookEventName: "PreToolUse", permissionDecision: "deny", permissionDecisionReason: reason } };
}

// What only the person decides.
const GATED = new RegExp(String.raw`(?:^|[\s;&|(/"'])forklift(?:\.mjs)?["']?\s+(land|release\s+publish|deploy)\b${HELP}([^;&|\n)]*)`, "g");
const bare = (word) => word?.replace(/^["']|["']$/g, "");

/** The last `part` of what `m` found, as it was written: `m` comes from the command without the text it only carries. */
const written = (input, m, part) => input.tool_input.command.slice(m.index + m[0].length - part.length, m.index + m[0].length);

/** The folder that a command works in: the last one it goes to before `at`. */
function folderOf(input, at) {
  let dir = input.cwd;
  for (const m of carried(input.tool_input.command).slice(0, at).matchAll(/(?:^|[\s;&|(])cd\s+("[^"]+"|'[^']+'|[^\s;&|)]+)/g)) {
    const next = resolve(dir, bare(written(input, m, m[1])));
    if (existsSync(next)) dir = next;
  }
  return dir;
}

/** What a merge or a deploy would do, in a sentence for the person. */
function describe(p, what, words) {
  const { main } = p.settings;
  if (what === "deploy") return `Deploy ${main} (${git(p.root, "log", "-1", "--format=%h %s", main)}) to env/${words.find((w) => !w.startsWith("-"))?.replace(/^env\//, "") ?? "?"}${words.includes("--force") ? ", also over commits that are only there" : ""}?`;
  const after = (branch) => (serverOf(p, branch) ? `. ${branch} is then removed, also on ${serverOf(p, branch)}` : "");
  if (what !== "land") {
    const named = words.find((w) => !w.startsWith("-"));
    const release = named ? `release/${named.replace(/^release\//, "")}` : targets(p).slice(1).join(", ");
    const env = words.find((w) => w.startsWith("--deploy="))?.slice(9).replace(/^env\//, "");
    const more = [...(env || words.includes("--push") ? [`push ${main} and the tag to ${remoteOf(p) ?? "the server"}`] : []), ...(env ? [`deploy to env/${env}`] : [])];
    return `Publish ${release} into ${main}${more.map((m) => `, ${m}`).join("")}?${after(release).slice(1)}`;
  }
  const to = words.find((w) => w.startsWith("--to="))?.slice(5) ?? "?";
  const branch = git(p.here, "branch", "--show-current");
  return `Merge ${branch} into ${to}? It is at ${git(p.here, "log", "-1", "--format=%h %s")}${after(branch)}`;
}

const ask = (reason) => ({ hookSpecificOutput: { hookEventName: "PreToolUse", permissionDecision: "ask", permissionDecisionReason: reason } });

/** The question that Claude Code asks the person before a merge, a release or a deploy, or null. */
function gate(input) {
  const asked = [];
  for (const m of carried(input.tool_input.command).matchAll(GATED)) {
    const words = written(input, m, m[2]);
    const what = m[1].replace(/\s+/g, " ");
    try {
      const p = project(folderOf(input, m.index + 1));
      if (p.settings.flow) asked.push(describe(p, what, words.trim().split(/\s+/).filter(Boolean).map(bare)));
    } catch {
      asked.push(`Run forklift ${what}${words}?`); // never let through because something can't be read
    }
  }
  return asked.length > 0 ? ask(asked.join("\n")) : null;
}

/** Keeps the agent from working in main, a release or deployed code with git itself. */
function guard(input) {
  for (const m of carried(input.tool_input.command).matchAll(/(?:^|[\s;&|(])git((?:\s+-[cC]\s+(?:"[^"]+"|'[^']+'|\S+))*)\s+(commit|merge|push)(?![\w-])([^;&|\n]*)/g)) {
    const before = input.tool_input.command.slice(m.index, m.index + m[0].length - m[3].length);
    const at = bare(/\s-C\s+("[^"]+"|'[^']+'|\S+)/.exec(before)?.[1]);
    const from = folderOf(input, m.index + 1);
    let p;
    try {
      p = project(at ? resolve(from, at) : from);
    } catch {
      continue; // not a project of forklift
    }
    if (!p.settings.flow) continue;
    const branch = git(p.here, "branch", "--show-current");
    const shared = targets(p).includes(branch);
    if (m[2] === "push") {
      const words = m[3].trim().split(/\s+/).map(bare);
      const to = words.filter((w) => !w.startsWith("-")).slice(1).map((w) => w.replace(/^\+/, "").split(":").at(-1).replace(/^refs\/heads\//, ""));
      if (to.some((b) => kind(p, b) === "env")) return deny("What is deployed only comes from the main branch: `forklift deploy <name>`, once the person agreed.", input);
      if (shared || words.some((w) => /^--(all|mirror|tags|follow-tags|delete)$/.test(w)) || to.some((b) => ["main", "release"].includes(kind(p, b)) || /^(refs\/tags\/)?v\d/.test(b))) return ask(`Push to the server: git push${written(input, m, m[3])}?`);
      continue;
    }
    // `--abort` and the like leave a merge; the first commit of forklift's own files has nowhere else to go.
    if (!shared || /--(abort|quit)\b/.test(m[3]) || tryGit(p.root, "cat-file", "-e", `${p.settings.main}:forklift.json`) === null) continue;
    return deny(`Nothing is ${m[2] === "merge" ? "merged" : "committed"} on ${branch} by hand. Work in a task: \`forklift take feature/<name>\` or \`fix/<name>\`, and merge it with \`forklift land\` once the person agreed.`, input);
  }
  return null;
}

/** What to tell an agent that the person has heard nothing of for a while, or null. */
function silence(input, now) {
  if (!input.transcript_path) return null;
  const { said, asked } = lastSaid(input.transcript_path);
  if (!(said || asked)) return null;
  const since = now - Math.max(said?.at ?? 0, asked);
  const p = project(input.cwd);
  const { limit, remind } = pace(p.settings);
  const small = isSmall(p);
  if (remind === null || since < (small ? limit * 3 : remind) * 1000) return null;
  const active = running(p);
  // The person sees the lines of `forklift follow`: the agent would only say them again.
  if (active.length > 0 && isShown(p)) return null;
  // `forklift wait` speaks when there is something to say, and seldom otherwise: asking for a bar meanwhile would undo that.
  if (isShown(p, "wait")) return null;
  if (small) return `The person has heard nothing for ${Math.round(since / 1000)} seconds, and this is a minor change. If it takes longer than they expect, say why in one sentence, without a progress bar.`;
  const lines = active.map((r) => drawn(r, { branch: r.branch }));
  return `The person has heard nothing for ${Math.round(since / 1000)} seconds. Write them a short progress bar before the next action${lines.length > 0 ? `, such as:\n${lines.join("\n")}` : `, a █ for each 5% of 20 cells:\n🦺 ████████░░░░░░░░░░░░  40%  <what is under way> (<branch>)${BREAK}about n min left`}`;
}

export function hook(input, now = Date.now()) {
  const event = input.hook_event_name;
  if (event === "PreToolUse" && ["Bash", "Monitor"].includes(input.tool_name)) {
    // What Monitor runs is heard, and blocks nothing.
    const apart = input.tool_name === "Monitor" || input.tool_input?.run_in_background;
    const command = carried(input.tool_input?.command ?? "");
    if (/\bgit\b[^;&|\n]*\bworktree\s+(remove|add|move)\b/.test(command) && !/forklift/.test(command))
      return deny("Worktrees go through forklift here: `forklift take <branch>` gives one, and `forklift remove <worktree>` removes one after saving what isn't committed.", input);
    if (LONG.test(command) && !apart && !/&\s*$/.test(command))
      return deny("This can take minutes, and the person would hear nothing. Run it in the background, then follow it with `forklift follow` (Monitor tool): it shows the person how far it is again and again, so don't repeat its lines.", input);
    if (WATCH.test(command))
      return deny("`gh run watch` doesn't say when a job waits too long for a machine. Use `forklift wait <run>`, with the Monitor tool: it follows the run, and tells you when to look for another way.", input);
    if (WAIT.test(command) && !apart && !/&\s*$/.test(command))
      return deny("This can take long, and nobody would hear it. Run `forklift wait` with the Monitor tool: its lines reach the person and you, and you go on working meanwhile.", input);
    return guard(input) ?? gate(input);
  }
  if (event === "SessionStart") {
    const p = project(input.cwd);
    // Also after a summary of the conversation, which may have lost them.
    const parts = [`These are the rules of this project, as \`forklift rules\` prints them:\n\n${rules(p.settings, isSmall(p))}`];
    // Its own commands run in another shell than this hook, and may find neither forklift nor the project's tools.
    const lacks = addForAgent(p.here) ? "" : pathLine(p.here, p.settings, beforeHook(process.env.PATH ?? ""));
    if (lacks) parts.push(lacks);
    // Only in the project's own folder, when a session begins: a worktree has the branch of its task.
    const begins = [undefined, "startup"].includes(input.source) && p.settings.flow && p.here === p.root && git(p.root, "branch", "--show-current") === p.settings.main;
    const open = begins ? [...releases(p), ...releasesElsewhere(p).map((r) => r.branch)] : [];
    const names = open.join(", ");
    if (open.length > 0)
      parts.push(`The main checkout is on ${p.settings.main}, and there is ${names}. In your first answer, before other work, ask the person whether to open ${open.length > 1 ? "one of them" : "it"} there, and wait for the answer. If yes: forklift release open <version>. If no, stay on ${p.settings.main} and don't ask again in this session.`);
    return {
      ...(open.length > 0 ? { systemMessage: `This folder is on ${p.settings.main}, and ${open.length > 1 ? "releases are" : "a release is"} open: ${names}` } : {}),
      hookSpecificOutput: { hookEventName: "SessionStart", additionalContext: parts.join("\n\n") },
    };
  }
  if (event === "PostToolUse" && !input.agent_id && input.tool_response?.backgroundTaskId && input.tool_response.timedOutAfterMs) {
    project(input.cwd); // only where forklift is used
    return {
      hookSpecificOutput: {
        hookEventName: "PostToolUse",
        additionalContext: `This command takes long, so it went on in the background. Tell the person now, in one line: what runs, how far it is, and about how long it still takes (from its output or an earlier run; without either, say that it isn't known). Then follow it. ${FOLLOW} Unless it is a server that is to stay.`,
      },
    };
  }
  if (event === "PostToolUse" && !input.agent_id) {
    const parts = [heard(project(input.cwd)), silence(input, now)].filter(Boolean);
    return parts.length > 0 ? { hookSpecificOutput: { hookEventName: "PostToolUse", additionalContext: parts.join("\n\n") } } : null;
  }
  if (event === "Notification") {
    // Others say that the agent is idle or signed in: nothing that the person has to do.
    if (!NEEDED.test(input.notification_type ?? "")) return null;
    const p = project(input.cwd);
    notify(p, "needed", `${task(p)}${input.message ?? "An agent waits for your answer"}`);
    return null;
  }
  if (event === "Stop") {
    const text = (input.last_assistant_message ?? lastSaid(input.transcript_path).said?.text ?? "").split("\n").map((l) => l.replace(SIGNED, "")).join("\n");
    // The line itself, not a sentence about it. The mark before it may be missing.
    const ends = (words) => new RegExp(`^\\s*(?:🙋\\s*)?\\*\\*${words}\\*\\*\\s*$`, "m").test(text);
    const p = project(input.cwd);
    const quiet = input.stop_hook_active ? [] : unheard(p, input);
    if (quiet.length > 0)
      return { decision: "block", reason: `Still running in the background, and the person would hear nothing until it ends:\n${quiet.map((t) => `- ${(t.description || t.command || t.id).slice(0, 160)}`).join("\n")}\nFollow it before you end your turn. ${FOLLOW} If it is a server that is to stay, only end your turn. Don't repeat your message.` };
    if (!ends("TASK COMPLETED")) {
      const last = text.trim().split("\n").at(-1).replace(/[*_`]/g, "").trim();
      if (ends("WAITING FOR VALIDATION")) {
        const demo = demoOf(p, demoName(p));
        notify(p, "validate", `${task(p)}${title(text) || "try it, and say where to merge it"}${demo ? ` - ${demo.url}` : ""}`);
      }
      else if (ends("WAITING FOR MERGE")) notify(p, "blocked", `${task(p)}${title(text) || "say what to do next"}`);
      else if (last.endsWith("?")) notify(p, "needed", `${task(p)}${last.slice(-160)}`);
      return null;
    }
    const { left } = unfinished(p, p.here, running(p).filter((r) => p.here !== p.root && (r.from === p.here || r.at === p.here)).map((r) => r.name));
    if (left.length > 0 && !input.stop_hook_active) {
      trouble(input.cwd, "denied", `**TASK COMPLETED** written too early: ${left.join("; ").replaceAll("\n", " ")}`);
      return { decision: "block", reason: `The task isn't completed:\n${left.map((l) => `- ${l}`).join("\n")}\nFinish it, or say what is left without the line **TASK COMPLETED**.` };
    }
    if (left.length === 0) notify(p, "completed", `${task(p)}${title(text) || "the session can be closed"}`);
  }
  return null;
}

/** The first sentence of a report, without its marks and its progress: a bar with the line below it, or a line with the sign alone. */
export const title = (text) =>
  (text.replace(/^\s*🦺 [█░].*(\n.*)?$/gmu, "").replace(/^\s*🦺 (?!\S+ · ).*$/gmu, "").split("\n").map((l) => l.replace(/[*_`#>|[\]]|🙋/gu, "").trim()).find((l) => l && !/^(PROGRESS|OVERALL|MERGED|WAITING|TASK)/.test(l)) ?? "").slice(0, 120);
