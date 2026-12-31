// What forklift says begins with its sign and the branch it is about: the person, who follows several agents, sees whose words these are.
// Left out: what programs read (the folder of `take`, `env`, the hook's JSON), and the documents (`help`, `guide`).
let about = null;

export const SIGN = "🦺";
export const setAbout = (branch) => {
  about = branch;
};
export const aboutNow = () => about;

/** The sign at the start of a line, to find what comes after it. */
export const SIGNED = new RegExp(`^\\s*${SIGN} \\S+ · `, "u");

/** `text` with the sign before its first line, and before each line that agents show by itself (`**TASK COMPLETED**`). Progress lines have it already. */
export function sign(text, branch = about) {
  if (!branch) return text;
  let first = true;
  return text
    .split("\n")
    .map((l) => {
      const now = l.trim() !== "" && (first || /^(?:🙋\s*)?\*\*[A-Z]/u.test(l));
      if (l.trim() !== "") first = false;
      return now && !l.trimStart().startsWith(SIGN) ? `${SIGN} ${branch} · ${l}` : l;
    })
    .join("\n");
}

/** `text` for a stream: signed, except in a terminal, where the person ran the command and knows whose words these are. */
export const signFor = (stream, text, branch) => (stream.isTTY ? text : sign(text, branch));

/** Signs what `console` says from now on. `once`: a list in several calls, signed at its top. */
export function signConsole(branch, { once = false } = {}) {
  setAbout(branch);
  let said = false;
  for (const [name, stream] of [["log", process.stdout], ["error", process.stderr]]) {
    const plain = console[name].bind(console);
    console[name] = (...args) => {
      if (typeof args[0] !== "string" || (once && said)) return plain(...args);
      said = true;
      plain(signFor(stream, args[0]), ...args.slice(1));
    };
  }
}
