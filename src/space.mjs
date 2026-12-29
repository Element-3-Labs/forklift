// When the disk runs low, the person is asked before anything is removed: first what this project can make again,
// then what the tools of the whole computer can download or build again. Nothing else is ever proposed.
import { execFile, execFileSync } from "node:child_process";
import { existsSync, lstatSync, readdirSync, realpathSync, rmSync, statfsSync, statSync } from "node:fs";
import { homedir } from "node:os";
import { basename, dirname, join } from "node:path";
import { empty, emptyIn, freeLanes, laneFolder } from "./lanes.mjs";
import { notify } from "./notify.mjs";
import { DEPENDENCIES } from "./presets.mjs";
import { readJson, Refused, writeJson } from "./project.mjs";
import { running } from "./progress.mjs";

const HOUR = 3600_000;
const OLD = 7 * 24 * HOUR;

export const freeGb = (p) => {
  const s = statfsSync(p.root);
  return (s.bavail * s.bsize) / 1024 ** 3;
};
const low = (p) => freeGb(p) < p.settings.keepFree;

/** Downloads and builds that tools keep for every project. `used`: the commands that would miss them half-way. */
const caches = () => {
  const mac = process.platform === "darwin";
  const cache = (name, linux = name) => (mac ? `Library/Caches/${name}` : `.cache/${linux}`);
  return [
    { name: "npm", what: "packages that npm downloaded", at: [".npm/_cacache"], used: /\bnpm(-cli\.js)? +(ci|i|install|add|update)\b/ },
    // Only the tool knows which packages no project uses.
    { name: "pnpm", what: "packages that no project uses any more, a part of this", at: [mac ? "Library/pnpm/store" : ".local/share/pnpm/store"], run: ["pnpm", "store", "prune"], used: /\bpnpm(\.c?js)? +(ci|i|install|add|update)\b/ },
    { name: "yarn", what: "packages that yarn downloaded", at: [cache("Yarn", "yarn")], used: /\byarn(\.js)?( +(install|add|up))?\s*$/ },
    { name: "bun", what: "packages that bun downloaded", at: [".bun/install/cache"], used: /\bbun +(i|install|add|update)\b/ },
    { name: "pip", what: "packages that pip downloaded", at: [cache("pip")], used: /\bpip3? +(install|download|wheel)\b/ },
    { name: "uv", what: "packages that uv no longer needs, a part of this", at: [".cache/uv"], run: ["uv", "cache", "prune"], used: /\buv +(sync|add|run|pip|lock)\b/ },
    { name: "composer", what: "packages that composer downloaded", at: [cache("composer")], used: /\bcomposer(\.phar)? +(install|update|require)\b/ },
    { name: "cargo", what: "crates that cargo downloaded", at: [".cargo/registry/cache"], used: /\bcargo(-\w+)?( |$)/ },
    { name: "go", what: "what go compiled", at: [cache("go-build")], used: /\bgo +(build|test|run|vet|install)\b/ },
    { name: "homebrew", what: "files that Homebrew downloaded", at: [cache("Homebrew")], used: /\bbrew(\.sh|\.rb)? +(install|upgrade|update|reinstall|fetch)\b/ },
    ...(mac ? [{ name: "xcode", what: "builds of Xcode", at: ["Library/Developer/Xcode/DerivedData"], used: /\bxcodebuild\b|Xcode\.app\/Contents\/MacOS\/Xcode/ }] : []),
  ].map((c) => ({ ...c, at: c.at.map((a) => join(homedir(), a)) }));
};

const inside = (dir) => (existsSync(dir) ? readdirSync(dir).map((n) => join(dir, n)) : []);
const folder = (dir) => existsSync(dir) && lstatSync(dir).isDirectory();

/** Results of other projects that nobody used for a week. */
const oldResults = (p) =>
  inside(dirname(p.cache)).filter((d) => d !== p.cache && folder(d))
    .flatMap((d) => inside(join(d, "results")).filter(folder)).flatMap(inside)
    .filter((d) => folder(d) && Date.now() - statSync(d).mtimeMs > OLD);

/** What can be made again: `{ name, what, where, paths, clean }`. `clean` returns why it did nothing, if so. */
function items(p) {
  const { warm, tasks } = p.settings;
  const remove = (paths) => {
    for (const d of paths) rmSync(d, { recursive: true, force: true });
  };
  const builds = [...new Set([...warm, ...Object.values(tasks).flatMap((t) => t.outputs ?? [])])].filter((w) => !DEPENDENCIES.includes(w));
  const all = [
    { name: "worktrees", where: "project", what: "builds of the worktrees that nobody uses", paths: () => freeLanes(p).flatMap((n) => emptyIn(realpathSync(laneFolder(p, n)), warm, { look: true })), clean: () => void empty(p, () => false) },
    { name: "results", where: "project", what: "results that forklift kept", paths: () => [p.cache], clean: () => (running(p).length > 0 ? "something runs in this project" : remove([p.cache])) },
    { name: "main", where: "project", what: "builds of the main checkout; what runs from them has to be started again", paths: () => emptyIn(p.root, builds, { look: true }), clean: () => (running(p).some((r) => r.at === p.root) ? "something runs there" : void emptyIn(p.root, builds)) },
    { name: "forklift", where: "disk", what: "results of other projects, not used for a week", paths: () => oldResults(p), clean: () => remove(oldResults(p)) },
    ...caches().map((c) => ({
      name: c.name, where: "disk", what: c.what, paths: () => c.at.filter(folder),
      clean() {
        const commands = execFileSync("ps", ["-axww", "-o", "command="], { encoding: "utf8", maxBuffer: 1 << 26 }).split("\n");
        if (commands.some((l) => c.used.test(l))) return `${c.name} is at work`;
        if (!c.run) return remove(c.at.filter(folder));
        try {
          execFileSync(c.run[0], c.run.slice(1), { cwd: homedir(), stdio: ["ignore", "ignore", "pipe"] });
        } catch (e) {
          return `"${c.run.join(" ")}" failed: ${String(e.stderr || e.message).trim().split("\n")[0]}`;
        }
      },
    })),
  ];
  return all;
}

/** GB on the disk of all `paths`, or null when it takes too long to know. */
async function size(paths) {
  const top = paths.filter((d) => !paths.some((o) => d.startsWith(`${o}/`)));
  let kb = 0;
  for (let i = 0; i < top.length; i += 200) {
    // du says what it could read, and fails for the rest.
    const out = await new Promise((r) => execFile("du", ["-sk", ...top.slice(i, i + 200)], { timeout: 45_000, maxBuffer: 1 << 26 }, (e, o) => r(e?.killed ? null : o)));
    if (out === null) return null;
    kb += out.split("\n").reduce((n, l) => n + (Number.parseInt(l, 10) || 0), 0);
  }
  return kb / 1024 ** 2;
}

/** The list to show to the person. */
export async function space(p) {
  const found = (await Promise.all(items(p).map(async (i) => {
    const paths = i.paths().filter(existsSync);
    return { ...i, gb: paths.length > 0 ? await size(paths) : 0 };
  }))).filter((i) => i.gb === null || i.gb >= 0.05).sort((a, b) => (b.gb ?? 1e9) - (a.gb ?? 1e9));
  const list = (where) => found.filter((i) => i.where === where)
    .map((i) => `  ${i.name.padEnd(10)} ${(i.gb === null ? "large" : `${i.gb.toFixed(1)} GB`).padStart(8)}  ${i.what}`).join("\n") || "  nothing worth it";
  return [
    `${Math.round(freeGb(p))} GB free${low(p) ? `, under the ${p.settings.keepFree} GB to keep` : ""}. All of this can be made or downloaded again; copies may share their space, so less may come free.`,
    "", `1. In ${basename(p.root)}`, list("project"), "", "2. On the whole disk", list("disk"), "",
    "Ask the person which to remove, the project first, and the disk only if that isn't enough. Then: forklift clean <name>...",
    "If they would rather not: forklift space --later (not asked again for a day)",
  ].join("\n");
}

/** Removes what the person chose. */
export function cleanItems(p, names) {
  const all = items(p);
  const wrong = names.find((n) => !all.some((i) => i.name === n));
  if (wrong) throw new Refused(`Nothing is called "${wrong}": there are ${all.map((i) => i.name).join(", ")} (forklift space).`);
  const said = names.map((n) => {
    const why = all.find((i) => i.name === n).clean();
    return why ? `Kept ${n}: ${why}.` : `Emptied ${n}.`;
  });
  const project = names.every((n) => all.find((i) => i.name === n).where === "project");
  said.push(`${Math.round(freeGb(p))} GB free.${low(p) ? ` Still under ${p.settings.keepFree}: ${project ? "ask the person about the rest, also on the whole disk (forklift space)." : "the rest is for the person to look at."}` : ""}`);
  return said.join("\n");
}

const asked = (p) => join(p.state, "space.json");
export const later = (p) => writeJson(asked(p), { until: Date.now() + 24 * HOUR });

/** Has the person asked when the disk runs low: by whoever ran this command, once an hour for all of them. */
export function askForSpace(p) {
  if (process.env.CI || !low(p) || Date.now() < (readJson(asked(p))?.until ?? 0)) return;
  writeJson(asked(p), { until: Date.now() + HOUR });
  notify(p, "low", `The disk is running low: ${Math.round(freeGb(p))} GB free. An agent will ask what to clean`);
  console.error(`\nThe disk is running low: ${Math.round(freeGb(p))} GB free, under ${p.settings.keepFree}. Ask the person whether to free some. Show them what \`forklift space\`
lists: what this project can make again first, then the whole disk. Remove only what they choose, with \`forklift clean <name>...\`.
If they would rather not: \`forklift space --later\`.`);
}
