import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { afterEach, beforeEach, describe, test } from 'node:test';
import { findScopeProblem, isTaskAnalysis } from '../lib/scope.mjs';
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
  test('an estimate without task.md written in the turn is named for the log', () => {
    assert.equal(findScopeProblem({ prompt: ANALYSIS, answer: 'Около 6 часов.', commands: [] }), 'estimate-without-task-md');
    assert.equal(findScopeProblem({ prompt: ANALYSIS, answer: 'Около 6 часов.', commands: [RECORDED] }), null);
  });

  test('a long answer to an analysis is named for the log unless the owner asked for details', () => {
    const long = `Около 6 часов. ${'Подробности. '.repeat(100)}`;
    assert.equal(findScopeProblem({ prompt: ANALYSIS, answer: long, commands: [RECORDED] }), 'too-long');
    assert.equal(findScopeProblem({ prompt: `${ANALYSIS}, подробно`, answer: long, commands: [RECORDED] }), null);
  });

  test('other messages are left alone', () => {
    assert.equal(findScopeProblem({ prompt: 'закоммить', answer: 'x'.repeat(5000), commands: [] }), null);
  });

  test('an estimate counts as asked only when the owner asks for one', () => {
    ['оцени задачу', 'Оцените, пожалуйста', 'оціни', 'дай оценку', 'нужна оценка по карточке', 'сколько времени займёт?', 'estimate this'].forEach(
      (prompt) => assert.equal(isTaskAnalysis(prompt), true, prompt),
    );
    ['почему ты делаешь оценки', 'ты оцениваешь неправильно', 'оценка была завышена', 'why do you estimate everything'].forEach((prompt) =>
      assert.equal(isTaskAnalysis(prompt), false, prompt),
    );
  });

  test('the Stop hook never blocks and logs a broken rule only in a project with SDS', () => {
    const repo = createRepo(path.join(sandbox.workRoot, 'app'));
    writeRegistry(sandbox, { projects: { demo: projectEntry({ firstCommits: firstCommitsOf(repo) }) } });
    fs.mkdirSync(sdsDirFor(sandbox, 'demo'), { recursive: true });
    const logPath = path.join(sandbox.configRoot, 'sds', 'scope-log.jsonl');
    const readLog = () => (fs.existsSync(logPath) ? fs.readFileSync(logPath, 'utf8').trim().split('\n').map((line) => JSON.parse(line)) : []);
    /** @param {string} transcriptPath @param {Record<string, unknown>} [extra] */
    const stop = (transcriptPath, extra = {}) =>
      runSds({ sandbox, args: ['stop'], stdin: JSON.stringify({ transcript_path: transcriptPath, cwd: repo, ...extra }) }).stdout.trim();

    const prompts = [ANALYSIS, `${ANALYSIS}, подробно`, 'оцени задачу', 'почему ты делаешь оценки', 'закоммить', ''];
    const answers = ['', 'Около 6 часов.', 'x'.repeat(5000), `Около 6 часов. ${'Подробности. '.repeat(100)}`];
    const commandSets = [[], [RECORDED]];
    prompts.forEach((prompt) =>
      answers.forEach((answer) =>
        commandSets.forEach((commands) => {
          const transcriptPath = writeTranscript([userEntry(prompt), assistantEntry('', commands), assistantEntry(answer)]);
          assert.equal(stop(transcriptPath), '', `${prompt} / ${answer.slice(0, 20)}`);
          assert.equal(stop(transcriptPath, { last_assistant_message: answer }), '');
        }),
      ),
    );

    fs.rmSync(logPath, { force: true });
    const estimatePath = writeTranscript([userEntry('старый вопрос'), assistantEntry('ok'), userEntry(ANALYSIS), assistantEntry('Около 6 часов.')]);
    assert.equal(stop(estimatePath), '');
    assert.deepEqual(
      readLog().map((entry) => [entry.project, entry.problem]),
      [['demo', 'estimate-without-task-md']],
    );
    assert.equal(stop(estimatePath, { stop_hook_active: true }), '');
    assert.equal(stop(estimatePath, { cwd: createRepo(path.join(sandbox.workRoot, 'no-sds')) }), '');
    const plainFolder = path.join(sandbox.root, 'plain');
    fs.mkdirSync(plainFolder);
    assert.equal(stop(estimatePath, { cwd: plainFolder }), '');
    assert.equal(readLog().length, 1);

    const recordedPath = writeTranscript([userEntry(ANALYSIS), assistantEntry('', [RECORDED]), assistantEntry('Около 6 часов.')]);
    assert.equal(stop(recordedPath), '');
    assert.equal(readLog().length, 1);
  });

  test('the prompt hook gives the scope rule for an analysis in a project with SDS', () => {
    const repo = createRepo(path.join(sandbox.workRoot, 'app'));
    writeRegistry(sandbox, { projects: { demo: projectEntry({ firstCommits: firstCommitsOf(repo) }) } });
    fs.mkdirSync(sdsDirFor(sandbox, 'demo'), { recursive: true });
    /** @param {string} prompt */
    const context = (prompt) => runSds({ sandbox, args: ['prompt-context'], stdin: JSON.stringify({ prompt, cwd: repo }) }).stdout.trim();
    assert.match(JSON.parse(context(ANALYSIS)).hookSpecificOutput.additionalContext, /check its whole scope yourself/u);
    assert.doesNotMatch(JSON.parse(context('закоммить')).hookSpecificOutput.additionalContext, /check its whole scope yourself/u);
  });
});
