// Releases: a branch `release/x.y.z` collects tasks, then becomes the main branch, with a tag. `env/*` are the versions
// that run somewhere: always a commit of main, put there by `deploy`.
import { compare, isVersion, nextVersions, released, releases, releasesElsewhere, remoteOf, removeBranch } from "./branches.mjs";
import { failingOnServer } from "./ci.mjs";
import { beforePublish } from "./full.mjs";
import { promote, sync } from "./land.mjs";
import { some, testsOf, waiting } from "./report.mjs";
import { editedRules, git, openAt, Refused, tryGit } from "./project.mjs";

function flowOnly(p) {
  if (!p.settings.flow) throw new Refused(`This project has no releases or env branches: "flow" is off in forklift.json.${editedRules(p)}`);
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

/** Where `ref` is on the server, and its commits that none of `ours` has. */
function onServer(p, remote, ref, ...ours) {
  const at = git(p.root, "ls-remote", remote, ref).split("\t")[0];
  if (at) git(p.root, "fetch", "-q", "--no-tags", remote, ref);
  return { at, lost: at ? git(p.root, "log", "--oneline", at, "--not", ...ours) : "" };
}

function envOf(p, name) {
  const short = name?.replace(/^env\//, "");
  if (!short || tryGit(p.root, "check-ref-format", "--branch", `env/${short}`) === null) throw new Refused("Name where to deploy, such as: forklift deploy production");
  return { short, env: `env/${short}` };
}

/** Refuses, before anything moves, what the server would refuse once main has moved. */
function checkServer(p, remote, branch, tag, to) {
  const { main } = p.settings;
  if (!remote) throw new Refused("This repository has no server to push to (git remote): forklift release publish, without --push.");
  const env = to !== undefined && envOf(p, to).env;
  try {
    const there = onServer(p, remote, `refs/heads/${main}`, main, branch);
    if (there.lost) throw new Refused(`${main} has commits on ${remote} that are not here:\n${there.lost}\nNothing was published. Bring them here first: ${openAt(p.root, main) ? "git pull --ff-only" : `git fetch ${remote} ${main}:${main}`}`);
    if (git(p.root, "ls-remote", remote, `refs/tags/${tag}`)) throw new Refused(`The tag ${tag} exists on ${remote} already. Nothing was published.`);
    const { lost } = env ? onServer(p, remote, `refs/heads/${env}`, main, branch) : {};
    if (lost) throw new Refused(`${env} has commits that neither ${main} nor ${branch} has, and would lose them:\n${lost}\nNothing was published. Bring what matters into ${branch} with a fix/*. If the person agrees to lose them, publish with --push alone, then: forklift deploy ${to} --force`);
  } catch (e) {
    if (e instanceof Refused) throw e;
    throw new Refused(`${remote} doesn't answer, so nothing was published:\n${String(e.stderr || e.message).trim()}`);
  }
}

/** What to ask the person once a release is out. */
function whatNext(p) {
  const open = releases(p);
  return open.length > 0
    ? `Next, ask the person whether to go on in ${open.join(" or ")}, and with which task. If yes: forklift release sync <version>, forklift release open <version>, then forklift take <branch>.`
    : `Next, ask the person whether to start a new release now, which version (${nextVersions(p).join(", ")} or another), and with which task. If yes: forklift release new <version>, then forklift take <branch>.`;
}

/**
 * Publishes the release: main moves to it, and a tag is made. `push`: both also go to the server, and `to` is where main
 * is then deployed. `tell` says at once what the person should know before the checks end. Returns what to say, and what `failed` once the release was published.
 */
export async function publish(p, name, { push = false, to, tell = console.error, ...options } = {}) {
  const { main } = p.settings;
  const branch = which(p, name);
  const version = branch.slice("release/".length);
  const tag = `v${version}`;
  if (tryGit(p.root, "rev-parse", "--verify", "-q", `refs/tags/${tag}`) !== null) throw new Refused(`The tag ${tag} exists already.`);
  const open = openAt(p.root, branch);
  if (open && open !== p.root) throw new Refused(`${branch} is open in ${open}: leave it there first.`);
  const remote = remoteOf(p);
  if (push) checkServer(p, remote, branch, tag, to);
  const failing = failingOnServer(p, remote, branch);
  if (failing) tell(failing);
  tell(beforePublish(p, branch));
  const commit = await promote(p, branch, options);
  const said = [`${branch} is published: ${main} is at ${commit.slice(0, 8)}, with the tag ${tag}.`];
  git(p.root, "tag", "-a", tag, "-m", tag, commit);
  if (open) git(p.root, "switch", "-q", main); // the same files
  let failed = null;
  if (push) {
    try {
      git(p.root, "push", "-q", "--atomic", remote, `${commit}:refs/heads/${main}`, `refs/tags/${tag}`);
      said.push(`${main} and ${tag} are pushed to ${remote}.`);
    } catch (e) {
      failed = `${main} and ${tag} are NOT pushed${to ? `, and nothing is deployed` : ""}:\n${String(e.stderr || e.message).trim()}\nRepair the cause, then: git push --atomic ${remote} ${main} ${tag}${to ? `, and forklift deploy ${to}` : ""}`;
    }
  }
  const there = removeBranch(p, branch)(); // all of it is in main
  if (there) said.push(there);
  let own;
  try {
    own = JSON.parse(git(p.root, "show", `${commit}:package.json`)).version;
  } catch {}
  if (own && own !== version) said.push(`Careful: package.json says version ${own}, not ${version}.`);
  if (remote && !push) said.push(`${main} and the tag are not pushed. Ask the person, then: git push ${remote} ${main} ${tag}`);
  if (to && !failed) {
    try {
      said.push(deploy(p, to));
    } catch (e) {
      failed = `${main} is pushed, but NOT deployed to ${to}:\n${String(e.stderr || e.message).trim()}`;
    }
  }
  if (failed) said.push(failed);
  else if (push || !remote) said.push(whatNext(p)); // not while the push is still to be decided
  return { said: said.join("\n"), branch, failed };
}

/** Puts main on `env/<name>` on the server, which deploys it. `force`: also when commits there are not in main. */
export function deploy(p, name, { force = false } = {}) {
  flowOnly(p);
  const { main } = p.settings;
  const { short, env: branch } = envOf(p, name);
  const remote = remoteOf(p);
  if (!remote) throw new Refused("This repository has no server to push to (git remote).");
  const ref = `refs/heads/${branch}`;
  const there = (r) => git(p.root, "ls-remote", remote, r).split("\t")[0];
  const commit = git(p.root, "rev-parse", `refs/heads/${main}`);
  if (there(`refs/heads/${main}`) !== commit) throw new Refused(`${main} is not the same on ${remote}: only what is there is deployed. Ask the person, then: git push ${remote} ${main} (or git pull first).`);
  const left = waiting(p, commit).map((t) => t.test);
  if (left.length > 0) throw new Refused(`${testsOf(left.length)} that a merge left for later did not run yet on what ${main} holds: ${some(left)}. Nothing was deployed. Ask the person, then run everything: forklift full${releases(p).length > 0 ? ", after forklift release sync" : ""}.`);
  const before = there(ref);
  if (before === commit) return `${branch} is at ${commit.slice(0, 8)} already: nothing to deploy.`;
  if (before) git(p.root, "fetch", "-q", remote, ref);
  const lost = before ? git(p.root, "log", "--oneline", before, "--not", main) : "";
  if (lost && !force) throw new Refused(`${branch} has commits that ${main} does not have, and would lose them:\n${lost}\nBring what matters into ${main} with a fix/*. If the person agrees to lose them: forklift deploy ${short} --force`);
  // The lease: refused when someone else deployed since it was looked at.
  git(p.root, "push", "-q", `--force-with-lease=${ref}:${before}`, remote, `${commit}:${ref}`);
  return `${branch} is at ${commit.slice(0, 8)} on ${remote}${before ? `, before at ${before.slice(0, 8)}` : ""}.`;
}
