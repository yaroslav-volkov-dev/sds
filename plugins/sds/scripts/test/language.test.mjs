import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { afterEach, beforeEach, describe, test } from 'node:test';
import { fillTerms, TERMS } from '../lib/language.mjs';
import { checkPoll } from '../lib/poll.mjs';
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
    assert.match(shown.stdout, /en \(default, not chosen yet\).*«What do we do\?» … \/ Leave as is/u);
    assert.match(contextFor('hi'), /Polls.*only in three cases/u);
    assert.match(contextFor('hi'), /«The problem», «Consequences» \(«What it gives» for a feature\), «How to do it»/u);
  });

  test('a chosen language is kept in registry.json without a new format version, and fills the rule', () => {
    assert.equal(language('uk').exitCode, 0);
    const registry = readRegistry(sandbox);
    assert.equal(registry.language, 'uk');
    assert.equal(registry.version, 1);
    assert.ok(registry.projects.demo, 'the projects stay');
    assert.match(language().stdout, /^Language: uk: «Що робимо\?» … \/ Залишити як є/u);
    const context = contextFor('привіт');
    assert.match(context, /«Проблема», «Наслідки» \(«Що дає» for a feature\), «Як зробити»/u);
    assert.match(context, /the last line «Що робимо\?»/u);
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
    assert.match(contextFor('hi'), /«What do we do\?»/u);
  });

  test('without a registry the command creates one with the language', () => {
    fs.rmSync(path.join(sandbox.configRoot, 'sds', 'registry.json'));
    assert.equal(language('ru').exitCode, 0);
    assert.equal(readRegistry(sandbox).language, 'ru');
  });

  test('a poll note uses the words of the chosen language', () => {
    language('uk');
    const kept = JSON.parse(
      runSds({ sandbox, args: ['pre-tool-use'], stdin: JSON.stringify({ session_id: 's', cwd: repo, tool_name: 'AskUserQuestion', tool_input: { questions: [{ question: 'Так?', header: 'Q', multiSelect: false, options: [{ label: 'А', description: 'а' }, { label: 'Б', description: 'б' }] }] } }) }).stdout,
    ).hookSpecificOutput.additionalContext;
    assert.match(kept, /«Що робимо\?»/u);
    assert.match(kept, /«Залишити як є»/u);
  });

  test('the closing question and «Leave as is» of every language are read, whatever is chosen', () => {
    const finding = (terms) =>
      `1/2 — X\n\n${terms.task}: Y.\n\n${terms.problem}\nA.\n\n${terms.consequences}\nB.\n\n${terms.how}\nC.\n\n${terms.choiceQuestion}`;
    const all = Object.values(TERMS);
    const checks = all.map((terms) =>
      checkPoll({ questions: [{ question: finding(terms), header: 'Q', multiSelect: false, options: [{ label: 'Fix', description: 'f' }, { label: terms.leaveOption, description: 'l' }] }] }, TERMS.ru),
    );
    assert.deepEqual(checks.map((check) => (check.shown ? check.question.options.map((option) => option.label) : check.problems)), all.map(() => ['Fix', 'Оставить как есть']));
  });

  test('a template keeps an unknown placeholder as it is', () => {
    assert.equal(fillTerms('«{{leaveOption}}» {{nothing}}', TERMS.en), '«Leave as is» {{nothing}}');
  });
});
