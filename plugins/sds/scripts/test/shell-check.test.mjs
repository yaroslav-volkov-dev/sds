import assert from 'node:assert/strict';
import path from 'node:path';
import { afterEach, beforeEach, describe, test } from 'node:test';
import { createSandbox, runSds } from './helpers.mjs';

/** @type {import('./helpers.mjs').Sandbox} */
let sandbox;

beforeEach(() => {
  sandbox = createSandbox();
});

afterEach(() => {
  sandbox.dispose();
});

/** @param {string} command @param {{ tool?: string, cwd?: string }} [options] */
const runShell = (command, { tool = 'Bash', cwd } = {}) => {
  const result = runSds({ sandbox, args: ['pre-tool-use'], stdin: JSON.stringify({ tool_name: tool, tool_input: { command }, cwd }) });
  assert.equal(result.exitCode, 0);
  return result.stdout.trim() === '' ? null : JSON.parse(result.stdout);
};

/** @param {string} command @param {{ tool?: string, cwd?: string }} [options] */
const assertRefused = (command, options) => {
  const answer = runShell(command, options);
  assert.ok(answer, `expected a refusal for: ${command}`);
  assert.equal(answer.hookSpecificOutput.permissionDecision, 'deny');
  assert.match(answer.hookSpecificOutput.permissionDecisionReason, /shell-write-into-sds/u);
};

/** @param {string} command @param {{ tool?: string, cwd?: string }} [options] */
const assertPasses = (command, options) => assert.equal(runShell(command, options), null, `expected no refusal for: ${command}`);

describe('the SDS shell check', () => {
  test('refuses every way of writing into an SDS folder', () => {
    const sandboxSds = path.join(sandbox.configRoot, 'sds', 'demo', 'logbook.md');
    [
      "cat > ~/.claude/sds/demo/features/index.md <<'EOF'\n# Features\nEOF",
      'echo "## 2026-12-10 — x" >> "$HOME/.claude/sds/demo/logbook.md"',
      `printf 'x' > ${sandboxSds}`,
      'echo x | tee -a ~/.claude/sds/demo/logbook.md',
      "sed -i 's/a/b/' ~/.claude/sds/demo/logbook.md",
      'python3 -c "open(r\'C:\\Users\\me\\.claude\\sds\\demo\\a.md\', \'w\').write(\'x\')"',
      'node -e "require(\'fs\').writeFileSync(process.env.HOME + \'/.claude/sds/demo/a.md\', \'x\')"',
      'cd ~/.claude/sds/demo && echo x > logbook.md',
      'mkdir -p ~/.claude/sds/demo/features/water/tasks/01-counter',
      'cp /tmp/task.md ~/.claude/sds/demo/features/water/tasks/01-counter/task.md',
      'rtk rm -rf /c/Users/me/.claude/sds/demo/features/water',
      'find ~/.claude/sds/demo -name "*.tmp" -delete',
      'echo x > repo/.claude/sds/logbook.md',
      'echo x > "$CLAUDE_CONFIG_DIR/sds/demo/logbook.md"',
    ].forEach((command) => assertRefused(command));
  });

  test('refuses PowerShell writes the same way', () => {
    [
      'Set-Content -Path "$env:USERPROFILE\\.claude\\sds\\demo\\logbook.md" -Value "x"',
      '"x" | Out-File -FilePath C:\\Users\\me\\.claude\\sds\\demo\\logbook.md -Append',
      'New-Item -ItemType Directory -Force C:\\Users\\me\\.claude\\sds\\demo\\features\\water',
      'Copy-Item C:\\temp\\task.md -Destination C:\\Users\\me\\.claude\\sds\\demo\\task.md',
    ].forEach((command) => assertRefused(command, { tool: 'PowerShell' }));
  });

  test('refuses .NET file calls, downloads and unpacking into SDS', () => {
    [
      '[System.IO.File]::WriteAllText("C:\\Users\\me\\.claude\\sds\\demo\\a.md",\'x\')',
      '[IO.File]::AppendAllText("C:\\Users\\me\\.claude\\sds\\demo\\logbook.md",\'x\')',
      'Invoke-WebRequest -Uri https://example.com/a.md -OutFile C:\\Users\\me\\.claude\\sds\\demo\\a.md',
      'Expand-Archive -Path C:\\temp\\a.zip -DestinationPath C:\\Users\\me\\.claude\\sds\\demo',
    ].forEach((command) => assertRefused(command, { tool: 'PowerShell' }));
    [
      'curl -o ~/.claude/sds/demo/a.md https://example.com/a.md',
      'wget -P ~/.claude/sds/demo https://example.com/a.md',
      'unzip -d ~/.claude/sds/demo /tmp/a.zip',
    ].forEach((command) => assertRefused(command));
  });

  test('refuses a heredoc script, a variable target and a folder change', () => {
    [
      "python3 - <<'EOF'\nopen('/c/Users/me/.claude/sds/demo/a.md', 'w').write('x')\nEOF",
      "node <<'EOF'\nrequire('fs').writeFileSync(process.env.HOME + '/.claude/sds/demo/a.md', 'x')\nEOF",
      'SDS=~/.claude/sds/demo; echo x >> $SDS/logbook.md',
      'for f in ~/.claude/sds/demo/*.md; do echo x >> "$f"; done',
      '(cd ~/.claude/sds/demo && echo x > logbook.md)',
    ].forEach((command) => assertRefused(command));
    [
      '$p = "C:\\Users\\me\\.claude\\sds\\demo\\logbook.md"; Add-Content -Path $p -Value x',
      "Push-Location C:\\Users\\me\\.claude\\sds\\demo; 'x' > logbook.md",
    ].forEach((command) => assertRefused(command, { tool: 'PowerShell' }));
  });

  test('takes the destination of a copy from its flag, and a move out of SDS as a change of SDS', () => {
    [
      'cp -t ~/.claude/sds/demo /tmp/a.md',
      'cp --target-directory=~/.claude/sds/demo /tmp/a.md',
      'mv ~/.claude/sds/demo/features/water /tmp/water',
    ].forEach((command) => assertRefused(command));
    [
      'Copy-Item -Path C:\\temp\\a.md -Destination C:\\Users\\me\\.claude\\sds\\demo\\a.md',
      'Move-Item -Path C:\\temp\\a.md -Destination C:\\Users\\me\\.claude\\sds\\demo\\a.md',
      'Move-Item -Path C:\\Users\\me\\.claude\\sds\\demo\\logbook.md -Destination C:\\temp\\logbook.md',
    ].forEach((command) => assertRefused(command, { tool: 'PowerShell' }));
    assertPasses('Copy-Item -Path C:\\Users\\me\\.claude\\sds\\demo\\logbook.md -Destination C:\\temp\\x.md', { tool: 'PowerShell' });
  });

  test('checks the command find runs, and a command fed SDS through a pipe', () => {
    [
      "find ~/.claude/sds/demo -name '*.tmp' -exec rm {} \\;",
      "find ~/.claude/sds/demo -name '*.md' -exec sed -i 's/a/b/' {} +",
      "ls ~/.claude/sds/demo/*.md | xargs sed -i 's/a/b/'",
    ].forEach((command) => assertRefused(command));
    assertPasses("find ~/.claude/sds/demo -name '*.md' -exec grep -l backend {} +");
  });

  test('lets binary client files into client-materials, but not Markdown or archives', () => {
    [
      'cp ~/Downloads/brief.pdf ~/.claude/sds/demo/client-materials/',
      'curl -o ~/.claude/sds/demo/client-materials/brief.pdf https://example.com/brief.pdf',
    ].forEach((command) => assertPasses(command));
    [
      'Copy-Item -Path C:\\temp\\logo.png -Destination C:\\Users\\me\\.claude\\sds\\demo\\client-materials\\',
      'Invoke-WebRequest -Uri https://example.com/photo.jpg -OutFile C:\\Users\\me\\.claude\\sds\\demo\\client-materials\\photo.jpg',
    ].forEach((command) => assertPasses(command, { tool: 'PowerShell' }));
    [
      'cp /tmp/notes.md ~/.claude/sds/demo/client-materials/',
      'unzip -d ~/.claude/sds/demo/client-materials /tmp/brief.zip',
    ].forEach((command) => assertRefused(command));
  });

  test('the refusal tells where binary client files go', () => {
    const answer = runShell('rm ~/.claude/sds/demo/logbook.md');
    assert.match(answer.hookSpecificOutput.permissionDecisionReason, /Binary client files .* client-materials\/ with cp or Copy-Item\./u);
    assert.match(answer.hookSpecificOutput.permissionDecisionReason, /write\|append\|edit <file>/u);
  });

  test('a relative write counts when the session already works inside an SDS folder', () => {
    assertRefused('echo x > logbook.md', { cwd: path.join(sandbox.configRoot, 'sds', 'demo') });
    assertPasses('echo x > logbook.md', { cwd: sandbox.workRoot });
  });

  test('lets reading SDS and writing elsewhere through', () => {
    [
      'cat ~/.claude/sds/demo/logbook.md',
      'grep -rn backend ~/.claude/sds/demo > /tmp/found.txt 2>&1',
      'ls ~/.claude/sds/demo 2>/dev/null',
      'cp ~/.claude/sds/demo/logbook.md /tmp/logbook.md',
      'Get-Content C:\\Users\\me\\.claude\\sds\\demo\\logbook.md | Out-File C:\\temp\\copy.md',
      "cat > /tmp/note.md <<'EOF'\nrm -rf ~/.claude/sds/demo\nEOF",
      'cd ~/.claude/sds/demo && cd /tmp && echo x > note.md',
      'echo hi > /tmp/x.txt',
      'git commit -m "Move notes"',
    ].forEach((command) => assertPasses(command));
  });

  test('lets through commands that name SDS only in text or in another segment', () => {
    [
      "sed -i 's/foo/bar/' src/app.ts && cat ~/.claude/sds/demo/logbook.md",
      'npx eslint . --fix && node scripts/build.mjs; ls ~/.claude/sds/demo',
      'git commit -m "docs: shell writes -> ~/.claude/sds are refused"',
      'grep -rn "> ~/.claude/sds" plugins/',
      'rg -n "tee .claude/sds|rm .claude/sds"',
    ].forEach((command) => assertPasses(command));
    [
      "git commit -m @'\nfix: paths\n\n- Move legacy .claude/sds\n'@",
      "Add-Content .gitignore '.claude/sds/'",
      'Add-Content -Path .git\\info\\exclude -Value ".claude/sds/"',
    ].forEach((command) => assertPasses(command, { tool: 'PowerShell' }));
  });

  test('other tools are left to the write check', () => {
    assert.equal(runSds({ sandbox, args: ['pre-tool-use'], stdin: JSON.stringify({ tool_name: 'Read', tool_input: { file_path: '/x' } }) }).stdout, '');
  });
});
