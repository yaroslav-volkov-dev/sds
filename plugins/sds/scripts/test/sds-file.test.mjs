import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { afterEach, beforeEach, describe, test } from 'node:test';
import { SCRIPT_PATH, createSandbox, runSds, sdsDirFor } from './helpers.mjs';

/** @type {import('./helpers.mjs').Sandbox} */
let sandbox;
/** @type {string} */
let sdsDir;

beforeEach(() => {
  sandbox = createSandbox();
  sdsDir = sdsDirFor(sandbox, 'demo');
  fs.mkdirSync(path.join(sdsDir, 'features'), { recursive: true });
  fs.writeFileSync(path.join(sdsDir, 'features', 'index.md'), '| Feature | Folder |\n|---|---|\n| Water | `water/` |\n');
});

afterEach(() => {
  sandbox.dispose();
});

/** @param {string} rel */
const sdsPath = (rel) => path.join(sdsDir, rel);

/** @param {string} rel */
const readSds = (rel) => fs.readFileSync(sdsPath(rel), 'utf8');

/** @param {string[]} args @param {string} stdin */
const run = (args, stdin) => runSds({ sandbox, args, stdin });

const TASK = '# 01 — Water counter\n\n**Status:** in work\nSize: Medium · Risk: Safe — one screen\n\nThe counter jumps after midnight.\n';

describe('the SDS write, append and edit commands', () => {
  test('write creates a checked file, and refuses one that breaks the rules without writing it', () => {
    const created = run(['write', sdsPath('features/water/tasks/01-counter/task.md')], TASK);
    assert.equal(created.exitCode, 0, created.stderr);
    assert.match(created.stdout, /features\/water\/tasks\/01-counter\/task\.md: created/u);
    assert.equal(readSds('features/water/tasks/01-counter/task.md'), TASK);

    const refused = run(['write', sdsPath('features/water/tasks/02-goal/task.md')], '# 02 — Goal\n');
    assert.equal(refused.exitCode, 1);
    assert.match(refused.stderr, /size and risk/u);
    assert.equal(fs.existsSync(sdsPath('features/water/tasks/02-goal/task.md')), false);
  });

  test('append adds to the end on a new line', () => {
    fs.writeFileSync(sdsPath('logbook.md'), '# Logbook');
    const result = run(['append', sdsPath('logbook.md')], '## 2026-12-10 — Decided\n');
    assert.equal(result.exitCode, 0, result.stderr);
    assert.equal(readSds('logbook.md'), '# Logbook\n## 2026-12-10 — Decided\n');
  });

  test('edit replaces each block once, and refuses a missing or repeated old text', () => {
    run(['write', sdsPath('features/water/tasks/01-counter/task.md')], TASK);
    const blocks = '<<<<<<< OLD\n**Status:** in work\n=======\n**Status:** in review\n>>>>>>> NEW\n<<<<<<< OLD\njumps\n=======\njumped\n>>>>>>> NEW\n';
    const edited = run(['edit', sdsPath('features/water/tasks/01-counter/task.md')], blocks);
    assert.equal(edited.exitCode, 0, edited.stderr);
    assert.match(readSds('features/water/tasks/01-counter/task.md'), /\*\*Status:\*\* in review[\s\S]*jumped after midnight/u);

    const missing = run(['edit', sdsPath('features/water/tasks/01-counter/task.md')], '<<<<<<< OLD\nnot there\n=======\nx\n>>>>>>> NEW\n');
    assert.equal(missing.exitCode, 1);
    assert.match(missing.stderr, /not in the file/u);

    fs.writeFileSync(sdsPath('logbook.md'), 'a\nb\na\n');
    const repeated = run(['edit', sdsPath('logbook.md')], '<<<<<<< OLD\na\n=======\nc\n>>>>>>> NEW\n');
    assert.equal(repeated.exitCode, 1);
    assert.match(repeated.stderr, /occurs 2 times/u);
    assert.equal(run(['edit', sdsPath('logbook.md'), '--all'], '<<<<<<< OLD\na\n=======\nc\n>>>>>>> NEW\n').exitCode, 0);
    assert.equal(readSds('logbook.md'), 'c\nb\nc\n');
  });

  test('edit keeps Windows line endings of the file', () => {
    fs.writeFileSync(sdsPath('logbook.md'), 'one\r\ntwo\r\n');
    assert.equal(run(['edit', sdsPath('logbook.md')], '<<<<<<< OLD\none\ntwo\n=======\none\nthree\n>>>>>>> NEW\n').exitCode, 0);
    assert.equal(readSds('logbook.md'), 'one\r\nthree\r\n');
  });

  test('the commands write only inside SDS and refuse broken text', () => {
    const outside = run(['write', path.join(sandbox.workRoot, 'app', 'notes.md')], 'x\n');
    assert.equal(outside.exitCode, 1);
    assert.match(outside.stderr, /not inside an SDS folder/u);
    const broken = run(['write', sdsPath('logbook.md')], 'Р��шення\n');
    assert.equal(broken.exitCode, 1);
    assert.match(broken.stderr, /not UTF-8/u);
  });

  test('no text writes nothing, and write rewrites an existing file only with --replace', () => {
    fs.writeFileSync(sdsPath('logbook.md'), '# Logbook\n## 2026-12-01 — Kept\n');
    ['write', 'append'].forEach((mode) => {
      const empty = run([mode, sdsPath('logbook.md')], '');
      assert.equal(empty.exitCode, 1);
      assert.match(empty.stderr, /no text on stdin/u);
    });
    const rewrite = run(['write', sdsPath('logbook.md')], '# New\n');
    assert.equal(rewrite.exitCode, 1);
    assert.match(rewrite.stderr, /--replace/u);
    assert.equal(readSds('logbook.md'), '# Logbook\n## 2026-12-01 — Kept\n');
    assert.equal(run(['write', sdsPath('logbook.md'), '--replace'], '# New\n').exitCode, 0);
    assert.equal(readSds('logbook.md'), '# New\n');
  });

  test('edit refuses text that holds a marker line or lies outside the blocks', () => {
    fs.writeFileSync(sdsPath('notes.md'), 'Title\n=======\nbody\n');
    [
      '<<<<<<< OLD\nTitle\n=======\nbody\n=======\nNew\n>>>>>>> NEW\n',
      '<<<<<<< OLD\nbody\n=======\na\n<<<<<<< OLD\n>>>>>>> NEW\n',
      'stray line\n<<<<<<< OLD\nbody\n=======\nb\n>>>>>>> NEW\n',
      '<<<<<<< OLD\nbody\n=======\nb\n>>>>>>> NEW\nleft over\n',
    ].forEach((input) => {
      const result = run(['edit', sdsPath('notes.md')], input);
      assert.equal(result.exitCode, 1, input);
      assert.match(result.stderr, /marker line/u);
    });
    assert.equal(readSds('notes.md'), 'Title\n=======\nbody\n');
  });

  test('a task folder starts with its task.md', () => {
    const early = run(['append', sdsPath('features/water/tasks/02-goal/logbook.md')], '## 2026-12-10 — Started\n');
    assert.equal(early.exitCode, 1);
    assert.match(early.stderr, /write its task\.md first/u);
    assert.equal(fs.existsSync(sdsPath('features/water/tasks/02-goal')), false);
  });

  test('append keeps Windows line endings, and a refusal carries the one-change hint', () => {
    fs.writeFileSync(sdsPath('logbook.md'), 'a\r\nb\r\n');
    assert.equal(run(['append', sdsPath('logbook.md')], 'x\ny\n').exitCode, 0);
    assert.equal(readSds('logbook.md'), 'a\r\nb\r\nx\r\ny\r\n');
    const sourceNamed = run(['write', sdsPath('features/water/tasks/03-review-fixes/task.md')], TASK);
    assert.equal(sourceNamed.exitCode, 1);
    assert.match(sourceNamed.stderr, /One change because/u);
  });

  test('the commands pass the shell check only from the Bash tool', () => {
    const command = `node "${SCRIPT_PATH}" append ${sdsPath('logbook.md')} <<'EOF'\n## x\nEOF`;
    /** @param {string} tool */
    const hook = (tool) => run(['pre-tool-use'], JSON.stringify({ tool_name: tool, tool_input: { command } })).stdout.trim();
    assert.equal(hook('Bash'), '');
    assert.equal(JSON.parse(hook('PowerShell')).hookSpecificOutput.permissionDecision, 'deny');
  });

  test('Write and Edit into SDS are refused with the commands to use; files elsewhere are left alone', () => {
    /** @param {string} toolName @param {Record<string, unknown>} toolInput */
    const hook = (toolName, toolInput) => run(['pre-tool-use'], JSON.stringify({ tool_name: toolName, tool_input: toolInput })).stdout.trim();
    const refused = JSON.parse(hook('Edit', { file_path: sdsPath('logbook.md'), old_string: 'a', new_string: 'b' }));
    assert.equal(refused.hookSpecificOutput.permissionDecision, 'deny');
    assert.match(refused.hookSpecificOutput.permissionDecisionReason, /write\|append\|edit <file>/u);
    assert.equal(refused.systemMessage, undefined);
    assert.equal(hook('Write', { file_path: path.join(sandbox.workRoot, 'app', 'a.ts'), content: 'x' }), '');
    const viaCommand = `node "${SCRIPT_PATH}" append ${sdsPath('logbook.md')} <<'EOF'\n## 2026-12-10 — x\nEOF`;
    assert.equal(hook('Bash', { command: viaCommand }), '');
  });
});
