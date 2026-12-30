// `forklift export` and `forklift import`: what a project needs and git doesn't hold, in one encrypted file. What goes in is found
// by transfer.mjs, and the file is written and read by parcel.mjs.
import { execFileSync, spawn, spawnSync } from "node:child_process";
import { createHash, randomBytes, randomUUID } from "node:crypto";
import { chmodSync, closeSync, constants, copyFileSync, createReadStream, existsSync, lstatSync, mkdirSync, openSync, readFileSync, readlinkSync, realpathSync, rmSync, symlinkSync, utimesSync, writeFileSync, writeSync } from "node:fs";
import { homedir } from "node:os";
import { basename, dirname, isAbsolute, join, resolve } from "node:path";
import { readParcel, writeParcel } from "./parcel.mjs";
import { git, Refused, tryGit, worktrees } from "./project.mjs";
import { keep, REFS, workIn } from "./rescue.mjs";
import { asked, gather, mb, memoryOf } from "./transfer.mjs";

const TEMPORARY = "refs/forklift/transfer";
const quiet = { GIT_TERMINAL_PROMPT: "0", GIT_SSH_COMMAND: "ssh -o BatchMode=yes -o ConnectTimeout=10" };

/** What is typed for each question, never shown: nothing is echoed from before the first until after the last. */
function typed(...questions) {
  const { stdin, stderr } = process;
  return new Promise((resolve, reject) => {
    const answers = [];
    let text = "";
    const end = (how, value) => {
      stdin.off("data", read);
      stdin.setRawMode(false);
      stdin.pause();
      how(value);
    };
    const read = (part) => {
      for (const c of part) {
        if (c === "\u0003" || c === "\u0004") {
          stderr.write("\n");
          return end(reject, new Refused("Stopped."));
        }
        if (c === "\r" || c === "\n") {
          stderr.write("\n");
          answers.push(text);
          text = "";
          if (answers.length === questions.length) return end(resolve, answers);
          stderr.write(questions[answers.length]);
        } else text = c === "\u007f" ? [...text].slice(0, -1).join("") : text + c;
      }
    };
    stdin.setEncoding("utf8");
    stdin.setRawMode(true);
    stdin.on("data", read);
    stdin.resume();
    stderr.write(questions[0]);
  });
}
const terminal = () => process.stdin.isTTY && process.stderr.isTTY;
function fromFile(file) {
  if (!existsSync(file)) throw new Refused(`There is no ${file}.`);
  const text = readFileSync(file, "utf8").replace(/\r?\n$/, "");
  if (!text) throw new Refused(`${file} is empty.`);
  return text;
}

async function hashOf(entry) {
  if (lstatSync(entry.at).isSymbolicLink()) return createHash("sha256").digest("hex");
  const hash = createHash("sha256");
  for await (const part of createReadStream(entry.at)) hash.update(part);
  return hash.digest("hex");
}

/**
 * The work that is on no server, under names of its own: `{ refs, not, branches, there }`. `not`: commits that the server says it has, so
 * that the other computer has them too. Without an answer from it, everything goes along.
 */
function unpublished(p) {
  const remotes = git(p.root, "remote").split("\n").filter(Boolean);
  const there = new Set();
  let answered = remotes.length > 0;
  for (const r of remotes) {
    const said = spawnSync("git", ["ls-remote", "--heads", "--tags", r], { cwd: p.root, encoding: "utf8", timeout: 30_000, env: { ...process.env, ...quiet } });
    if (said.status !== 0) {
      if (r === "origin" || remotes.length === 1) answered = false;
      continue;
    }
    // The clone is made from one of them, `origin` first.
    if (r === "origin" || !remotes.includes("origin")) for (const l of said.stdout.split("\n").filter(Boolean)) there.add(l.split("\t")[0]);
  }
  const not = [...there].filter((c) => tryGit(p.root, "cat-file", "-e", `${c}^{commit}`) !== null);
  const branches = Object.fromEntries(git(p.root, "for-each-ref", "--format=%(refname:lstrip=2) %(objectname)", "refs/heads").split("\n").filter(Boolean).map((l) => l.split(" ")));
  const work = [];
  for (const { dir } of worktrees(p.root)) {
    if (!existsSync(dir)) continue;
    const w = workIn(dir, basename(dir), "Taken along by forklift export.");
    if (w) work.push(w);
  }
  for (const l of (tryGit(p.root, "stash", "list", "--format=%H") ?? "").split("\n").filter(Boolean)) work.push({ commit: l, name: "stash" });
  for (const l of git(p.root, "for-each-ref", "--format=%(objectname) %(refname:lstrip=3)", REFS).split("\n").filter(Boolean)) {
    const [commit, id] = l.split(" ");
    work.push({ commit, name: id.replace(/^\d{8}-\d{4}-/, "") });
  }
  return { branches, work, not, answered, remotes };
}

/** A bundle of git as a stream, or null when the server has everything. */
function bundle(p, { branches, work, not }) {
  const id = randomUUID();
  const refs = work.map((w, i) => [`${TEMPORARY}/${id}/${i}`, w.commit]);
  for (const [name, commit] of Object.entries(branches)) refs.push([`${TEMPORARY}/${id}/branch/${name}`, commit]);
  const wanted = refs.filter(([, commit]) => not.length === 0 || Number(execFileSync("git", ["rev-list", "--count", "--stdin"], { cwd: p.root, encoding: "utf8", input: [commit, ...not.map((c) => `^${c}`)].join("\n") })) > 0);
  if (wanted.length === 0) return null;
  for (const [ref, commit] of wanted) git(p.root, "update-ref", ref, commit);
  const clean = () => {
    for (const [ref] of wanted) tryGit(p.root, "update-ref", "-d", ref);
  };
  return {
    clean,
    async *content() {
      const c = spawn("git", ["bundle", "create", "-", "--stdin"], { cwd: p.root, stdio: ["pipe", "pipe", "pipe"] });
      let said = "";
      c.stderr.on("data", (d) => { said += d; });
      const ended = new Promise((r) => c.on("close", r));
      c.stdin.end(`${[...wanted.map(([ref]) => ref), ...not.map((o) => `^${o}`)].join("\n")}\n`);
      yield* c.stdout;
      if ((await ended) !== 0) throw new Refused(`git could not pack the work that is on no server: ${said.trim().split("\n").at(-1)}`);
    },
  };
}

const many = (n, what) => `${n} ${what}${n === 1 ? "" : "s"}`;

/** What the lists of files hold, by their first two folders. */
const summary = (files, depth = 1) => [...Map.groupBy(files, (f) => f.path.split("/").slice(0, f.path.startsWith("~/") ? depth + 1 : depth).join("/"))]
  .map(([name, all]) => `  ${name}${all.length > 1 || all[0].path !== name ? `/  ${many(all.length, "file")}` : ""}  ${mb(all.reduce((n, f) => n + f.size, 0))}`).join("\n");

const moved = (paths) => new Refused(`Files changed while they were exported: ${paths.slice(0, 10).join(", ")}. Stop what writes them, then export again.`);

/** Writes the file, reads it again, and compares. Returns what to say. */
export async function exportTo(p, target, { passwordFile } = {}) {
  const { own } = p.settings.transfer;
  if (own) throw new Refused(`This project does it with a command of its own ("own" in "transfer" of forklift.json): ${own}`);
  const day = new Date().toISOString().slice(0, 10);
  const file = resolve(target ?? join(homedir(), `${basename(p.root)}-${day}.forklift`));
  if (existsSync(file)) throw new Refused(`${file} exists already: name another file.`);
  if (!existsSync(dirname(file))) throw new Refused(`There is no folder ${dirname(file)}.`);
  const folder = realpathSync(dirname(file));
  for (const { dir } of [{ dir: p.root }, ...worktrees(p.root)]) if (`${folder}/`.startsWith(`${dir}/`)) throw new Refused("Not in the project: a file with its keys could end up in git. Name one outside.");
  const g = gather(p);
  if (g.asks.length > 0) throw new Refused(`Nothing is exported yet: it isn't decided what to do with these. Ask the person about those that you can't tell, and write it in "transfer" of forklift.json (forklift guide transfer).\n\n${asked(g.asks)}`);

  const secret = `${file}.password`;
  let password;
  let made = false;
  if (passwordFile) password = fromFile(passwordFile);
  else if (terminal()) {
    let again;
    [password, again] = await typed("A password for the file (it can't be opened without): ", "Again: ");
    if (password.length < 8) throw new Refused("At least 8 characters.");
    if (again !== password) throw new Refused("These were not the same.");
  } else {
    if (existsSync(secret)) throw new Refused(`${secret} exists already: name another file.`);
    password = randomBytes(18).toString("base64url").match(/.{1,6}/g).join("-");
    made = true;
  }

  const packed = [...g.files.map((f) => ({ ...f, kind: "project" })), ...g.home.map((f) => ({ ...f, kind: "home" })), ...g.memory.map((f) => ({ ...f, kind: "memory" }))];
  const work = unpublished(p);
  const pack = bundle(p, work);
  const about = { kind: "about", project: basename(p.root), root: p.root, home: homedir(), at: new Date().toISOString(), branches: work.branches, branch: git(p.root, "branch", "--show-current"), work: work.work.map((w) => w.name) };
  async function* entries() {
    yield { about };
    if (pack) yield { about: { kind: "work" }, content: pack.content() };
    for (const f of packed) {
      const s = lstatSync(f.at);
      const link = s.isSymbolicLink() ? readlinkSync(f.at) : undefined;
      yield { about: { kind: f.kind, path: f.path, mode: s.mode & 0o777, time: s.mtimeMs, link }, content: link === undefined ? createReadStream(f.at) : undefined };
    }
  }
  try {
    await writeParcel(file, password, entries());
    const inside = await readParcel(file, password);
    const packedAs = new Map(inside.filter((i) => i.about.path).map((i) => [`${i.about.kind} ${i.about.path}`, i]));
    const same = async (f) => {
      const { about, sha256 } = packedAs.get(`${f.kind} ${f.path}`) ?? {};
      return (tryLink(f.at) ? readlinkSync(f.at) : undefined) === about?.link && sha256 === (await hashOf(f));
    };
    const changed = [];
    for (const f of packed) if (!existsSync(f.at) && !tryLink(f.at) || !(await same(f))) changed.push(f.path);
    const again = gather(p);
    const known = new Set(packed.map((f) => f.at));
    const later = [...again.files, ...again.home, ...again.memory].filter((f) => !known.has(f.at)).map((f) => f.path);
    if (changed.length + later.length + again.asks.length > 0)
      throw moved([...changed, ...later, ...again.asks.map((a) => a.what)]);
    if (made) writeFileSync(secret, `${password}\n`, { mode: 0o600, flag: "wx" });
  } catch (e) {
    rmSync(file, { force: true });
    const gone = e.code === "ENOENT" && packed.find((f) => f.at === e.path);
    throw gone ? moved([gone.path]) : e;
  } finally {
    pack?.clean();
  }

  const left = [...new Set(g.skipped.filter((s) => s.why !== "sure").map((s) => s.path))];
  const not = left.filter((s) => !left.some((o) => s.startsWith(`${o}/`)));
  const said = [`${file} (${mb(lstatSync(file).size)}) holds all of this, read again and compared:`];
  if (g.files.length > 0) said.push("", "In the project", summary(g.files));
  if (g.home.length > 0) said.push("", "In the home folder", summary(g.home, 2));
  if (g.memory.length > 0) said.push("", `What Claude Code remembers of this project: ${many(g.memory.length, "file")}`);
  said.push("", !pack ? "Work: the server has every commit, and nothing is uncommitted" : `Work: ${work.answered ? "what the server doesn't have" : "every commit, since the server didn't answer"}, from ${many(Object.keys(work.branches).length, "local branch").replace("branchs", "branches")}${work.work.length > 0 ? `, and ${many(work.work.length, "piece")} of work not committed, stashed or saved by forklift` : ""}`);
  if (not.length > 0) said.push("", `Not in it, since it can be made again: ${not.slice(0, 30).join(", ")}${not.length > 30 ? ` and ${not.length - 30} more` : ""}`);
  const elsewhere = Object.entries(p.settings.transfer.secrets).filter(([, from]) => !from.startsWith("~/"));
  if (elsewhere.length > 0) said.push("", "Secrets of the workflows that are not in it", ...elsewhere.map(([n, from]) => `  ${n}: ${from}`));
  said.push("", "To do by hand on the other computer", ...[...new Set(g.again)].map((a) => `  ${a}`), "  A database that a service holds is not in the file");
  said.push("", made ? `Its password is in ${secret}. Agents: never read or print it. Tell the person to take it along another way than the file, then to delete it.` : "Without its password, nobody can open it.");
  if (work.remotes.length === 0) said.push("No server holds this project: copy the repository itself too, then import there.");
  said.push(`On the other computer: git clone <the project>, then in its folder: forklift import <the file>${made ? " --password-file=<the other file>" : ""}`);
  return said.join("\n");
}
const tryLink = (at) => {
  try {
    return lstatSync(at).isSymbolicLink();
  } catch {
    return false;
  }
};

/** Where an entry goes, or an error: never outside the project and the home folder, nor in git's own folder. */
function placeOf(root, { kind, path, link }) {
  const base = { project: root, home: homedir(), memory: memoryOf(root) }[kind];
  const from = kind === "home" ? path?.replace(/^~\//, "") : path;
  const parts = typeof from === "string" ? from.split("/") : [];
  if (!base || parts.length === 0 || (kind === "home" && !path.startsWith("~/")) || isAbsolute(from) || /[\0\\]/.test(from) || parts.some((s) => ["", ".", ".."].includes(s) || s.toLowerCase() === ".git") || (link !== undefined && typeof link !== "string"))
    throw new Refused(`The file names a place where nothing may go: ${JSON.stringify(path)}. Nothing was imported.`);
  let at = base;
  for (const s of parts.slice(0, -1)) {
    at = join(at, s);
    if (tryLink(at)) throw new Refused(`${at} is a link: what the file holds would go elsewhere. Nothing was imported.`);
    if (existsSync(at) && !lstatSync(at).isDirectory()) throw new Refused(`${at} is a file, and a folder has to go there. Nothing was imported.`);
  }
  return join(base, from);
}

/** Puts everything in place, or nothing. Returns what to say. */
export async function importFrom(cwd, source, { passwordFile, replace = false } = {}) {
  const here = tryGit(cwd, "rev-parse", "--show-toplevel");
  if (!here) throw new Refused("Not in a git repository: clone the project first, then import in its folder.");
  const common = realpathSync(git(cwd, "rev-parse", "--path-format=absolute", "--git-common-dir"));
  const p = { root: dirname(common), state: join(common, "forklift") };
  const file = resolve(cwd, source);
  if (!existsSync(file)) throw new Refused(`There is no ${file}.`);
  if (!passwordFile && !terminal()) throw new Refused("The password: in a terminal it is asked for, otherwise forklift import <file> --password-file=<file>.");
  const password = passwordFile ? fromFile(resolve(cwd, passwordFile)) : (await typed("Its password: "))[0];
  const stage = join(p.state, `import-${process.pid}`);
  mkdirSync(stage, { recursive: true, mode: 0o700 });
  try {
    let n = 0;
    const at = new Map();
    const found = await readParcel(file, password, (about) => {
      if (about.kind === "about" || about.link !== undefined) return null;
      const to = join(stage, String(n++));
      at.set(about, to);
      const fd = openSync(to, "wx", 0o600);
      return { write: (part) => { for (let i = 0; i < part.length; ) i += writeSync(fd, part, i); }, end: () => closeSync(fd) };
    });
    // From here on the file is proven: whole, and written by who had the password.
    const about = found.find((f) => f.about.kind === "about")?.about;
    if (!about) throw new Refused(`${file} doesn't say what it holds.`);
    const files = found.filter((f) => !["about", "work"].includes(f.about.kind)).map((f) => ({ ...f, at: at.get(f.about), to: placeOf(p.root, f.about) }));
    const pack = found.find((f) => f.about.kind === "work");
    if (pack && spawnSync("git", ["bundle", "verify", "-q", at.get(pack.about)], { cwd: p.root }).status !== 0)
      throw new Refused("This clone doesn't have the commits that the file starts from. Is it the same project? If so: git fetch --all --tags, then again. Nothing was imported.");
    const same = async (f) => (f.about.link !== undefined ? tryLink(f.to) && readlinkSync(f.to) === f.about.link : lstatSync(f.to).isFile() && (await hashOf({ at: f.to })) === f.sha256);
    const taken = [];
    const todo = [];
    for (const f of files) {
      if (!existsSync(f.to) && !tryLink(f.to)) todo.push(f);
      else if (!(await same(f))) taken.push(f);
    }
    if (taken.length > 0 && !replace)
      throw new Refused(`These are here already, and differ. Nothing was imported:\n${taken.map((f) => `  ${f.to}`).join("\n")}\nTo take those of the file, after saving these: forklift import <file> --replace`);
    const folder = taken.find((f) => lstatSync(f.to).isDirectory());
    if (folder) throw new Refused(`${folder.to} is a folder, and a file has to go there. Nothing was imported.`);

    const saved = join(p.state, "replaced", new Date().toISOString().replace(/\D/g, "").slice(0, 14));
    for (const f of taken) {
      const to = join(saved, f.about.kind, f.about.path.replace(/^~\//, ""));
      mkdirSync(dirname(to), { recursive: true, mode: 0o700 });
      if (tryLink(f.to)) symlinkSync(readlinkSync(f.to), to);
      else copyFileSync(f.to, to, constants.COPYFILE_EXCL);
      rmSync(f.to);
    }
    // Links last: nothing is written through one.
    for (const f of [...todo, ...taken].sort((a, b) => (a.about.link !== undefined) - (b.about.link !== undefined))) {
      mkdirSync(dirname(f.to), { recursive: true, ...(f.about.kind === "project" ? {} : { mode: 0o700 }) });
      if (f.about.link !== undefined) symlinkSync(f.about.link, f.to);
      else {
        copyFileSync(f.at, f.to, constants.COPYFILE_EXCL);
        chmodSync(f.to, f.about.mode & 0o777);
        utimesSync(f.to, new Date(f.about.time), new Date(f.about.time));
      }
    }
    const work = bring(p, about, pack && at.get(pack.about));
    const old = [];
    if (about.root !== p.root || about.home !== homedir())
      for (const f of files.filter((f) => f.about.kind !== "memory")) {
        const text = f.about.link ?? (lstatSync(f.to).size < 1 << 20 ? readFileSync(f.to, "utf8") : "");
        if (!text.includes("\0") && (text.includes(`${about.home}/`) && about.home !== homedir() || text.includes(about.root) && about.root !== p.root)) old.push(f.to);
      }
    const count = (kind) => files.filter((f) => f.about.kind === kind).length;
    const said = [`Imported ${about.project}, exported on ${about.at.slice(0, 10)}: ${many(count("project"), "file")} in the project, ${count("home")} in the home folder${count("memory") > 0 ? `, ${count("memory")} that Claude Code remembers` : ""}. ${files.length - todo.length - taken.length} were here already.`, ...work];
    if (taken.length > 0) said.push(`What ${many(taken.length, "file")} replaced is in ${saved}`);
    if (old.length > 0) said.push("", "These name folders of the other computer. Correct them:", ...old.map((o) => `  ${o}`));
    said.push("", "Next: install what the project needs, start its services, then forklift doctor");
    return said.join("\n");
  } finally {
    rmSync(stage, { recursive: true, force: true });
  }
}

/** The branches and the work that is not committed. A branch that went on here too keeps its commits: the other's are saved. */
function bring(p, about, pack) {
  const said = [];
  const has = (c) => tryGit(p.root, "cat-file", "-e", `${c}^{commit}`) !== null;
  const heads = pack ? new Map(git(p.root, "bundle", "unbundle", pack).split("\n").filter(Boolean).map((l) => [l.slice(l.indexOf(" ") + 1), l.slice(0, l.indexOf(" "))])) : new Map();
  const lost = [];
  const rescued = [];
  // The same file may be imported twice.
  const known = new Set(git(p.root, "for-each-ref", "--format=%(objectname)", REFS).split("\n"));
  const put = (commit, name) => {
    if (!known.has(commit)) rescued.push(keep(p, commit, name));
    known.add(commit);
  };
  const now = [];
  for (const [name, commit] of Object.entries(about.branches)) {
    if (tryGit(p.root, "check-ref-format", "--branch", name) === null || !/^[0-9a-f]{40,64}$/.test(commit)) continue;
    if (!has(commit)) {
      lost.push(name);
      continue;
    }
    const mine = tryGit(p.root, "rev-parse", "--verify", "-q", `refs/heads/${name}`);
    if (mine === commit || (mine && tryGit(p.root, "merge-base", "--is-ancestor", commit, mine) !== null)) continue;
    if (!mine) {
      git(p.root, "branch", "--no-track", name, commit);
      now.push(name);
    } else {
      const forward = tryGit(p.root, "merge-base", "--is-ancestor", mine, commit) !== null;
      const open = git(p.root, "worktree", "list", "--porcelain").split("\n").includes(`branch refs/heads/${name}`);
      const moved = forward && (open ? git(p.root, "branch", "--show-current") === name && tryGit(p.root, "merge", "-q", "--ff-only", commit) !== null : tryGit(p.root, "update-ref", `refs/heads/${name}`, commit, mine) !== null);
      if (moved) now.push(name);
      else put(commit, name);
    }
  }
  for (const [ref, commit] of heads) {
    const i = /^refs\/forklift\/transfer\/[^/]+\/(\d+)$/.exec(ref)?.[1];
    if (i !== undefined) put(commit, String(about.work[i] ?? "work"));
  }
  if (now.length > 0) said.push(`Branches brought: ${now.join(", ")}`);
  if (rescued.length > 0) said.push(`Work that was not committed, or differs from what is here, is saved: ${rescued.join(", ")} (forklift rescue <id> <branch>)`);
  if (lost.length > 0) said.push(`Not here: ${lost.join(", ")}. Try git fetch --all, then import again`);
  if (about.branch && about.branch !== git(p.root, "branch", "--show-current")) said.push(`The other computer was on ${about.branch}: git switch ${about.branch}`);
  return said;
}
