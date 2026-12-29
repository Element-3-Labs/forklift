// A new worktree starts with what another one compiled, so that only what differs is left to build. The
// files are clones: on APFS, btrfs and XFS they take no space until they change.
//
// Build tools compare dates, not contents, to decide what is up to date. So after the copy:
//   - a source file with the same content as the other worktree's gets its date: as up to date here as it
//     is there, never more;
//   - any other file is dated now, whatever its date was: what uses it is built again;
//   - what holds the path of the other worktree isn't kept.
// Everything comes from one worktree: the libraries of two were compiled against different copies of what
// they use, and don't fit together.
import { execFile, execFileSync } from "node:child_process";
import { existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, statSync, utimesSync } from "node:fs";
import { cpus } from "node:os";
import { dirname, join } from "node:path";
import { promisify } from "node:util";
import { BUILDS } from "./presets.mjs";
import { git } from "./project.mjs";

const run = promisify(execFile);

/** Whether a program has one of the build's locks open: half-written files must not be copied. */
function building(files) {
  const locks = files.filter(existsSync);
  if (locks.length === 0) return false;
  try {
    return execFileSync("lsof", ["-t", ...locks], { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }).trim() !== "";
  } catch (e) {
    return e.code === "ENOENT" || String(e.stdout ?? "").trim() !== ""; // lsof exits 1 when nobody has one open
  }
}

/** The files under `at`, without those of the build. */
function sources(root, at, skip) {
  const out = [];
  const walk = (dir) => {
    if (!existsSync(join(root, dir))) return;
    for (const e of readdirSync(join(root, dir), { withFileTypes: true })) {
      const path = dir ? `${dir}/${e.name}` : e.name;
      if (e.isDirectory()) {
        if (path !== skip && ![".git", "node_modules"].includes(e.name)) walk(path);
      } else if (e.isFile()) out.push(path);
    }
  };
  walk(at);
  return out;
}

const same = (a, b) => existsSync(a) && existsSync(b) && statSync(a).size === statSync(b).size && readFileSync(a).equals(readFileSync(b));

/** Dates the sources of `root` for a build copied from `donor`. Returns how many differ. */
function alignDates(root, donor, files, at) {
  const alike = new Set();
  const now = new Date();
  for (const f of files) {
    const [ours, theirs] = [join(root, f), join(donor, f)];
    // The date is read after the content: an edit in between only makes the file look newer.
    const date = same(ours, theirs) ? statSync(theirs).mtime : now;
    utimesSync(ours, date, date);
    if (date !== now) alike.add(f);
  }
  // Some tools watch folders too: the same way, the deepest first.
  const depth = at ? at.split("/").length : 0;
  const dirs = new Set(files.flatMap((f) => f.split("/").slice(0, -1).map((_, i, all) => all.slice(0, i + 1).join("/")).slice(depth)));
  const different = files.filter((f) => !alike.has(f)).length;
  for (const d of [...dirs].sort((a, b) => b.split("/").length - a.split("/").length)) {
    const [ours, theirs] = [join(root, d), join(donor, d)];
    const names = readdirSync(ours).sort();
    const equal = existsSync(theirs) && names.join("/") === readdirSync(theirs).sort().join("/") && names.every((n) => alike.has(`${d}/${n}`));
    const date = equal ? statSync(theirs).mtime : now;
    utimesSync(ours, date, date);
    if (equal) alike.add(d);
  }
  return different;
}

/** Clones what is in the folder `from` into `to`, a few at a time. */
async function clone(from, to) {
  const flags = process.platform === "darwin" ? ["-cRp"] : ["-Rp", "--reflink=auto"];
  const names = readdirSync(from).map((n) => join(from, n));
  const next = async () => {
    while (names.length > 0) await run("cp", [...flags, ...names.splice(0, 10), to]);
  };
  await Promise.all(Array.from({ length: Math.min(8, cpus().length) }, next));
}

/** Starts one build of the worktree `root` from the closest of `others`. Returns what it did, or null. */
export async function reuse(root, { kind, at = "" }, others) {
  if (process.platform === "win32") return null;
  const b = BUILDS[kind];
  const base = at.replace(/\/+$/, "");
  const inside = (dir, path) => join(dir, base, path);
  if (existsSync(inside(root, b.copied))) return null;
  const skip = base ? `${base}/${b.folder}` : b.folder;
  const files = sources(root, base, skip);
  const locks = (dir) => b.locks.map((l) => inside(dir, l));
  const size = (dir) => readdirSync(inside(dir, b.copied)).reduce((n, d) => n + (statSync(join(inside(dir, b.copied), d)).isDirectory() ? readdirSync(join(inside(dir, b.copied), d)).length : 1), 0);
  const [donor] = others
    .filter((o) => existsSync(inside(o, b.copied)) && !b.not.some((n) => existsSync(inside(o, n))) && !building(locks(o)))
    // The closest first; as close, the one that built more.
    .map((o) => ({ o, alike: files.filter((f) => same(join(root, f), join(o, f))).length, size: size(o) }))
    .sort((x, y) => y.alike - x.alike || y.size - x.size)
    .map(({ o }) => o);
  if (!donor) return null;
  const start = Date.now();
  const part = join(root, skip, `.copy-${process.pid}`);
  mkdirSync(part, { recursive: true });
  try {
    await clone(inside(donor, b.copied), part);
    b.drop(part, donor);
    const different = alignDates(root, donor, files, base);
    if (building(locks(donor))) return null; // it may have changed what was being copied
    mkdirSync(dirname(inside(root, b.copied)), { recursive: true });
    renameSync(part, inside(root, b.copied));
    return { donor, different, files: files.length, seconds: Math.round((Date.now() - start) / 1000) };
  } catch (e) {
    // Only a head start: what isn't there is built.
    console.error(`Could not reuse the build of ${donor}: ${e.message.split("\n")[0]}`);
    return null;
  } finally {
    rmSync(part, { recursive: true, force: true });
  }
}

/** The same for every build of the project. */
export async function reuseBuilds(p, dir) {
  if (process.env.CI || process.env.CARGO_TARGET_DIR) return;
  const others = git(p.root, "worktree", "list", "--porcelain")
    .split("\n")
    .filter((l) => l.startsWith("worktree "))
    .map((l) => l.slice("worktree ".length))
    .filter((o) => o !== dir && existsSync(o));
  for (const b of p.settings.builds) {
    const r = await reuse(dir, b, others);
    if (r) console.error(`Build reused from ${r.donor} in ${r.seconds} s (${r.different} of ${r.files} files differ).`);
  }
}
