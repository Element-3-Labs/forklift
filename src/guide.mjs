// The guidelines, readable from any project: `worklane guide <topic>`.
import { readdirSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { Refused } from "./project.mjs";

const DIR = join(dirname(fileURLToPath(import.meta.url)), "..", "guides");
export const topics = () => readdirSync(DIR).filter((f) => f.endsWith(".md")).map((f) => f.slice(0, -3)).sort();
export const read = (topic) => readFileSync(join(DIR, `${topic}.md`), "utf8").trimEnd();

export function guide(topic) {
  if (!topic) {
    const title = (t) => read(t).split("\n")[0].replace(/^# /, "");
    return topics().map((t) => `  ${t.padEnd(18)} ${title(t)}`).join("\n");
  }
  if (!topics().includes(topic)) throw new Refused(`No guide "${topic}": there are ${topics().join(", ")}.`);
  return read(topic);
}
