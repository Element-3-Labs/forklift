// Tells the person on their desktop, with an icon and a sound for each kind of event. FORKLIFT_NOTIFY=off turns it
// off; another value is a program that gets the title, the text and the kind instead, to send them elsewhere.
import { spawn } from "node:child_process";
import { basename, join } from "node:path";
import { readJson, writeJson } from "./project.mjs";

const ALERT = "Basso";
/** What is told. The icon is in the title: a script can't change the one of the system. No sound: nothing to do now. */
export const KINDS = {
  completed: { icon: "🏁", says: "Session completed", sound: "Glass" },
  step: { icon: "✅", says: "Step done" },
  merged: { icon: "🔀", says: "Merged", sound: "Pop" },
  refused: { icon: "⛔", says: "Not merged", sound: ALERT },
  blocked: { icon: "⏸️", says: "Waiting for merge", sound: ALERT },
  validate: { icon: "👀", says: "To validate", sound: ALERT },
  needed: { icon: "🙋", says: "Needs you", sound: ALERT },
  taken: { icon: "🚧", says: "No free worktree", sound: ALERT },
  low: { icon: "💾", says: "Disk running low", sound: ALERT },
  passed: { icon: "🟢", says: "Full run passed" },
  failed: { icon: "🔴", says: "Full run failed", sound: ALERT },
};

const SCRIPT = [
  "on run a",
  'if item 3 of a is "" then',
  "display notification (item 2 of a) with title (item 1 of a)",
  "else",
  "display notification (item 2 of a) with title (item 1 of a) sound name (item 3 of a)",
  "end if",
  "end run",
];

/** `once`: not again for the same text within so many minutes. */
export function notify(p, kind, text, { once = 0 } = {}) {
  const how = process.env.FORKLIFT_NOTIFY;
  const wanted = p.settings.notify;
  if (how === "off" || (!how && process.env.CI) || (!how && wanted === false) || wanted?.[kind] === false) return;
  const { icon, says, sound = "" } = KINDS[kind];
  const title = `🦺 [${basename(p.root)}] ${icon} ${says}`;
  const words = how
    ? [how, title, text, kind]
    : process.platform === "darwin"
      ? ["osascript", ...SCRIPT.flatMap((l) => ["-e", l]), title, text, sound]
      : ["notify-send", "--app-name=forklift", `--urgency=${sound ? "normal" : "low"}`, title, text];
  try {
    if (once > 0) {
      const file = join(p.state, "told.json");
      const now = Date.now();
      const told = Object.fromEntries(Object.entries(readJson(file) ?? {}).filter(([, at]) => now - at < once * 60_000));
      if (told[text]) return;
      writeJson(file, { ...told, [text]: now });
    }
    const c = spawn(words[0], words.slice(1), { stdio: "ignore", detached: true });
    c.on("error", () => {}); // no desktop here
    c.unref();
  } catch {}
}
