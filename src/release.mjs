// Releases: a branch `release/x.y.z` collects tasks, then becomes the main branch, with a tag. `env/*` are the versions
// that run somewhere: always a commit of main, put there by `deploy`, the only command that pushes.
import { compare, isVersion, nextVersions, released, releases, releasesElsewhere } from "./branches.mjs";
import { promote, sync } from "./land.mjs";
import { git, openAt, Refused, tryGit } from "./project.mjs";

function flowOnly(p) {
  if (!p.settings.flow) throw new Refused('This project has no releases or env branches: "flow" is off in forklift.json.');
}

/** The release that is meant: the one named, or the only one open. */
function which(p, name) {
  flowOnly(p);
  const open = releases(p);
  if (open.length === 0) throw new Refused("No release is open: forklift release new <version>");
  const branch = name && (name.startsWith("release/") ? name : `release/${name}`);
  if (!branch && open.length > 1) throw new Refused(`Several releases are open, name one: ${open.join(", ")}.`);
  if (branch && !open.includes(branch)) throw new Refused(`${branch} is not open: there is ${open.join(", ")}.`);
  return branch ?? open[0];
}

/** Creates the release from main, and opens it in the main checkout. */
export function create(p, version) {
  flowOnly(p);
  if (!version || !isVersion(version)) throw new Refused(`Name the version, such as ${nextVersions(p).join(", ")}: forklift release new <version>`);
  const branch = `release/${version}`;
  if (releases(p).includes(branch)) throw new Refused(`${branch} is open already.`);
  const last = released(p).at(-1);
  if (last && compare(version, last) <= 0) throw new Refused(`v${last} is released already: the next can be ${nextVersions(p).join(", ")}.`);
  git(p.root, "branch", "--no-track", branch, p.settings.main);
  try {
    git(p.root, "switch", "-q", branch);
  } catch (e) {
    git(p.root, "branch", "-q", "-D", branch);
    throw new Refused(`The main checkout can't open ${branch}, so it was not created:\n${String(e.stderr).trim()}`);
  }
  return `${branch} is open, also in the main checkout. Tasks start from it: forklift take feature/<name>`;
}

/** Opens a release in the main checkout, also one that was only on the server. */
export function open(p, name) {
  flowOnly(p);
  const elsewhere = releasesElsewhere(p);
  const all = [...releases(p), ...elsewhere.map((r) => r.branch)];
  const branch = name ? (name.startsWith("release/") ? name : `release/${name}`) : all.length === 1 ? all[0] : null;
  if (!branch || !all.includes(branch)) throw new Refused(all.length === 0 ? "No release is open: forklift release new <version>" : `Name one of these: ${all.join(", ")}.`);
  const far = elsewhere.find((r) => r.branch === branch);
  try {
    git(p.root, "switch", "-q", ...(far ? ["--track", "-c", branch, far.ref] : [branch]));
  } catch (e) {
    throw new Refused(`The main checkout can't open ${branch}, and stays as it was:\n${String(e.stderr).trim()}`);
  }
  return `The main checkout is on ${branch}.`;
}

export async function update(p, name, options) {
  const branch = which(p, name);
  const commit = await sync(p, branch, options);
  return commit ? `${branch} has everything of ${p.settings.main}, and is at ${commit.slice(0, 8)}.` : `${branch} had everything of ${p.settings.main} already.`;
}

/** Publishes the release on this computer: main moves to it, and a tag is made. Returns what to say. */
export async function publish(p, name, options) {
  const { main } = p.settings;
  const branch = which(p, name);
  const version = branch.slice("release/".length);
  const tag = `v${version}`;
  if (tryGit(p.root, "rev-parse", "--verify", "-q", `refs/tags/${tag}`) !== null) throw new Refused(`The tag ${tag} exists already.`);
  const open = openAt(p.root, branch);
  if (open && open !== p.root) throw new Refused(`${branch} is open in ${open}: leave it there first.`);
  const commit = await promote(p, branch, options);
  const said = [`${branch} is published: ${main} is at ${commit.slice(0, 8)}, with the tag ${tag}.`];
  git(p.root, "tag", "-a", tag, "-m", tag, commit);
  if (open) git(p.root, "switch", "-q", main); // the same files
  git(p.root, "branch", "-q", "-D", branch); // all of it is in main
  let own;
  try {
    own = JSON.parse(git(p.root, "show", `${commit}:package.json`)).version;
  } catch {}
  if (own && own !== version) said.push(`Careful: package.json says version ${own}, not ${version}.`);
  const remote = remoteOf(p);
  if (remote) said.push(`Nothing is pushed. Ask the person, then: git push ${remote} ${main} ${tag}`);
  if (remote && tryGit(p.root, "rev-parse", "--verify", "-q", `refs/remotes/${remote}/${branch}`) !== null) said.push(`${branch} is still on the server. If they agree: git push ${remote} --delete ${branch}`);
  return { said: said.join("\n"), branch };
}

function remoteOf(p) {
  const all = git(p.root, "remote").split("\n").filter(Boolean);
  const own = tryGit(p.root, "config", `branch.${p.settings.main}.remote`);
  return all.includes(own) ? own : all.includes("origin") ? "origin" : all[0];
}

/** Puts main on `env/<name>` on the server, which deploys it. `force`: also when commits there are not in main. */
export function deploy(p, name, { force = false } = {}) {
  flowOnly(p);
  const { main } = p.settings;
  const short = name?.replace(/^env\//, "");
  const branch = `env/${short}`;
  if (!short || tryGit(p.root, "check-ref-format", "--branch", branch) === null) throw new Refused("Name where to deploy, such as: forklift deploy production");
  const remote = remoteOf(p);
  if (!remote) throw new Refused("This repository has no server to push to (git remote).");
  const ref = `refs/heads/${branch}`;
  const there = (r) => git(p.root, "ls-remote", remote, r).split("\t")[0];
  const commit = git(p.root, "rev-parse", `refs/heads/${main}`);
  if (there(`refs/heads/${main}`) !== commit) throw new Refused(`${main} is not the same on ${remote}: only what is there is deployed. Ask the person, then: git push ${remote} ${main} (or git pull first).`);
  const before = there(ref);
  if (before === commit) return `${branch} is at ${commit.slice(0, 8)} already: nothing to deploy.`;
  if (before) git(p.root, "fetch", "-q", remote, ref);
  const lost = before ? git(p.root, "log", "--oneline", before, "--not", main) : "";
  if (lost && !force) throw new Refused(`${branch} has commits that ${main} does not have, and would lose them:\n${lost}\nBring what matters into ${main} with a fix/*. If the person agrees to lose them: forklift deploy ${short} --force`);
  // The lease: refused when someone else deployed since it was looked at.
  git(p.root, "push", "-q", `--force-with-lease=${ref}:${before}`, remote, `${commit}:${ref}`);
  return `${branch} is at ${commit.slice(0, 8)} on ${remote}${before ? `, before at ${before.slice(0, 8)}` : ""}.`;
}
