// What the tests of the limit share: a project whose command leaves tests for later.
import { ok, setup } from "./helpers.mjs";

// A project's own command, in the language of its choice: `slow-*` takes too long, what is in `$FORKLIFT_FAILED` always runs.
export const PICK = `for t in own slow-a slow-b; do
  if test -n "$FORKLIFT_LIMIT" && test "\${t#slow}" != "$t" && ! echo "$FORKLIFT_FAILED" | grep -qx "$t"; then printf 'later\\t%s\\tcore.txt\\n' $t >> "$FORKLIFT_REPORT"; continue; fi
  printf 'run\\t%s\\tcore.txt\\n' $t >> "$FORKLIFT_REPORT"
  echo "$t limit=$FORKLIFT_LIMIT failed=$(echo $FORKLIFT_FAILED)" >> "$LOG"
  if test -e "broken-$t"; then printf 'failed\\t%s\\t1\\n' $t >> "$FORKLIFT_REPORT"; exit 1; fi
  test -e mute || printf 'passed\\t%s\\t1\\n' $t >> "$FORKLIFT_REPORT"
done
`;
export const base = { flow: true, landLimit: 60, tasks: { pick: { run: "sh ./pick.sh", inputs: ["."] }, all: { run: "true" } }, check: ["pick"], full: ["all"] };

/** A project with a release, and a task there with one commit. */
export function open(t, more = {}, files = {}) {
  const p = setup(t, { ...base, ...more });
  p.commit(p.root, "pick.sh", PICK);
  for (const [f, text] of Object.entries(files)) p.commit(p.root, f, text);
  ok(p.w(p.root, "release", "new", "1.0.0"));
  const dir = ok(p.w(p.root, "take", "feature/a"));
  p.commit(dir, "a.txt", "a");
  return { p, dir, land: (...args) => p.w(dir, "land", "--to=release/1.0.0", ...args) };
}
export const later = (p) => p.w(p.root, "status").stdout.match(/^later .*$/m)?.[0];
