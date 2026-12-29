// The guidelines, readable from any project: `forklift guide <topic>`. They are sections of the README, the only
// documentation: a line `<!-- guide: topic -->` stands above each.
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { Refused } from "./project.mjs";

const README = join(dirname(fileURLToPath(import.meta.url)), "..", "README.md");

/** The sections by topic, in their order. */
function sections() {
  const found = new Map();
  let topic = null;
  let code = false;
  for (const l of readFileSync(README, "utf8").split("\n")) {
    const mark = !code && /^<!-- guide: ([\w-]+) -->$/.exec(l);
    if (l.startsWith("```")) code = !code;
    if (mark) found.set((topic = mark[1]), []);
    // The next section, unless it is the title of this one.
    else if (!code && l.startsWith("## ") && topic && found.get(topic).length > 0) topic = null;
    if (!mark && topic) found.get(topic).push(l);
  }
  return new Map([...found].map(([t, lines]) => [t, lines.join("\n").trim()]));
}

/** What `forklift init` copies into a project: the block of code in the section about it. */
export const rules = () => /^```markdown\n([\s\S]*?)\n```$/m.exec(sections().get("agent-rules"))[1];

export function guide(topic) {
  const all = sections();
  if (!topic) return [...all].map(([t, text]) => `  ${t.padEnd(18)} ${text.split("\n")[0].replace(/^## /, "")}`).join("\n");
  if (!all.has(topic)) throw new Refused(`No guide "${topic}": there are ${[...all.keys()].join(", ")}.`);
  return all.get(topic);
}
