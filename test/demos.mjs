// A small demo for the tests: a server, and ports for it.
import { createServer } from "node:net";

// It ends by itself: tests that are killed can't stop it, and it would keep its port.
export const SERVER = `require("node:http").createServer((q, r) => r.end("hello " + process.env.FORKLIFT_LANE)).listen(process.env.FORKLIFT_PORT, "127.0.0.1"); setTimeout(() => process.exit(), 60_000)`;
const free = (port) => new Promise((resolve) => { const s = createServer().once("error", () => resolve(false)).listen(port, "127.0.0.1", () => s.close(() => resolve(true))); });
/** A first port whose places for the main checkout and lane-1 are both free: those that forklift gives come from the folder's name. */
export async function ports() {
  for (;;) {
    const first = 10_000 + Math.floor(Math.random() * 20_000);
    if ((await free(first)) && (await free(first + 20))) return first;
  }
}
export const answers = (url) => fetch(url).then((r) => r.text(), () => null);
