import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, readlinkSync, rmSync, statSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { after, test } from "node:test";
import { fileURLToPath } from "node:url";
import { build, changelog, docs } from "./build.mjs";

const here = dirname(fileURLToPath(import.meta.url));
// Its own folder: a demo that runs rebuilds the other one at any time.
const DIST = mkdtempSync(join(tmpdir(), "forklift-site-"));
after(() => rmSync(DIST, { recursive: true, force: true }));
build(DIST);
const files = readdirSync(DIST, { recursive: true }).filter((f) => statSync(join(DIST, f)).isFile());
const read = (f) => readFileSync(join(DIST, f), "utf8");
const pages = files.filter((f) => f.endsWith(".html"));
const attributes = (html, name) => [...html.matchAll(new RegExp(`\\s${name}="([^"]+)"`, "g"))].map((m) => m[1]);

test("every link inside the site goes to a file and an anchor that exist", () => {
  assert.ok(pages.length > 20);
  for (const page of pages) {
    const ids = attributes(read(page), "id");
    assert.equal(new Set(ids).size, ids.length, `${page} has an id twice`);
    for (const to of new Set([...attributes(read(page), "href"), ...attributes(read(page), "src"), ...attributes(read(page), "srcset")])) {
      if (/^https:/.test(to)) continue;
      const [path, anchor] = to.split("#");
      const file = path === "" ? page : join(path.slice(1), path.endsWith("/") ? "index.html" : "");
      assert.ok(existsSync(join(DIST, file)), `${page}: ${to}`);
      if (anchor) assert.ok(attributes(read(file), "id").includes(anchor), `${page}: ${to}`);
    }
  }
});

test("the README leads to pages of the site that exist", () => {
  const links = [...readFileSync(join(here, "../README.md"), "utf8").matchAll(/https:\/\/forklift\.element3labs\.com\/([\w/-]*)/g)].map((m) => m[1]);
  assert.ok(links.length >= 5);
  for (const to of links) assert.ok(existsSync(join(DIST, to, to === "install" ? "" : "index.html")), to);
});

test("every command shown is one of the tool, with its options", () => {
  const help = spawnSync(process.execPath, [join(here, "../bin/forklift.mjs"), "help"], { encoding: "utf8" }).stdout;
  const shown = [...read("index.html").matchAll(/<code>([^<]*)<\/code>/g)].flatMap((m) => m[1].split("\n")).filter((l) => l.startsWith("forklift "));
  assert.ok(shown.length >= 11);
  for (const line of shown) {
    const [, command, ...rest] = line.split(" -- ")[0].split(" ");
    assert.match(help, new RegExp(`^ {2}${command}\\b`, "m"), line);
    for (const option of rest.filter((w) => w.startsWith("--"))) assert.ok(help.includes(option.split("=")[0]), line);
  }
});

test("the documentation is whole, a page for each section", () => {
  const source = readFileSync(join(here, "../DOCUMENTATION.md"), "utf8");
  const { groups, pages: all } = docs(source);
  const titles = source.replace(/^```[\s\S]*?^```$/gm, "").match(/^#{2,4} .+$/gm).filter((t) => t !== "## Contents");
  assert.equal(all.length, titles.filter((t) => t.startsWith("## ")).length + 1);
  assert.equal(all.reduce((n, p) => n + [...p.text.matchAll(/<h[23] /g)].length, 0), titles.filter((t) => !t.startsWith("## ")).length);
  assert.equal(all.reduce((n, p) => n + p.text.split("<pre ").length - 1, 0), source.match(/^ *```/gm).length / 2);
  assert.equal(new Set(all.map((p) => p.path)).size, all.length);
  assert.deepEqual(groups.flatMap((g) => g.pages), all);
  for (const p of all) assert.doesNotMatch(p.text, /<!-- |<img/, p.title);
});

test("the changelog has the version of package.json first, and shows every version once", () => {
  const root = (f) => readFileSync(join(here, "..", f), "utf8");
  const { versions } = changelog(root("CHANGELOG.md"));
  assert.equal(versions[0], JSON.parse(root("package.json")).version, "write in CHANGELOG.md what this version changes");
  assert.deepEqual(attributes(read("changelog/index.html"), "id").filter((id) => id.startsWith("v")), versions.map((v) => `v${v}`));
  assert.throws(() => changelog("## Next\n"), /is not "## 1\.2\.0/);
});

test("every page shows the version of package.json, and leads to what it changed", () => {
  const { version } = JSON.parse(readFileSync(join(here, "../package.json"), "utf8"));
  for (const page of pages) {
    assert.ok(read(page).includes(`href="/changelog/#v${version}"`), page);
    assert.doesNotMatch(read(page), /\{\{\w+\}\}/, page);
  }
});

test("on each page the menu shows that page alone as the current one, with its parts", () => {
  for (const p of docs(readFileSync(join(here, "../DOCUMENTATION.md"), "utf8")).pages) {
    const html = read(join(p.path.slice(1), "index.html"));
    assert.deepEqual([...html.matchAll(/<a href="([^"]+)" aria-current="page"/g)].map((m) => m[1]), [p.path]);
    for (const s of p.parts) assert.ok(html.includes(`id="${s.id}"`), `${p.path}#${s.id}`);
  }
});

test("one command installs forklift, brings it up to date, and leaves alone what it did not make", () => {
  const home = mkdtempSync(join(tmpdir(), "forklift-install-"));
  const source = join(home, "source");
  const git = (...args) => execFileSync("git", ["-C", source, "-c", "user.name=x", "-c", "user.email=x@x", "-c", "commit.gpgsign=false", ...args], { encoding: "utf8" });
  const install = (env = {}) => spawnSync("sh", { input: read("install"), encoding: "utf8", env: { PATH: process.env.PATH, HOME: home, FORKLIFT_REPOSITORY: source, ...env } });
  try {
    mkdirSync(join(source, "bin"), { recursive: true });
    const publish = (text) => {
      writeFileSync(join(source, "bin/forklift.mjs"), `#!/usr/bin/env node\nconsole.log("${text}");\n`, { mode: 0o755 });
      git("add", ".");
      git("commit", "-qm", text);
    };
    execFileSync("git", ["init", "-q", source]);
    publish("first");
    const command = join(home, ".local/bin/forklift");
    const says = () => execFileSync(command, { encoding: "utf8" }).trim();

    const one = install();
    assert.equal(one.status, 0, one.stderr);
    assert.match(one.stdout, /not in your PATH/);
    assert.equal(says(), "first");
    assert.ok(!existsSync(join(home, ".claude")), "no skill where Claude Code is not used");

    publish("second");
    mkdirSync(join(home, ".claude"));
    assert.equal(install().status, 0);
    assert.equal(says(), "second");
    assert.ok(existsSync(join(home, ".claude/skills/forklift/bin/forklift.mjs")));

    rmSync(command);
    symlinkSync("/elsewhere", command);
    const refused = install({ FORKLIFT_HOME: join(home, "other") });
    assert.equal(refused.status, 1);
    assert.match(refused.stderr, /already leads to \/elsewhere/);
    assert.equal(readlinkSync(command), "/elsewhere");
    assert.ok(!existsSync(join(home, "other")), "nothing was written");
  } finally {
    rmSync(home, { recursive: true, force: true });
  }
});

test("nothing is loaded from elsewhere, and the first page stays light", () => {
  for (const f of files.filter((f) => /\.(html|css|js)$/.test(f))) {
    const loaded = [...attributes(read(f), "src"), ...attributes(read(f), "srcset"), ...[...read(f).matchAll(/url\(([^)]+)\)|<link rel="(?:icon|preload|stylesheet)" href="([^"]+)"/g)].map((m) => m[1] ?? m[2])];
    for (const url of loaded) assert.match(url, /^[/#]/, `${f}: ${url}`);
  }
  const size = ["index.html", "style.css", "visuals.js", "copy.js", "jetbrains-mono.woff2", "ibm-plex-sans.woff2", "logo.webp", "icon.png"].reduce((n, f) => n + statSync(join(DIST, f)).size, 0);
  assert.ok(size < 200_000, `${size} bytes`);
});
