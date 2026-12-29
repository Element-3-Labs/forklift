// What Claude Code asks before and after its actions (`forklift init` adds it). It keeps the rules that are easy to
// forget: worktrees go through forklift, the person hears something every 30 seconds, and a task is only
// called completed when it is. When anything goes wrong here, the agent goes on as if there were no hook.
import { closeSync, fstatSync, openSync, readSync } from "node:fs";
import { basename } from "node:path";
import { laneState, unfinished } from "./lanes.mjs";
import { trouble } from "./learn.mjs";
import { notify } from "./notify.mjs";
import { project } from "./project.mjs";
import { line, running } from "./progress.mjs";

const SILENCE = 30_000;
const LONG = /(^|[\s;&|(])forklift\s+(check|land|full|run|queue)\b/;

/** The end of a file, which may be very long. */
function tail(file, size = 256 << 10) {
  const fd = openSync(file, "r");
  try {
    const all = fstatSync(fd).size;
    const buffer = Buffer.alloc(Math.min(size, all));
    readSync(fd, buffer, 0, buffer.length, all - buffer.length);
    return buffer.toString("utf8");
  } finally {
    closeSync(fd);
  }
}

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

/** Refuses what the agent is about to do, and notes it. */
function deny(reason, input) {
  trouble(input.cwd, "denied", `${reason.split(". ")[0]}: ${input.tool_input.command.slice(0, 200).replaceAll("\n", " ")}`);
  return { hookSpecificOutput: { hookEventName: "PreToolUse", permissionDecision: "deny", permissionDecisionReason: reason } };
}

export function hook(input, now = Date.now()) {
  const event = input.hook_event_name;
  const command = input.tool_input?.command ?? "";
  if (event === "PreToolUse" && input.tool_name === "Bash") {
    if (/\bgit\b[^;&|\n]*\bworktree\s+(remove|add|move)\b/.test(command) && !/forklift/.test(command))
      return deny("Worktrees go through forklift here: `forklift take <branch>` gives one, and `forklift remove <worktree>` removes one after saving what isn't committed.", input);
    if (LONG.test(command) && !input.tool_input.run_in_background && !/&\s*$/.test(command))
      return deny("This can take minutes, and the person would hear nothing. Run it in the background, then follow it with `forklift follow` (Monitor tool): it gives a line to report every 25 seconds.", input);
    return null;
  }
  if (event === "PostToolUse" && input.transcript_path && !input.agent_id) {
    const { said, asked } = lastSaid(input.transcript_path);
    const since = now - Math.max(said?.at ?? 0, asked);
    if (since < SILENCE || !(said || asked)) return null;
    const lines = running(project(input.cwd)).map((r) => line(r));
    return {
      hookSpecificOutput: {
        hookEventName: "PostToolUse",
        additionalContext: `The person has heard nothing for ${Math.round(since / 1000)} seconds. Write them a short progress line before the next action${lines.length > 0 ? `, such as:\n${lines.join("\n")}` : ": **PROGRESS n%** - <what is under way>"}`,
      },
    };
  }
  if (event === "Notification") {
    // Others say that the agent is idle or signed in: nothing that the person has to do.
    if (!NEEDED.test(input.notification_type ?? "")) return null;
    const p = project(input.cwd);
    notify(p, "needed", `${task(p)}${input.message ?? "An agent waits for your answer"}`);
    return null;
  }
  if (event === "Stop") {
    const text = input.last_assistant_message ?? lastSaid(input.transcript_path).said?.text ?? "";
    // The line itself, not a sentence about it.
    const ends = (words) => new RegExp(`^\\s*\\*\\*${words}\\*\\*\\s*$`, "m").test(text);
    const p = project(input.cwd);
    if (!ends("TASK COMPLETED")) {
      const last = text.trim().split("\n").at(-1).replace(/[*_`]/g, "").trim();
      if (ends("WAITING FOR MERGE")) notify(p, "blocked", `${task(p)}${title(text) || "say what to do next"}`);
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

/** The first sentence of a report, without its marks. */
export const title = (text) =>
  (text.split("\n").map((l) => l.replace(/[*_`#>|[\]]/g, "").trim()).find((l) => l && !/^(PROGRESS|OVERALL|MERGED|WAITING|TASK)/.test(l)) ?? "").slice(0, 120);
