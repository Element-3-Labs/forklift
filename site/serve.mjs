// Shows the site on this computer: node serve.mjs [--port=4321]. A change in src or DOCUMENTATION.md shows at the next reload.
import { createServer } from "node:http";
import { readFileSync, statSync } from "node:fs";
import { extname, join, normalize } from "node:path";
import { build, DIST } from "./build.mjs";

const TYPES = { ".html": "text/html; charset=utf-8", ".css": "text/css", ".js": "text/javascript", ".webp": "image/webp", ".png": "image/png", ".woff2": "font/woff2", ".txt": "text/plain", ".xml": "application/xml" };
const port = Number(process.argv.find((a) => a.startsWith("--port="))?.slice(7) ?? 4321);
/** What `_headers` gives to every page, so that a mistake there shows here too. */
const common = () => Object.fromEntries(readFileSync(join(DIST, "_headers"), "utf8").split(/^\/\*\n/m)[1].split(/^\S/m)[0].trim().split("\n").map((l) => l.trim().split(/: (.*)/).slice(0, 2)));

createServer((req, res) => {
  const path = normalize(decodeURIComponent(new URL(req.url, "http://localhost").pathname));
  if (path.endsWith("/") || path.endsWith(".html")) build();
  let file = join(DIST, path);
  let status = 200;
  try {
    if (statSync(file).isDirectory()) {
      if (!path.endsWith("/")) return res.writeHead(308, { Location: `${path}/` }).end();
      file = join(file, "index.html");
    }
    statSync(file);
  } catch {
    [status, file] = [404, join(DIST, "404.html")];
  }
  res.writeHead(status, { ...common(), "Content-Type": TYPES[extname(file)] ?? "text/plain; charset=utf-8", "Cache-Control": "no-store" }).end(readFileSync(file));
}).listen(port, "127.0.0.1", () => console.log(`http://localhost:${port}`));
build();
