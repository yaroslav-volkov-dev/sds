import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { afterEach, beforeEach, describe, test } from 'node:test';
import { fillTerms, TERMS } from '../lib/language.mjs';
import { stateAfterAnswer } from '../lib/work-order.mjs';
import { createRepo, createSandbox, firstCommitsOf, projectEntry, readRegistry, runSds, sdsDirFor, writeRegistry } from './helpers.mjs';

/** @type {import('./helpers.mjs').Sandbox} */
let sandbox;
/** @type {string} */
let repo;

beforeEach(() => {
  sandbox = createSandbox();
  repo = createRepo(path.join(sandbox.workRoot, 'app'));
  writeRegistry(sandbox, { projects: { demo: projectEntry({ firstCommits: firstCommitsOf(repo) }) } });
  fs.mkdirSync(sdsDirFor(sandbox, 'demo'), { recursive: true });
});

afterEach(() => {
  sandbox.dispose();
});

/** @param {string[]} args */
const language = (...args) => runSds({ sandbox, args: ['language', ...args] });

/** @param {string} prompt */
const contextFor = (prompt) => {
  const output = runSds({ sandbox, args: ['prompt-context'], stdin: JSON.stringify({ session_id: 's', cwd: repo, prompt }) }).stdout.trim();
  return output === '' ? '' : JSON.parse(output).hookSpecificOutput.additionalContext;
};

describe('the plugin language', () => {
  test('English is in force while none is chosen, and the command says so', () => {
    const shown = language();
    assert.equal(shown.exitCode, 0);
    assert.match(shown.stdout, /en \(default, not chosen yet\).*«Take it\?» Take it \/ Skip it/u);
    assert.match(contextFor('hi'), /the owner presses «Take it» → your questions .* the owner presses «Start» → code/u);
    assert.match(contextFor('hi'), /«The problem», «Consequences» \(«What it gives» for a feature\), «How to do it»/u);
  });

  test('a chosen language is kept in registry.json without a new format version, and fills the rule', () => {
    assert.equal(language('uk').exitCode, 0);
    const registry = readRegistry(sandbox);
    assert.equal(registry.language, 'uk');
    assert.equal(registry.version, 1);
    assert.ok(registry.projects.demo, 'the projects stay');
    assert.match(language().stdout, /^Language: uk: «Беремо\?» Беремо \/ Не беремо/u);
    const context = contextFor('привіт');
    assert.match(context, /presses «Беремо» → your questions/u);
    assert.match(context, /«Проблема», «Наслідки» \(«Що дає» for a feature\), «Як зробити»/u);
    assert.match(context, /the last line «Беремо\?»/u);
    assert.match(context, /«Задача: what the task is/u);
    assert.doesNotMatch(context, /\{\{/u);

    language('ru');
    assert.match(contextFor('привет'), /«Проблема», «Последствия» \(«Что даёт» for a feature\), «Как сделать»/u);
  });

  test('an unknown language is refused, and an unknown value in the registry reads as English', () => {
    const refused = language('de');
    assert.equal(refused.exitCode, 1);
    assert.match(refused.stderr, /choose one of en, uk, ru/u);
    writeRegistry(sandbox, { projects: { demo: projectEntry({ firstCommits: firstCommitsOf(repo) }) } });
    const registryPath = path.join(sandbox.configRoot, 'sds', 'registry.json');
    fs.writeFileSync(registryPath, JSON.stringify({ ...readRegistry(sandbox), language: 'de' }));
    assert.match(language().stdout, /not chosen yet/u);
    assert.match(contextFor('hi'), /«Take it»/u);
  });

  test('without a registry the command creates one with the language', () => {
    fs.rmSync(path.join(sandbox.configRoot, 'sds', 'registry.json'));
    assert.equal(language('ru').exitCode, 0);
    assert.equal(readRegistry(sandbox).language, 'ru');
  });

  test('hook refusals use the words of the chosen language', () => {
    language('uk');
    const transcript = path.join(sandbox.root, 'main.jsonl');
    const estimate = 'Size: Medium · Risk: Safe — один екран.';
    fs.writeFileSync(transcript, [JSON.stringify({ type: 'user', message: { role: 'user', content: 'оціни' } }), JSON.stringify({ type: 'assistant', message: { role: 'assistant', content: [{ type: 'text', text: estimate }] } })].join('\n'));
    runSds({ sandbox, args: ['stop'], stdin: JSON.stringify({ session_id: 's', cwd: repo, transcript_path: transcript, last_assistant_message: estimate }) });
    const refusal = JSON.parse(
      runSds({ sandbox, args: ['pre-tool-use'], stdin: JSON.stringify({ session_id: 's', cwd: repo, tool_name: 'Write', tool_input: { file_path: path.join(repo, 'a.ts'), content: 'x' } }) }).stdout,
    ).hookSpecificOutput.permissionDecisionReason;
    assert.match(refusal, /«Починати»/u);
    assert.match(refusal, /«Починати\?»/u);
    assert.match(contextFor('а чому так'), /start poll «Починати\?»/u);
  });

  test('the buttons of every language move the plugin\'s poll, whatever is chosen, and typed words do not', () => {
    const presented = { stage: /** @type {const} */ ('presented'), task: 'X', previous: null };
    const estimated = { stage: /** @type {const} */ ('estimated'), task: 'X', previous: null };
    const taskPoll = { kind: /** @type {const} */ ('task'), question: 'q', task: 'X' };
    const startPoll = { kind: /** @type {const} */ ('start'), question: 'q', task: 'X' };
    const all = Object.values(TERMS);
    assert.deepEqual(all.map((terms) => stateAfterAnswer(presented, taskPoll, terms.takeOption)?.stage), ['taken', 'taken', 'taken']);
    assert.deepEqual(all.map((terms) => stateAfterAnswer(presented, taskPoll, terms.skipOption)), [null, null, null]);
    assert.deepEqual(all.map((terms) => stateAfterAnswer(estimated, startPoll, terms.startOption)?.stage), ['started', 'started', 'started']);
    assert.deepEqual(all.map((terms) => stateAfterAnswer(estimated, startPoll, terms.stopOption)), [estimated, estimated, estimated]);
    const typed = ['да', 'начинай', 'делай', 'берём', 'go ahead', 'Начинай'];
    assert.deepEqual(typed.map((answer) => stateAfterAnswer(estimated, startPoll, answer)), typed.map(() => estimated));
  });

  test('a template keeps an unknown placeholder as it is', () => {
    assert.equal(fillTerms('«{{takeOption}}» {{nothing}}', TERMS.en), '«Take it» {{nothing}}');
  });
});
