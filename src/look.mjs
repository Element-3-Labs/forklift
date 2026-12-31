// `forklift look`: pictures of the demo at several sizes, and which controls overlap or leave the screen. The project's own script
// (`look` of "demo") does what needs a browser, with the tool that the project has; forklift knows none.
import { spawn } from "node:child_process";
import { closeSync, existsSync, mkdirSync, openSync, readFileSync, rmSync, statSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { answers, demoName, demoOf, lookFolder } from "./demo.mjs";
import { asHere, placeOf, readJson, Refused, tail } from "./project.mjs";

const PROBE = join(dirname(fileURLToPath(import.meta.url)), "look-probe.js");

export const SIZES = { desktop: [1440, 900], phone: [390, 844], "small-phone": [375, 667], "phone-landscape": [844, 390] };

/** The sizes that were asked for, as `{ name, width, height }`: names, or `<width>x<height>`. */
export function sizesOf(text = Object.keys(SIZES).join(",")) {
  return [...new Set(text.split(",").map((s) => s.trim()))].map((name) => {
    const [width, height] = SIZES[name] ?? /^([1-9]\d{1,4})x([1-9]\d{1,4})$/.exec(name)?.slice(1).map(Number) ?? [];
    if (!width) throw new Refused(`"${name}" is not a size: there are ${Object.keys(SIZES).join(", ")}, or <width>x<height>.`);
    return { name, width, height };
  });
}

const EDGE = 2; // pixels that don't count: borders, rounding

/** What is wrong with the places of the controls, in words. `seen` comes from look-probe.js. */
export function problems({ width, height, controls }) {
  const out = [];
  for (const c of controls) {
    const sides = [
      !c.scrollX && c.left < -EDGE && ["left", -c.left, c.right <= 0],
      !c.scrollX && c.right > width + EDGE && ["right", c.right - width, c.left >= width],
      !c.scrollY && c.top < -EDGE && ["top", -c.top, c.bottom <= 0],
      !c.scrollY && c.bottom > height + EDGE && ["bottom", c.bottom - height, c.top >= height],
    ].filter(Boolean);
    // Menus and links for screen readers wait there on purpose.
    if (sides.some(([, , whole]) => whole)) out.push(`${c.name} is wholly outside the screen (${sides[0][0]}): on purpose?`);
    else if (sides.length > 0) out.push(`${c.name} leaves the screen: ${sides.map(([side, by]) => `${Math.round(by)} px at the ${side}`).join(", ")}`);
  }
  controls.forEach((a, i) => {
    controls.forEach((b, n) => {
      if (n <= i || a.with.includes(n) || b.with.includes(i)) return;
      const [left, right] = [Math.max(a.left, b.left), Math.min(a.right, b.right)];
      const [top, bottom] = [Math.max(a.top, b.top), Math.min(a.bottom, b.bottom)];
      if (right - left <= EDGE || bottom - top <= EDGE) return;
      const outside = right <= 0 || bottom <= 0 || left >= width || top >= height;
      if (outside) return; // only once the page is scrolled there
      // `pins`: in how many boxes that stay in place it is. A menu may scroll under its own search field.
      const scrolls = a.pins !== b.pins && (a.pins > b.pins ? b : a).scrollY;
      out.push(`${a.name} and ${b.name} overlap by ${Math.round(right - left)}x${Math.round(bottom - top)} px${scrolls ? " (one stays in place while the other scrolls: can both be reached?)" : ""}`);
    });
  });
  return out;
}

const NONE = `No "look" in "demo" of forklift.json. Write a small script with the browser tool that the project has: it signs in, brings the app to a ready state, and saves a picture for each size. Then: { "demo": { "run": "…", "look": "<command>" } } (forklift guide demo).`;

/** Whether the file is a picture that was written whole enough to have a content. */
const picture = (file) => existsSync(file) && statSync(file).size > 0;

/** Takes the pictures. Returns `{ said, dir }`. */
export async function look(p, { sizes, path = "/" } = {}) {
  const wanted = sizesOf(sizes);
  if (!path.startsWith("/")) throw new Refused(`--path is a path of the demo, such as --path=/settings: not "${path}".`);
  const { demo } = asHere(p).settings;
  if (!demo?.look) throw new Refused(NONE);
  const name = demoName(p);
  const there = demoOf(p, name);
  if (!there) throw new Refused("The demo doesn't run here. Start it with forklift demo, then look again.");
  if (!(await answers(there.url))) throw new Refused(`The demo runs, but nothing answers at ${there.url}. Its log: ${there.log}. Then: forklift demo --restart`);
  const dir = lookFolder(p, name);
  rmSync(dir, { recursive: true, force: true });
  mkdirSync(dir, { recursive: true });
  const log = join(dir, "look.log");
  const out = openSync(log, "w");
  const env = {
    ...process.env, ...placeOf(p, p.here), FORKLIFT_LOOK_URL: new URL(path, there.url).href, FORKLIFT_LOOK_OUT: dir, FORKLIFT_LOOK_PROBE: PROBE,
    FORKLIFT_LOOK_SIZES: wanted.map((s) => `${s.name}=${s.width}x${s.height}`).join(" "),
  };
  const child = spawn("sh", ["-c", demo.look], { cwd: p.here, detached: true, stdio: ["ignore", out, out], env });
  closeSync(out);
  const stop = () => {
    try {
      process.kill(-child.pid, "SIGKILL"); // a group of its own: the browser too
    } catch {} // ended
  };
  const stopped = (signal) => {
    stop();
    process.exit(signal === "SIGINT" ? 130 : 143);
  };
  for (const s of ["SIGINT", "SIGTERM"]) process.on(s, stopped);
  const seconds = demo.wait ?? 120;
  let late = false;
  const timer = setTimeout(() => {
    late = true;
    stop();
  }, seconds * 1000);
  const code = await new Promise((resolve) => {
    child.on("error", () => resolve(1));
    child.on("exit", resolve);
  });
  clearTimeout(timer);
  stop(); // a browser that it forgot
  for (const s of ["SIGINT", "SIGTERM"]) process.off(s, stopped);
  const last = tail(log).trim().split("\n").slice(-15).join("\n");
  const said = last ? ` It said:\n${last}` : " It said nothing.";
  const missing = wanted.filter((s) => !picture(join(dir, `${s.name}.png`))).map((s) => s.name);
  if (late) throw new Refused(`The demo never became ready: "${demo.look}" was stopped after ${seconds} seconds ("wait" of "demo")${missing.length > 0 ? `, without ${missing.join(", ")}` : ""}.${said}`);
  if (code !== 0) throw new Refused(`"${demo.look}" failed${code === null ? "" : ` with code ${code}`}.${said}`);
  if (missing.length > 0) throw new Refused(`"${demo.look}" passed, but saved no picture for ${missing.join(", ")} in FORKLIFT_LOOK_OUT.${said}`);
  const lines = wanted.map((s) => {
    const seen = readJson(join(dir, `${s.name}.json`));
    const head = `${s.name in SIZES ? `${s.name} ` : ""}${s.width}x${s.height}: ${join(dir, `${s.name}.png`)}`;
    if (!Array.isArray(seen?.controls)) return `${head}\n  overlaps NOT CHECKED: the script saved no ${s.name}.json (forklift guide demo)`;
    // Against the size that was asked for: a phone makes the page as wide as what sticks out of it, and nothing would seem to.
    const found = [...new Set(problems({ ...seen, width: s.width, height: s.height }))];
    const wide = seen.width === s.width ? [] : [`the page is ${seen.width} px wide, on a screen of ${s.width}: ${seen.width > s.width ? "something sticks out of it, or it has no viewport" : "does the script set the size?"}`];
    const shown = [...wide, ...found.slice(0, 20), ...(found.length > 20 ? [`and ${found.length - 20} more`] : [])];
    return `${head}\n${shown.length > 0 ? shown.map((f) => `  ! ${f}`).join("\n") : `  ${seen.controls.length} controls, none overlaps or leaves the screen`}`;
  });
  return { dir, said: lines.join("\n") };
}
