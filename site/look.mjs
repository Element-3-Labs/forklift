// What `forklift look` runs for this site: the pictures, with the Chrome of this computer and nothing to install. CHROME names another one.
import { spawn } from "node:child_process";
import { closeSync, existsSync, mkdtempSync, openSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { delimiter, join } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import { fileURLToPath } from "node:url";

const NAMES = ["google-chrome", "google-chrome-stable", "chromium", "chromium-browser"];
export const chrome = () => [process.env.CHROME, "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome", ...(process.env.PATH ?? "").split(delimiter).flatMap((d) => NAMES.map((n) => join(d, n)))].find((f) => f && existsSync(f));

const LIMIT = Number(process.env.LOOK_LIMIT ?? 60); // seconds for all of it: less than forklift gives, so that this script says itself what was slow
const FLAGS = ["--headless=new", "--remote-debugging-port=0", "--no-first-run", "--hide-scrollbars", "--use-mock-keychain"]; // the keychain of a Mac may ask, and nobody answers

/** Removes Chrome's folder. Its helpers may write there for a moment after it ended. One that stays is no reason to lose the pictures. */
export async function tidy(dir, seconds = 5) {
  for (const start = Date.now(); ; await sleep(100)) {
    try {
      return rmSync(dir, { recursive: true, force: true });
    } catch (e) {
      if (Date.now() - start > seconds * 1000) return console.error(`${dir} could not be removed: ${e.message}`);
    }
  }
}

async function main() {
  const { FORKLIFT_LOOK_URL: url, FORKLIFT_LOOK_SIZES: sizes, FORKLIFT_LOOK_OUT: out, FORKLIFT_LOOK_PROBE: probe } = process.env;
  const program = chrome();
  if (!program) throw new Error("No Chrome or Chromium here: name one in CHROME.");
  const own = mkdtempSync(join(tmpdir(), "look-"));
  const log = join(own, "chrome.log");
  const err = openSync(log, "w");
  const browser = spawn(program, [...FLAGS, `--user-data-dir=${own}`, ...(process.env.CI ? ["--no-sandbox"] : []), "about:blank"], { stdio: ["ignore", "ignore", err] });
  closeSync(err);
  const gone = new Promise((r) => { browser.once("exit", (code, signal) => r(`ended with ${signal ?? `code ${code}`}`)); browser.once("error", (e) => r(e.message)); });
  let doing = "starting";
  let timer;
  const late = new Promise((_, no) => { timer = setTimeout(() => no(new Error(`Chrome was not done after ${LIMIT} seconds, while ${doing}.`)), LIMIT * 1000); });
  try {
    await Promise.race([pictures(), late, gone.then((how) => { throw new Error(`Chrome ${how}, while ${doing}.`); })]);
  } catch (e) {
    const said = readFileSync(log, "utf8").trim().split("\n").slice(-8).join("\n");
    throw new Error(`${e.message}${said && ` It said:\n${said}`}`);
  } finally {
    clearTimeout(timer);
    browser.kill();
    const force = setTimeout(() => browser.kill("SIGKILL"), 3000);
    await gone;
    clearTimeout(force);
    await tidy(own);
  }

  async function pictures() {
    let port;
    for (; !port; await sleep(100)) port = existsSync(join(own, "DevToolsActivePort")) && readFileSync(join(own, "DevToolsActivePort"), "utf8").split("\n")[0];
    for (const [, name, w, h] of sizes.matchAll(/(\S+)=(\d+)x(\d+)/g)) {
      doing = `opening a page for ${name}`;
      const page = await (await fetch(`http://127.0.0.1:${port}/json/new?about:blank`, { method: "PUT" })).json();
      const socket = new WebSocket(page.webSocketDebuggerUrl);
      await new Promise((ok, no) => { socket.addEventListener("open", ok); socket.addEventListener("error", no); });
      const waits = new Map();
      let loaded;
      const load = new Promise((r) => { loaded = r; });
      socket.addEventListener("message", ({ data }) => {
        const m = JSON.parse(data);
        if (m.method === "Page.loadEventFired") loaded();
        waits.get(m.id)?.(m);
      });
      let id = 0;
      const ask = async (method, params = {}) => {
        const n = ++id;
        doing = `${method} for ${name}`;
        socket.send(JSON.stringify({ id: n, method, params }));
        const m = await new Promise((r) => waits.set(n, r));
        if (m.error || m.result.exceptionDetails) throw new Error(`${method}: ${JSON.stringify(m.error ?? m.result.exceptionDetails)}`);
        return m.result;
      };
      const [width, height] = [Number(w), Number(h)];
      await ask("Emulation.setDeviceMetricsOverride", { width, height, deviceScaleFactor: 1, mobile: Math.min(width, height) < 600 });
      await ask("Page.enable");
      const { errorText } = await ask("Page.navigate", { url });
      if (errorText) throw new Error(`${url}: ${errorText}`);
      doing = `loading ${url} for ${name}`;
      await load;
      await ask("Runtime.evaluate", { expression: "document.fonts.ready.then(() => true)", awaitPromise: true });
      writeFileSync(join(out, `${name}.png`), Buffer.from((await ask("Page.captureScreenshot", { format: "png" })).data, "base64"));
      const { result } = await ask("Runtime.evaluate", { expression: readFileSync(probe, "utf8"), returnByValue: true });
      writeFileSync(join(out, `${name}.json`), JSON.stringify(result.value));
      socket.close();
    }
  }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) await main();
