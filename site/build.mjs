// Makes site/dist: the files of site/src as they are, and /docs from DOCUMENTATION.md, the only documentation: a page for
// each of its sections, in the groups of its own table of contents. /changelog comes from CHANGELOG.md.
import { cpSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { Marked } from "marked";

const here = dirname(fileURLToPath(import.meta.url));
export const DIST = join(here, "dist");

const escape = (t) => t.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;").replaceAll('"', "&quot;");
/** The anchor of a title: the rule that DOCUMENTATION.md's own links follow (test/guide.test.mjs). */
const anchor = (title) => title.toLowerCase().replace(/[^\p{L}\p{N}_ -]/gu, "").replaceAll(" ", "-");
const TABLE = /^## Contents\n\n((?:\|.*\n)+)\n/m;

/** DOCUMENTATION.md without its logo, its own table of contents and the marks of the guides. */
const plain = (source) =>
  source
    .replace(/^<h1[\s\S]*?<\/h1>\n/, "")
    .replace(TABLE, "")
    .replace(/^<!-- guide: [\w-]+ -->\n/gm, "");

/**
 * DOCUMENTATION.md as pages: `{ groups: [{ name, pages }], pages }`. A page is `{ path, title, label, parts, text }`: `label` is
 * its short name in the menu, `parts` are its `{ id, title, small }`: the `small` ones only show in a search. The first page is what comes before the sections.
 */
export function docs(source) {
  const pages = [];
  const first = { path: "/docs/", title: "Documentation", label: "Overview", id: "", parts: [], lines: [] };
  let page = first;
  let topic = null;
  let code = false;
  for (const line of source.replace(/^<h1[\s\S]*?<\/h1>\n/, "").replace(TABLE, "").split("\n")) {
    const mark = !code && /^<!-- guide: ([\w-]+) -->$/.exec(line);
    if (mark) {
      topic = mark[1];
      continue;
    }
    if (/^ *```/.test(line)) code = !code;
    const title = !code && /^(#{2,4}) (.+)$/.exec(line);
    if (title?.[1] === "##") {
      const id = anchor(title[2]);
      // The name that `forklift guide` has for it, when it has one.
      page = { path: `/docs/${topic ?? id}/`, title: title[2], label: title[2], id, parts: [], lines: [] };
      pages.push(page);
      topic = null;
      continue;
    }
    if (title) page.parts.push({ id: anchor(title[2]), title: title[2].replaceAll("`", ""), small: title[1] === "####" });
    page.lines.push(line);
  }

  const groups = [{ name: null, pages: [first] }];
  for (const [, name, links] of source.match(TABLE)[1].matchAll(/^\| (.+?) \| (.+) \|$/gm)) {
    const listed = [...links.matchAll(/\[([^\]]+)\]\(#([^)]+)\)/g)].flatMap(([, label, id]) => {
      const p = pages.find((o) => o.id === id);
      return p ? [Object.assign(p, { label })] : [];
    });
    if (listed.length > 0) groups.push({ name, pages: listed });
  }
  const all = groups.flatMap((g) => g.pages);
  const missing = pages.filter((p) => !all.includes(p));
  if (missing.length > 0) throw new Error(`Not in DOCUMENTATION.md's table of contents: ${missing.map((p) => p.title).join(", ")}`);

  // A link to a section of DOCUMENTATION.md goes to the page that holds it.
  const places = new Map(all.flatMap((p) => [[p.id, p.path], ...p.parts.map((s) => [s.id, `${p.path}#${s.id}`])]));
  const marked = new Marked({
    renderer: {
      // The title of a section is the page's: what is below goes up by one.
      heading({ tokens, depth, text }) {
        const id = anchor(text);
        return `<h${depth - 1} id="${id}"><a href="#${id}">${this.parser.parseInline(tokens)}</a></h${depth - 1}>\n`;
      },
      link({ href, tokens }) {
        const to = href.startsWith("#") ? places.get(href.slice(1)) : href;
        if (!to) throw new Error(`No section for the link ${href}`);
        return `<a href="${escape(to)}">${this.parser.parseInline(tokens)}</a>`;
      },
      // A short command stays in one piece: it would break at its dashes.
      codespan({ text }) {
        return `<code${text.length <= 24 ? ' class="short"' : ""}>${escape(text)}</code>`;
      },
      code({ text }) {
        return `<div class="copy"><pre tabindex="0"><code>${escape(text)}</code></pre></div>\n`;
      },
    },
  });
  for (const p of all) {
    p.text = marked
      .parse(p.lines.join("\n"))
      // Wide tables scroll by themselves, not the page.
      .replaceAll("<table>", '<div class="table" tabindex="0"><table>')
      .replaceAll("</table>", "</table></div>");
  }
  return { groups, pages: all };
}

/** CHANGELOG.md as a page: `{ versions, text }`, each version with an anchor (`#v1.2.0`). */
export function changelog(source) {
  const versions = [];
  const marked = new Marked({
    renderer: {
      heading({ tokens, depth, text }) {
        const inside = this.parser.parseInline(tokens);
        if (depth !== 2) return `<h${depth}>${inside}</h${depth}>\n`;
        const [, version, date] = /^(\d+\.\d+\.\d+) \((\d{4}-\d\d-\d\d)\)$/.exec(text) ?? [];
        if (!version) throw new Error(`CHANGELOG.md: "## ${text}" is not "## 1.2.0 (2026-12-30)"`);
        versions.push(version);
        return `<h2 id="v${version}"><a href="#v${version}">${version}</a> <time datetime="${date}">${date}</time></h2>\n`;
      },
      codespan: ({ text }) => `<code${text.length <= 24 ? ' class="short"' : ""}>${escape(text)}</code>`,
    },
  });
  const text = marked.parse(source.replace(/^# .+\n/, ""));
  return { versions, text };
}

const parts = (p) => (p.parts.length > 0 ? `<ul>${p.parts.map((s) => `<li${s.small ? ' class="small"' : ""}><a href="${p.path}#${s.id}">${escape(s.title)}</a></li>`).join("")}</ul>` : "");

/** The menu as it is on the page `now`. The parts of the other pages are there for the search only. */
const menu = (groups, now) =>
  groups
    .map(({ name, pages }) => {
      const list = pages.map((p) => `<li${p === now ? ' class="now"' : ""}><a href="${p.path}"${p === now ? ' aria-current="page"' : ""}>${escape(p.label)}</a>${parts(p)}</li>`).join("\n");
      return `<div class="group">${name ? `<p>${escape(name)}</p>\n` : ""}<ul>\n${list}\n</ul></div>`;
    })
    .join("\n");

/** The first sentences of a page, for those that show links to it. */
const about = (p) => {
  const text = p.text.match(/<p>([\s\S]*?)<\/p>/)?.[1].replace(/<[^>]+>/g, "").replace(/\s+/g, " ") ?? "";
  return text.length <= 155 ? text : `${text.slice(0, 155).replace(/ \S*$/, "")}...`;
};

/** Makes the site in the folder `to`. */
export function build(to = DIST) {
  rmSync(to, { recursive: true, force: true });
  cpSync(join(here, "src"), to, { recursive: true });
  const source = readFileSync(join(here, "../DOCUMENTATION.md"), "utf8");
  // For the agents that look for it: the documentation as text.
  writeFileSync(join(to, "llms.txt"), `# forklift\n\n${plain(source).trim()}\n`);

  const { version } = JSON.parse(readFileSync(join(here, "../package.json"), "utf8"));
  for (const f of readdirSync(to).filter((f) => f.endsWith(".html"))) writeFileSync(join(to, f), readFileSync(join(to, f), "utf8").replaceAll("{{version}}", version));
  const template = readFileSync(join(to, "docs.html"), "utf8");
  rmSync(join(to, "docs.html"));
  const { groups, pages } = docs(source);
  pages.forEach((p, i) => {
    const [before, after] = [pages[i - 1], pages[i + 1]];
    const values = {
      title: i === 0 ? "forklift documentation" : `${escape(p.title)}, forklift documentation`,
      name: escape(p.title),
      label: escape(p.label),
      about: about(p).replaceAll('"', "&quot;"),
      path: p.path,
      menu: menu(groups, p),
      text: p.text,
      before: before ? `<a rel="prev" href="${before.path}"><span>Previous</span>${escape(before.label)}</a>` : "",
      after: after ? `<a rel="next" href="${after.path}"><span>Next</span>${escape(after.label)}</a>` : "",
    };
    mkdirSync(join(to, p.path), { recursive: true });
    writeFileSync(join(to, p.path, "index.html"), template.replace(/\{\{(\w+)\}\}/g, (_, k) => values[k]));
  });
  const log = join(to, "changelog.html");
  const { text } = changelog(readFileSync(join(here, "../CHANGELOG.md"), "utf8"));
  mkdirSync(join(to, "changelog"));
  writeFileSync(join(to, "changelog/index.html"), readFileSync(log, "utf8").replace("{{text}}", () => text));
  rmSync(log);
  const site = "https://forklift.element3labs.com";
  writeFileSync(join(to, "sitemap.xml"), `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${["/", "/changelog/", ...pages.map((p) => p.path)].map((p) => `<url><loc>${site}${p}</loc></url>`).join("\n")}\n</urlset>\n`);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) build();
