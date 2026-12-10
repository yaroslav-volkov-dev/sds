import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { afterEach, beforeEach, describe, test } from 'node:test';
import { findScopeProblem } from '../lib/scope.mjs';
import { createRepo, createSandbox, firstCommitsOf, projectEntry, runSds, sdsDirFor, writeRegistry } from './helpers.mjs';

/** @type {import('./helpers.mjs').Sandbox} */
let sandbox;

beforeEach(() => {
  sandbox = createSandbox();
});

afterEach(() => {
  sandbox.dispose();
});

const ANALYSIS = 'разбери https://trello.com/c/DRZ0v2gy/160-events';
const RECORDED = `node "C:/x/plugins/sds/scripts/sds.mjs" write ~/.claude/sds/demo/features/experts/tasks/15-events/task.md <<'EOF'`;

/** @param {Array<Record<string, unknown>>} entries */
const writeTranscript = (entries) => {
  const transcriptPath = path.join(sandbox.root, 'transcript.jsonl');
  fs.writeFileSync(transcriptPath, entries.map((entry) => JSON.stringify(entry)).join('\n'));
  return transcriptPath;
};

/** @param {string} text */
const userEntry = (text) => ({ type: 'user', message: { role: 'user', content: text } });

/** @param {string} text @param {string[]} [commands] */
const assistantEntry = (text, commands = []) => ({
  type: 'assistant',
  message: {
    role: 'assistant',
    content: [
      ...commands.map((command) => ({ type: 'tool_use', name: 'Bash', input: { command } })),
      ...(text === '' ? [] : [{ type: 'text', text }]),
    ],
  },
});

describe('the task scope check', () => {
  test('an estimate without task.md written in the turn goes back', () => {
    assert.match(findScopeProblem({ prompt: ANALYSIS, answer: 'Около 6 часов.', commands: [] }) ?? '', /wrote no task\.md/u);
    assert.equal(findScopeProblem({ prompt: ANALYSIS, answer: 'Около 6 часов.', commands: [RECORDED] }), null);
  });

  test('a long answer to an analysis goes back unless the owner asked for details', () => {
    const long = `Около 6 часов. ${'Подробности. '.repeat(100)}`;
    assert.match(findScopeProblem({ prompt: ANALYSIS, answer: long, commands: [RECORDED] }) ?? '', /characters/u);
    assert.equal(findScopeProblem({ prompt: `${ANALYSIS}, подробно`, answer: long, commands: [RECORDED] }), null);
  });

  test('other messages are left alone', () => {
    assert.equal(findScopeProblem({ prompt: 'закоммить', answer: 'x'.repeat(5000), commands: [] }), null);
  });

  test('the Stop hook reads the turn from the transcript, blocks only once, and only in a project with SDS', () => {
    const repo = createRepo(path.join(sandbox.workRoot, 'app'));
    writeRegistry(sandbox, { projects: { demo: projectEntry({ firstCommits: firstCommitsOf(repo) }) } });
    fs.mkdirSync(sdsDirFor(sandbox, 'demo'), { recursive: true });
    const transcriptPath = writeTranscript([userEntry('старый вопрос'), assistantEntry('ok'), userEntry(ANALYSIS), assistantEntry('Около 6 часов.')]);
    /** @param {Record<string, unknown>} extra */
    const stop = (extra) => runSds({ sandbox, args: ['stop'], stdin: JSON.stringify({ transcript_path: transcriptPath, cwd: repo, ...extra }) }).stdout.trim();
    assert.equal(JSON.parse(stop({})).decision, 'block');
    assert.equal(stop({ stop_hook_active: true }), '');
    assert.equal(stop({ cwd: createRepo(path.join(sandbox.workRoot, 'no-sds')) }), '');
    const plainFolder = path.join(sandbox.root, 'plain');
    fs.mkdirSync(plainFolder);
    assert.equal(stop({ cwd: plainFolder }), '');

    const recordedPath = writeTranscript([userEntry(ANALYSIS), assistantEntry('', [RECORDED]), assistantEntry('Около 6 часов.')]);
    assert.equal(runSds({ sandbox, args: ['stop'], stdin: JSON.stringify({ transcript_path: recordedPath, cwd: repo }) }).stdout.trim(), '');
  });

  test('the prompt hook gives the scope rule for an analysis in a project with SDS', () => {
    const repo = createRepo(path.join(sandbox.workRoot, 'app'));
    writeRegistry(sandbox, { projects: { demo: projectEntry({ firstCommits: firstCommitsOf(repo) }) } });
    fs.mkdirSync(sdsDirFor(sandbox, 'demo'), { recursive: true });
    /** @param {string} prompt */
    const context = (prompt) => runSds({ sandbox, args: ['prompt-context'], stdin: JSON.stringify({ prompt, cwd: repo }) }).stdout.trim();
    assert.match(JSON.parse(context(ANALYSIS)).hookSpecificOutput.additionalContext, /check its whole scope yourself/u);
    assert.equal(context('закоммить'), '');
  });
});
