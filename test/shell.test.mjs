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
    `python3 - <<'E'\nopen("x").write('echo "a b" | sh; ${RUN}')\nE`, `git commit -m "a | sh is ${RUN}"`,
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

test("code given to an interpreter is only a command when it can start a program", () => {
  for (const c of [
    `node -e 'for (const l of lines) if (/bin.${RUN}/.test(l)) console.log(l)'`, `node --input-type=module -e "console.log('${RUN} it')"`,
    `node -e 'const m = /${RUN} (.*)/.exec(process.argv[1]); console.log("the command", m)'`, `python3 -c "print('${RUN} it')"`, `cat a | perl -ne 'print if /${RUN} it/'`, `ruby -e 'puts "${RUN} it"'`,
  ]) assert.equal(seen(c), false, c);
  for (const c of [
    `node -e 'require("child_process").execSync("${RUN}")'`, `node -e 'const c = require("child_process"); c.exec("${RUN}")'`, `php -r 'exec("${RUN} x");'`, `node -e "import('node:child_process').then((c) => c.spawnSync('sh', ['-c', '${RUN}']))"`,
    `python3 -c "import os; os.system('${RUN}')"`, `python3 -c "import subprocess as s; s.call('${RUN}', shell=True)"`,
    `perl -e 'print \`${RUN}\`; 1'`, `ruby -e 'puts %x(${RUN}) + "a b"'`, `osascript -e 'do shell script "${RUN}"'`, `bun -e 'await $\`${RUN}\`; 1'`,
    `node -e "console.log(1, 2)"; ${RUN}`, `node -e "console.log(1, '$(${RUN})')"`, `bash -c "node -e 'let a = 1'; ${RUN}"`,
  ]) assert.equal(seen(c), true, c);
});

test("places stay the same, and names stay readable", () => {
  const c = `cd "my project" && git -C 'main' merge "feature/a" -m "two words"`;
  assert.equal(carried(c), `cd "__________" && git -C 'main' merge "feature/a" -m "_________"`);
  assert.equal(carried(`node "/my tools/bin/forklift.mjs" land`), `node "/my tools/bin/forklift.mjs" land`);
});
