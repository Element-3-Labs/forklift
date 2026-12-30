import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { build, DIST, docs } from "./build.mjs";

const here = dirname(fileURLToPath(import.meta.url));
build();
const files = readdirSync(DIST, { recursive: true }).filter((f) => statSync(join(DIST, f)).isFile());
const read = (f) => readFileSync(join(DIST, f), "utf8");
const pages = files.filter((f) => f.endsWith(".html"));
const attributes = (html, name) => [...html.matchAll(new RegExp(`\\s${name}="([^"]+)"`, "g"))].map((m) => m[1]);

test("every link inside the site goes to a file and an anchor that exist", () => {
  assert.equal(pages.length, 3);
  for (const page of pages) {
    const ids = attributes(read(page), "id");
    assert.equal(new Set(ids).size, ids.length, `${page} has an id twice`);
    for (const to of [...attributes(read(page), "href"), ...attributes(read(page), "src"), ...attributes(read(page), "srcset")]) {
      if (/^https:/.test(to)) continue;
      const [path, anchor] = to.split("#");
      const file = path === "" ? page : join(path.slice(1), path.endsWith("/") ? "index.html" : "");
      assert.ok(existsSync(join(DIST, file)), `${page}: ${to}`);
      if (anchor) assert.ok(attributes(read(file), "id").includes(anchor), `${page}: ${to}`);
    }
  }
});

test("every command shown is one of the tool, with its options", () => {
  const help = spawnSync(process.execPath, [join(here, "../bin/forklift.mjs"), "help"], { encoding: "utf8" }).stdout;
  const shown = [...read("index.html").matchAll(/<code>([^<]*)<\/code>/g)].flatMap((m) => m[1].split("\n")).filter((l) => l.startsWith("forklift "));
  assert.ok(shown.length >= 12);
  for (const line of shown) {
    const [, command, ...rest] = line.split(" -- ")[0].split(" ");
    assert.match(help, new RegExp(`^ {2}${command}\\b`, "m"), line);
    for (const option of rest.filter((w) => w.startsWith("--"))) assert.ok(help.includes(option.split("=")[0]), line);
  }
});

test("the documentation holds the whole README", () => {
  const readme = readFileSync(join(here, "../README.md"), "utf8");
  const { body, contents } = docs(readme);
  const titles = readme.replace(/^```[\s\S]*?^```$/gm, "").match(/^#{2,4} .+$/gm).filter((t) => t !== "## Contents");
  assert.equal([...body.matchAll(/<h[2-4] /g)].length, titles.length);
  assert.equal([...contents.matchAll(/<li>/g)].length, titles.filter((t) => t.startsWith("## ")).length);
  assert.doesNotMatch(body, /<!-- |<img/);
});

test("nothing is loaded from elsewhere, and the first page stays light", () => {
  for (const f of files.filter((f) => /\.(html|css|js)$/.test(f))) {
    const loaded = [...attributes(read(f), "src"), ...attributes(read(f), "srcset"), ...[...read(f).matchAll(/url\(([^)]+)\)|<link rel="(?:icon|preload|stylesheet)" href="([^"]+)"/g)].map((m) => m[1] ?? m[2])];
    for (const url of loaded) assert.match(url, /^[/#]/, `${f}: ${url}`);
  }
  const size = ["index.html", "style.css", "visuals.js", "jetbrains-mono.woff2", "ibm-plex-sans.woff2", "logo.webp", "icon.png"].reduce((n, f) => n + statSync(join(DIST, f)).size, 0);
  assert.ok(size < 200_000, `${size} bytes`);
});
