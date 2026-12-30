// Makes site/dist: the files of site/src as they are, and /docs from the README, the only documentation.
import { cpSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { Marked } from "marked";

const here = dirname(fileURLToPath(import.meta.url));
export const DIST = join(here, "dist");

const escape = (t) => t.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;").replaceAll('"', "&quot;");
/** The anchor of a title: the rule that the README's own links follow (test/guide.test.mjs). */
const anchor = (title) => title.toLowerCase().replace(/[^\p{L}\p{N}_ -]/gu, "").replaceAll(" ", "-");

/** The README without its logo, its own table of contents and the marks of the guides. */
const plain = (readme) =>
  readme
    .replace(/^<h1[\s\S]*?<\/h1>\n/, "")
    .replace(/^## Contents\n[\s\S]*?(?=^## )/m, "")
    .replace(/^<!-- guide: [\w-]+ -->\n/gm, "");

/** The README as a page: `{ body, contents }`. */
export function docs(readme) {
  const text = plain(readme);
  const titles = [];
  const marked = new Marked({
    renderer: {
      heading({ tokens, depth, text: title }) {
        const id = anchor(title);
        const html = this.parser.parseInline(tokens);
        if (depth === 2) titles.push({ id, html });
        return `<h${depth} id="${id}"><a href="#${id}">${html}</a></h${depth}>\n`;
      },
      code({ text: code }) {
        return `<pre tabindex="0"><code>${escape(code)}</code></pre>\n`;
      },
    },
  });
  // Wide tables scroll by themselves, not the page.
  const body = marked.parse(text).replaceAll("<table>", '<div class="table" tabindex="0"><table>').replaceAll("</table>", "</table></div>");
  return { body, contents: titles.map((t) => `<li><a href="#${t.id}">${t.html}</a></li>`).join("\n") };
}

export function build() {
  rmSync(DIST, { recursive: true, force: true });
  cpSync(join(here, "src"), DIST, { recursive: true });
  const page = join(DIST, "docs.html");
  const readme = readFileSync(join(here, "../README.md"), "utf8");
  // For the agents that look for it: the documentation as text.
  writeFileSync(join(DIST, "llms.txt"), `# forklift\n\n${plain(readme).trim()}\n`);
  const { body, contents } = docs(readme);
  const html = readFileSync(page, "utf8").replaceAll("<!-- contents -->", () => contents).replace("<!-- body -->", () => body);
  rmSync(page);
  mkdirSync(join(DIST, "docs"));
  writeFileSync(join(DIST, "docs/index.html"), html);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) build();
