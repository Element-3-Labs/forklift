// What a shell command runs, apart from the text that it only carries: messages, notes, files that it writes.

// These run the text they are given.
const RUNNER = /(?:^|[\s/])(?:eval|ssh|su|watch|parallel|xargs|source|(?:ba|z|da|k)?sh|fish|node|bun|deno|perl|ruby|osascript|tmux|screen|concurrently)(?=\s|$)/;
const SHELL = /(?:^|[\s/])(?:ssh|su|(?:ba|z|da|k)?sh|fish)(?=\s|$)/;
// Code follows, in a language that is no shell: `node -e`, `python3 -c`, `perl -ne`.
const CODE = /(?:^|[\s/])(?:node|bun|deno|python[\d.]*|perl|ruby|php|osascript)(?:\s+-\S+)*?\s+(?:-\w*[cepr]|--eval|--print|eval)[\s=]\s*\$?$/;
// What such code needs to start a program: one of these names. `.exec(` alone is a search in a text, since the module that
// starts programs is named too.
const STARTS = /child_process|subprocess|exec(?!\()|(?<!\.)exec\(|spawn|\bfork\(|system|popen|proc_open|shell|\.Command\b|\brun\w*\s*\(|%x|\bqx\b|`/;
const PIPED = /\|[^|;\n]*[\s|/&](?:eval|ssh|su|parallel|xargs|source|(?:ba|z|da|k)?sh|fish)(?=\s|$|[;)&])|\|(?:ba|z|da|k)?sh\b/;

class Unreadable extends Error {}

/**
 * `text` with what is only data replaced by `_`: same length, same places. Quoted text without a space stays, since it may be the
 * name of a program or a branch, and so does what a shell may run (`sh -c "…"`, `$(…)`). What can't be read stays as it is: a
 * rule that looks at the result then sees too much, never too little.
 */
export function carried(text) {
  const out = text.split("");
  const hide = (ranges) => {
    for (const [from, to] of ranges) for (let i = from; i < to; i++) out[i] = "_";
  };
  /**
   * The parts from `from` on that aren't `$(…)` or `` `…` ``, which are read as commands. Up to the character `end`,
   * or to the place `to`.
   */
  function parts(from, { end, to = text.length }) {
    const plain = [];
    let begun = from;
    let i = from;
    while (i < to && text[i] !== end) {
      if (text[i] === "\\") i += 2;
      else if (text[i] === "`" || text.startsWith("$(", i)) {
        plain.push([begun, i]);
        i = text[i] === "`" ? read(i + 1, "`") : read(i + 2, ")");
        begun = i;
      } else i++;
    }
    if (end && i >= to) throw new Unreadable();
    plain.push([begun, Math.min(i, to)]);
    return { plain, at: i };
  }
  /** What is between single quotes. `$'…'` may hold `\'`. */
  function single(from, escapes) {
    let i = from;
    while (i < text.length && text[i] !== "'") i += escapes && text[i] === "\\" ? 2 : 1;
    if (i >= text.length) throw new Unreadable();
    return { plain: [[from, i]], at: i };
  }
  /** The text of a `<<` that begins at `from`. Returns the place after its last line. */
  function document(from, { tabs, expands, word, runs }) {
    for (let i = from; i < text.length; ) {
      const next = text.indexOf("\n", i);
      const to = next < 0 ? text.length : next;
      const l = text.slice(i, to);
      if ((tabs ? l.replace(/^\t+/, "") : l) === word) {
        if (!runs) hide(expands ? parts(from, { to: i }).plain : [[from, i]]);
        return to;
      }
      i = to + 1;
    }
    throw new Unreadable();
  }
  /** Reads commands from `i` to the character `end`, and returns the place after it. */
  function read(i, end) {
    let start = i; // of the command that is being read
    let documents = [];
    while (i < text.length) {
      const c = text[i];
      if (c === end) return i + 1;
      const before = out.slice(start, i).join("");
      if (c === "\\") i += 2;
      else if (c === "#" && (i === 0 || /[\s;&|()]/.test(text[i - 1]))) {
        const next = text.indexOf("\n", i);
        const to = next < 0 ? text.length : next;
        hide([[i, to]]);
        i = to;
      } else if (c === "'" || c === '"') {
        const { plain, at } = c === '"' ? parts(i + 1, { end: c }) : single(i + 1, text[i - 1] === "$");
        const inside = text.slice(i + 1, at);
        const runs = CODE.test(before) ? STARTS.test(inside) : /\s-\w*c\s+\$?$/.test(before) || RUNNER.test(before);
        if (/\s/.test(inside) && !runs && !/^[^\n]*forklift(\.mjs)?$/.test(inside)) hide(plain);
        i = at + 1;
      } else if (text.startsWith("<<<", i)) i += 3;
      else if (text.startsWith("<<", i)) {
        const m = /^<<(-?)[ \t]*(\\?)(["']?)([\w.-]+)\3/.exec(text.slice(i));
        if (!m) throw new Unreadable();
        documents.push({ tabs: m[1] !== "", expands: !m[2] && !m[3], word: m[4], runs: SHELL.test(before) });
        i += m[0].length;
      } else if (c === "\n") {
        i++;
        for (const [n, d] of documents.entries()) i = document(n > 0 ? i + 1 : i, d);
        documents = [];
        start = i;
      } else if (c === "(" || c === "`") i = read(i + 1, c === "(" ? ")" : "`");
      else {
        i++;
        if (/[;&|]/.test(c)) start = i;
      }
    }
    if (end || documents.length > 0) throw new Unreadable();
    return i;
  }
  try {
    read(0);
    const left = out.join("");
    // What goes into a shell is run, whatever carries it. Not a pipe that is itself only text.
    return PIPED.test(left) ? text : left;
  } catch (e) {
    if (e instanceof Unreadable) return text;
    throw e;
  }
}
