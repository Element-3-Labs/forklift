// The guidelines, readable from any project: `forklift guide <topic>`. They are sections of DOCUMENTATION.md, the only
// documentation: a line `<!-- guide: topic -->` stands above each.
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { pace, Refused } from "./project.mjs";

const SOURCE = join(dirname(fileURLToPath(import.meta.url)), "..", "DOCUMENTATION.md");

/** The sections by topic, in their order. */
function sections() {
  const found = new Map();
  let topic = null;
  let code = false;
  for (const l of readFileSync(SOURCE, "utf8").split("\n")) {
    const mark = !code && /^<!-- guide: ([\w-]+) -->$/.exec(l);
    if (l.startsWith("```")) code = !code;
    if (mark) found.set((topic = mark[1]), []);
    // The next section, unless it is the title of this one.
    else if (!code && l.startsWith("## ") && topic && found.get(topic).length > 0) topic = null;
    if (!mark && topic) found.get(topic).push(l);
  }
  return new Map([...found].map(([t, lines]) => [t, lines.join("\n").trim()]));
}

/** The blocks of code in the section about the rules: what is copied into a project, the rules, those about the branches (`flow`), and those of a minor change. */
const blocks = () => [...sections().get("agent-rules").matchAll(/^```markdown\n([\s\S]*?)\n```$/gm)].map((m) => m[1]);

/** What `forklift init` writes in a project: where the rules are, and those that hold even for who doesn't read them. */
export const pointer = ({ flow = true } = {}) => (flow ? blocks()[0] : blocks()[0].replace(/^- Nothing is merged before.*\n/m, ""));

const SILENT = "Never stay silent for more than about 30 seconds, a minute at the very most: before";

/** The rules with the time that this project or person chose. */
function paced(text, progress) {
  const { limit, remind } = pace({ progress });
  if (limit === 60) return text;
  const seconds = (s) => `${Math.round(s)} seconds`;
  return text.replace(SILENT, limit === null ? "Before" : `Never stay silent for more than about ${seconds(remind)}, ${seconds(limit)} at the very most: before`);
}

/** The rules for agents, always those of this version (`forklift rules`). `small`: for the worktree of a minor change. */
export function rules({ flow = true, progress = null } = {}, small = false) {
  const [, whole, branches, minor] = blocks();
  if (small) return flow ? minor : minor.replace(/^- Nothing is merged before.*\n( {2}.*\n)*/m, "- Then `forklift land`, `forklift give` and `forklift done`.\n");
  const all = paced(whole, progress);
  return flow ? `${all}\n\n${branches}` : all;
}

export function guide(topic) {
  const all = sections();
  if (!topic) return [...all].map(([t, text]) => `  ${t.padEnd(18)} ${text.split("\n")[0].replace(/^## /, "")}`).join("\n");
  if (!all.has(topic)) throw new Refused(`No guide "${topic}": there are ${[...all.keys()].join(", ")}.`);
  return all.get(topic);
}
