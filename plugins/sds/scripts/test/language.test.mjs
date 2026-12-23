import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { afterEach, beforeEach, describe, test } from 'node:test';
import { fillTerms, TERMS } from '../lib/language.mjs';
import { stateAfterOwner } from '../lib/work-order.mjs';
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
    assert.match(shown.stdout, /en \(default, not chosen yet\).*take it/u);
    assert.match(contextFor('hi'), /the owner's «take it» → your questions .* «start» → code/u);
    assert.match(contextFor('hi'), /The problem \/ Consequences \(What it gives for a feature\) \/ How to do it/u);
  });

  test('a chosen language is kept in registry.json without a new format version, and fills the rule', () => {
    assert.equal(language('uk').exitCode, 0);
    const registry = readRegistry(sandbox);
    assert.equal(registry.language, 'uk');
    assert.equal(registry.version, 1);
    assert.ok(registry.projects.demo, 'the projects stay');
    assert.match(language().stdout, /^Language: uk: «беремо»/u);
    const context = contextFor('привіт');
    assert.match(context, /«беремо» → your questions/u);
    assert.match(context, /Проблема \/ Наслідки \(Що дає for a feature\) \/ Як зробити/u);
    assert.match(context, /«Беремо\?» and «Починати\?»/u);
    assert.doesNotMatch(context, /\{\{/u);

    language('ru');
    assert.match(contextFor('привет'), /Проблема \/ Последствия \(Что даёт for a feature\) \/ Как сделать/u);
  });

  test('an unknown language is refused, and an unknown value in the registry reads as English', () => {
    const refused = language('de');
    assert.equal(refused.exitCode, 1);
    assert.match(refused.stderr, /choose one of en, uk, ru/u);
    writeRegistry(sandbox, { projects: { demo: projectEntry({ firstCommits: firstCommitsOf(repo) }) } });
    const registryPath = path.join(sandbox.configRoot, 'sds', 'registry.json');
    fs.writeFileSync(registryPath, JSON.stringify({ ...readRegistry(sandbox), language: 'de' }));
    assert.match(language().stdout, /not chosen yet/u);
    assert.match(contextFor('hi'), /«take it»/u);
  });

  test('without a registry the command creates one with the language', () => {
    fs.rmSync(path.join(sandbox.configRoot, 'sds', 'registry.json'));
    assert.equal(language('ru').exitCode, 0);
    assert.equal(readRegistry(sandbox).language, 'ru');
  });

  test('hook hints and refusals use the words of the chosen language', () => {
    language('uk');
    const transcript = path.join(sandbox.root, 'main.jsonl');
    const presentation = `**1/1 — Копіювання**\n\n**Проблема**\nСервер не звіряє власника.\n\n**Наслідки**\nБудь-хто копіює чужі угоди.\n\n**Як зробити**\nРекомендую звіряти власника на сервері.`;
    fs.writeFileSync(transcript, [JSON.stringify({ type: 'user', message: { role: 'user', content: 'плануй' } }), JSON.stringify({ type: 'assistant', message: { role: 'assistant', content: [{ type: 'text', text: presentation }] } })].join('\n'));
    runSds({ sandbox, args: ['stop'], stdin: JSON.stringify({ session_id: 's', cwd: repo, transcript_path: transcript, last_assistant_message: presentation }) });
    const refusal = JSON.parse(
      runSds({ sandbox, args: ['pre-tool-use'], stdin: JSON.stringify({ session_id: 's', cwd: repo, tool_name: 'Write', tool_input: { file_path: path.join(repo, 'a.ts'), content: 'x' } }) }).stdout,
    ).hookSpecificOutput.permissionDecisionReason;
    assert.match(refusal, /«починай»/u);
    assert.match(refusal, /«Починати\?»/u);
    assert.match(contextFor('а чому так?'), /«беремо» or names it.*«Беремо\?»/u);
  });

  test('the owner choosing a task is understood in every language, whatever is chosen', () => {
    const tasks = [
      { number: 1, name: 'User registration' },
      { number: 2, name: 'Binance connection' },
    ];
    /** @type {import('../lib/work-order.mjs').WorkState} */
    const onTable = { stage: 'presented', task: null, tasks };
    Object.values(TERMS).forEach((terms) => {
      assert.equal(stateAfterOwner(onTable, terms.chooseFirst)?.task, 'User registration', terms.chooseFirst);
      assert.equal(stateAfterOwner(onTable, terms.chooseByName)?.task, 'Binance connection', terms.chooseByName);
      assert.equal(stateAfterOwner({ stage: 'presented', task: 'X', tasks: [] }, terms.take)?.stage, 'taken', terms.take);
      assert.equal(stateAfterOwner({ stage: 'estimated', task: 'X', tasks: [] }, terms.start)?.stage, 'started', terms.start);
    });
  });

  test('a template keeps an unknown placeholder as it is', () => {
    assert.equal(fillTerms('«{{take}}» {{nothing}}', TERMS.en), '«take it» {{nothing}}');
  });
});
