// What `forklift look` runs for this site: the pictures, with the Chrome of this computer and nothing to install. CHROME names another one.
import { spawn } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { delimiter, join } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import { fileURLToPath } from "node:url";

const NAMES = ["google-chrome", "google-chrome-stable", "chromium", "chromium-browser"];
export const chrome = () => [process.env.CHROME, "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome", ...(process.env.PATH ?? "").split(delimiter).flatMap((d) => NAMES.map((n) => join(d, n)))].find((f) => f && existsSync(f));

async function main() {
  const { FORKLIFT_LOOK_URL: url, FORKLIFT_LOOK_SIZES: sizes, FORKLIFT_LOOK_OUT: out, FORKLIFT_LOOK_PROBE: probe } = process.env;
  const program = chrome();
  if (!program) throw new Error("No Chrome or Chromium here: name one in CHROME.");
  const own = mkdtempSync(join(tmpdir(), "look-"));
  const browser = spawn(program, ["--headless=new", "--remote-debugging-port=0", `--user-data-dir=${own}`, "--no-first-run", "--hide-scrollbars", ...(process.env.CI ? ["--no-sandbox"] : []), "about:blank"], { stdio: "ignore" });
  try {
    let port;
    for (let i = 0; !port && i < 200; i++, await sleep(100)) port = existsSync(join(own, "DevToolsActivePort")) && readFileSync(join(own, "DevToolsActivePort"), "utf8").split("\n")[0];
    if (!port) throw new Error("Chrome did not start.");
    for (const [, name, w, h] of sizes.matchAll(/(\S+)=(\d+)x(\d+)/g)) {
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
      await load;
      await ask("Runtime.evaluate", { expression: "document.fonts.ready.then(() => true)", awaitPromise: true });
      writeFileSync(join(out, `${name}.png`), Buffer.from((await ask("Page.captureScreenshot", { format: "png" })).data, "base64"));
      const { result } = await ask("Runtime.evaluate", { expression: readFileSync(probe, "utf8"), returnByValue: true });
      writeFileSync(join(out, `${name}.json`), JSON.stringify(result.value));
      socket.close();
    }
  } finally {
    const gone = new Promise((r) => browser.once("exit", r));
    browser.kill();
    await gone;
    rmSync(own, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
  }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) await main();
