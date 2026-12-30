// The file that `forklift export` writes: entries, compressed, then encrypted with a password (AES-256-GCM, the key from scrypt).
//   "forklift export 1\n"   { salt, iv, N, r, p } as a line of JSON   the encrypted part   16 bytes that prove it is whole
// Inside, frames: a letter, a length, the content. `E` begins an entry (JSON), `D` is a part of it, `S` ends it with its
// checksum, `Z` ends the file with their number. Nothing is known in advance of an entry's size, so a pipe can be one.
import { createCipheriv, createDecipheriv, createHash, randomBytes, scryptSync } from "node:crypto";
import { closeSync, createReadStream, createWriteStream, fstatSync, openSync, readSync } from "node:fs";
import { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";
import { createGunzip, createGzip } from "node:zlib";
import { Refused } from "./project.mjs";

const MAGIC = "forklift export 1\n";
const TAG = 16;
const COST = { N: 2 ** 17, r: 8, p: 1 };
const LARGEST = 1 << 26;

const keyOf = (password, { salt, N, r, p }) => scryptSync(password.normalize("NFC"), Buffer.from(salt, "base64"), 32, { N, r, p, maxmem: 256 * N * r });

const frame = (letter, content) => {
  const head = Buffer.alloc(5);
  head.write(letter, 0, "latin1");
  head.writeUInt32BE(content.length, 1);
  return Buffer.concat([head, content]);
};
const json = (letter, value) => frame(letter, Buffer.from(JSON.stringify(value)));

/** `entries` yields `{ about, content }`: `content` is what `for await` reads, or nothing. */
export async function writeParcel(file, password, entries) {
  const head = { salt: randomBytes(16).toString("base64"), iv: randomBytes(12).toString("base64"), ...COST };
  const start = Buffer.from(`${MAGIC}${JSON.stringify(head)}\n`);
  const cipher = createCipheriv("aes-256-gcm", keyOf(password, head), Buffer.from(head.iv, "base64"));
  cipher.setAAD(start);
  async function* frames() {
    let count = 0;
    for await (const { about, content } of entries) {
      yield json("E", about);
      const hash = createHash("sha256");
      for await (const part of content ?? []) {
        hash.update(part);
        for (let i = 0; i < part.length; i += LARGEST) yield frame("D", part.subarray(i, i + LARGEST));
      }
      yield json("S", { sha256: hash.digest("hex") });
      count++;
    }
    yield json("Z", { count });
  }
  const out = createWriteStream(file, { flags: "wx", mode: 0o600 });
  await pipeline(Readable.from(frames()), createGzip(), cipher, async function* (parts) {
    yield start;
    yield* parts;
    yield cipher.getAuthTag();
  }, out);
}

/** The first line, and where the encrypted part is. */
function opened(file) {
  const fd = openSync(file, "r");
  try {
    const { size } = fstatSync(fd);
    const buffer = Buffer.alloc(Math.min(size, 4096));
    readSync(fd, buffer, 0, buffer.length, 0);
    const end = buffer.indexOf(10, MAGIC.length);
    if (buffer.toString("latin1", 0, MAGIC.length) !== MAGIC || end < 0 || size < end + 1 + TAG) throw new Refused(`${file} was not written by forklift export, or not to its end.`);
    let head;
    try {
      head = JSON.parse(buffer.toString("utf8", MAGIC.length, end));
    } catch {
      throw new Refused(`${file} is damaged.`);
    }
    // It isn't proven yet: what it asks for may not fill the memory.
    if (head.N !== COST.N || head.r !== COST.r || head.p !== COST.p) throw new Refused(`${file} was written by another version of forklift: update it.`);
    const tag = Buffer.alloc(TAG);
    readSync(fd, tag, 0, TAG, size - TAG);
    return { head, start: buffer.subarray(0, end + 1), from: end + 1, to: size - TAG - 1, tag };
  } finally {
    closeSync(fd);
  }
}

/**
 * Reads the file to its end. `entry(about)` returns where its parts go, `{ write(part), end() }`, or nothing. Until this returns, nothing
 * that was read is proven: keep it apart. Returns `[{ about, sha256 }]`.
 */
export async function readParcel(file, password, entry = () => null) {
  const { head, start, from, to, tag } = opened(file);
  const wrong = () => new Refused(`${file} can't be opened: the password is wrong, or the file is damaged.`);
  if (to < from) throw wrong();
  const decipher = createDecipheriv("aes-256-gcm", keyOf(password, head), Buffer.from(head.iv, "base64"));
  decipher.setAAD(start);
  decipher.setAuthTag(tag);
  const found = [];
  let ended = null;
  let failed = null;
  try {
    await pipeline(createReadStream(file, { start: from, end: to }), decipher, createGunzip(), async (parts) => {
      let kept = [];
      let length = 0;
      let need = 5;
      let letter = null;
      let now = null;
      const frameRead = async (content) => {
        if (ended) throw wrong();
        if (letter === "D" && now) {
          now.hash.update(content);
          try {
            await now.to?.write(content);
          } catch (e) {
            throw (failed = e);
          }
        } else if (letter === "E" && !now) {
          const about = JSON.parse(content);
          try {
            now = { about, hash: createHash("sha256"), to: await entry(about) };
          } catch (e) {
            throw (failed = e);
          }
        } else if (letter === "S" && now) {
          await now.to?.end?.();
          const sha256 = now.hash.digest("hex");
          if (sha256 !== JSON.parse(content).sha256) throw wrong();
          found.push({ about: now.about, sha256 });
          now = null;
        } else if (letter === "Z" && !now) ended = JSON.parse(content);
        else throw wrong();
      };
      for await (const part of parts) {
        kept.push(part);
        length += part.length;
        while (length >= need) {
          const all = kept.length === 1 ? kept[0] : Buffer.concat(kept);
          const content = all.subarray(0, need);
          kept = [all.subarray(need)];
          length -= need;
          if (letter === null) {
            letter = String.fromCharCode(content[0]);
            need = content.readUInt32BE(1);
            if (need > LARGEST) throw wrong();
          } else {
            await frameRead(content);
            letter = null;
            need = 5;
          }
        }
      }
      if (length > 0 || letter !== null || now) throw wrong();
    });
  } catch (e) {
    throw failed ?? (e instanceof Refused || e?.code === "ENOSPC" ? e : wrong());
  }
  if (ended?.count !== found.length) throw wrong();
  return found;
}
