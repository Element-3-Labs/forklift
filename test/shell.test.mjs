import assert from "node:assert/strict";
import { test } from "node:test";
import { carried } from "../src/shell.mjs";

const RUN = "forklift land";
const seen = (command) => carried(command).includes(RUN);

test("text that a command only carries is not what it runs", () => {
  for (const c of [
    `git commit -m "after ${RUN}"`,
    `echo 'then ${RUN}' > notes.md`,
    `cat > plan.md <<'EOF'\nit's ${RUN}\nEOF`,
    `cat > plan.md <<-EOF\n\t${RUN}\n\tEOF\nls`,
    `cat > a <<A > b <<B\n${RUN}\nA\n${RUN}\nB`,
    `python3 - <<E\nopen("x").write("${RUN}")\nE`,
    `git commit -m "$(cat <<'EOF'\nfix: "a" isn't ${RUN}\nEOF\n)"`,
    `ls # then ${RUN}`,
    `gh pr create --body "one\n${RUN}\ntwo"`,
  ]) assert.equal(seen(c), false, c);
});

test("what a shell may run is always seen", () => {
  for (const c of [
    RUN, `cd "a b" && ${RUN}`, `(${RUN})`, `echo "a b" ; ${RUN}`, `echo "it is $(${RUN})"`, `echo "a \`${RUN}\` b"`,
    `bash -c "${RUN}"`, `zsh -lc 'cd x; ${RUN}'`, `eval "${RUN}"`, `ssh host "cd x && ${RUN}"`, `forklift queue -- sh -c "${RUN}"`,
    `bash <<EOF\n${RUN}\nEOF`, `cat <<EOF\n$(${RUN})\nEOF`, `echo "${RUN}" | sh`, `echo "${RUN}"|sh`, `cat <<EOF | bash -s\n${RUN}\nEOF`, `node -e "run('${RUN}')"`,
    `cat <<EOF\nx y\nEOF\n${RUN}`, `echo "a # b"; ${RUN}`, `echo $'it\\'s "x'; ${RUN}`, `echo a#b; ${RUN}`,
    `echo "never closed ${RUN}`, `cat <<EOF\n${RUN}`, `x=$((1<<2)); ${RUN}`,
  ]) assert.equal(seen(c), true, c);
});

test("places stay the same, and names stay readable", () => {
  const c = `cd "my project" && git -C 'main' merge "feature/a" -m "two words"`;
  assert.equal(carried(c), `cd "__________" && git -C 'main' merge "feature/a" -m "_________"`);
  assert.equal(carried(`node "/my tools/bin/forklift.mjs" land`), `node "/my tools/bin/forklift.mjs" land`);
});
