import assert from "node:assert/strict";
import { test } from "node:test";
import { parse, widest } from "../src/report.mjs";
import { ok, setup } from "./helpers.mjs";

const none = { state: "/none" };
const ran = (seconds, ...lines) => ({ seconds, report: parse(lines.map((l) => l.join("\t")).join("\n")) });
const queue = ["run", "queue", "src/Player.tsx"];
const two = [queue, ["run", "radio", "src/Player.tsx", "src/radio.ts"], ["passed", "queue", 100], ["passed", "radio", 80]];

test("the file that asked for the most test time is named, when the tests took long", () => {
  assert.match(widest(none, [ran(130, ...two)], null), /^src\/Player\.tsx asks for 2 tests, 3 min of test time\./);
  assert.equal(widest(none, [ran(119, ...two)], null), "", "under two minutes");
  assert.match(widest(none, [ran(70, ...two)], 60), /^src\/Player\.tsx/, "over the limit");
  assert.equal(widest(none, [ran(130, ...two)], 200), "", "within the limit");
  assert.match(widest(none, [ran(5, queue, ["later", "radio", "src/Player.tsx"], ["passed", "queue", 5])], 60), /asks for 2 tests/, "those left for later count too");
});

test("without reasons, or for a single test, nothing is said", () => {
  assert.equal(widest(none, [ran(500, ["run", "queue"], ["run", "radio"], ["passed", "queue", 100], ["passed", "radio", 80])], null), "");
  assert.equal(widest(none, [ran(500, queue, ["passed", "queue", 500])], null), "");
  assert.equal(widest(none, [ran(500), { seconds: 500 }], null), "", "a command that reports nothing");
});

test("land names it, and the stats list the files that cost the most", (t) => {
  const line = (l) => `printf '${l.join("\\t")}\\n' >> "$FORKLIFT_REPORT"`;
  const p = setup(t, { flow: true, landLimit: 1, tasks: { pick: { run: `${two.map(line).join("; ")}; sleep 1.2` } }, check: ["pick"] });
  ok(p.w(p.root, "release", "new", "1.0.0"));
  const dir = ok(p.w(p.root, "take", "feature/a"));
  p.commit(dir, "a.txt", "a");
  assert.match(ok(p.w(dir, "land", "--to=release/1.0.0")), /^src\/Player\.tsx asks for 2 tests, 3 min of test time/m);
  assert.match(ok(p.w(p.root, "stats")), /cost the most test time\n +3 min {2}src\/Player\.tsx \(2 tests run\)\n +1 min {2}src\/radio\.ts \(1 test run\)/);
});
