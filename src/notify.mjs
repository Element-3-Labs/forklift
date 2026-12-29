// Tells the person on their desktop. FORKLIFT_NOTIFY=off turns it off; another value is a program that gets
// the title and the text instead, to send them elsewhere.
import { spawn } from "node:child_process";
import { basename } from "node:path";

const SCRIPT = ["on run a", "display notification (item 2 of a) with title (item 1 of a) sound name \"Glass\"", "end run"];

export function notify(p, text) {
  const how = process.env.FORKLIFT_NOTIFY;
  if (how === "off" || (!how && (process.env.CI || !p.settings.notify))) return;
  const title = basename(p.root);
  const words = how
    ? [how, title, text]
    : process.platform === "darwin"
      ? ["osascript", ...SCRIPT.flatMap((l) => ["-e", l]), title, text]
      : ["notify-send", "--app-name=forklift", title, text];
  try {
    const c = spawn(words[0], words.slice(1), { stdio: "ignore", detached: true });
    c.on("error", () => {}); // no desktop here
    c.unref();
  } catch {}
}
