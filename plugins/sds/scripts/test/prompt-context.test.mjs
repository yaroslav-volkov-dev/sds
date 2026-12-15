import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { afterEach, beforeEach, describe, test } from 'node:test';
import { searchSds } from '../lib/sds-search.mjs';
import { createRepo, createSandbox, firstCommitsOf, projectEntry, runSds, sdsDirFor, writeRegistry } from './helpers.mjs';

/** @type {import('./helpers.mjs').Sandbox} */
let sandbox;
/** @type {string} */
let repo;
/** @type {string} */
let sdsDir;

beforeEach(() => {
  sandbox = createSandbox();
  repo = createRepo(path.join(sandbox.workRoot, 'app'));
  writeRegistry(sandbox, { projects: { demo: projectEntry({ firstCommits: firstCommitsOf(repo), paths: [] }) } });
  sdsDir = sdsDirFor(sandbox, 'demo');
  fs.mkdirSync(sdsDir, { recursive: true });
});

afterEach(() => {
  sandbox.dispose();
});

/** @param {string} rel @param {string} text */
const writeSdsFile = (rel, text) => {
  const filePath = path.join(sdsDir, rel);
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  fs.writeFileSync(filePath, text);
};

/** @param {string} prompt @param {string} [cwd] @returns {string | null} */
const contextFor = (prompt, cwd = repo) => {
  const result = runSds({ sandbox, args: ['prompt-context'], stdin: JSON.stringify({ prompt, cwd, hook_event_name: 'UserPromptSubmit' }) });
  assert.equal(result.exitCode, 0);
  if (result.stdout.trim() === '') return null;
  const answer = JSON.parse(result.stdout);
  assert.equal(answer.hookSpecificOutput.hookEventName, 'UserPromptSubmit');
  return answer.hookSpecificOutput.additionalContext;
};

/** The SDS lines after their heading. @param {string | null} context */
const foundLines = (context) => {
  const lines = (context ?? '').split('\n');
  const heading = lines.findIndex((line) => line.startsWith('SDS lines this message may be about'));
  return heading === -1 ? [] : lines.slice(heading + 1);
};

describe('the SDS prompt context', () => {
  test('finds English logbook lines for a Russian word through the dictionary', () => {
    writeSdsFile('cross-cutting/tasks/03-agent/logbook.md', '# Log\n\n## 2026-11-20 — Backend PRs merged\n\n16 PRs into the backend repository, all ours.\n');
    const context = contextFor('Кто делал бекенд?');
    assert.ok(context);
    assert.match(context, /open these files and answer from them/u);
    assert.deepEqual(foundLines(context), [
      'cross-cutting/tasks/03-agent/logbook.md:3: ## 2026-11-20 — Backend PRs merged',
      'cross-cutting/tasks/03-agent/logbook.md:5: 16 PRs into the backend repository, all ours.',
    ]);
  });

  test('finds a feature of the map by the owner\'s word with another ending', () => {
    writeSdsFile('features/index.md', '| Feature | Status |\n|---|---|\n| [water](water/feature.md) | Учёт воды, счётчик |\n');
    assert.deepEqual(foundLines(contextFor('что там со счётчиком воды')), ['features/index.md:3: | [water](water/feature.md) | Учёт воды, счётчик |']);
  });

  test('widens a word with its other names from domain.md', () => {
    writeSdsFile('domain.md', '| Как говорят | Что это | В коде |\n|---|---|---|\n| Клопоти | что требует внимания | `attention` |\n');
    writeSdsFile('features/attention/logbook.md', '## 2026-11-01 — Attention screen dropped\n');
    assert.ok(foundLines(contextFor('куда делись клопоти')).includes('features/attention/logbook.md:1: ## 2026-11-01 — Attention screen dropped'));
  });

  test('keeps the context within its limits', () => {
    const lines = Array.from({ length: 60 }, (_, index) => `Backend line ${index} ${'x'.repeat(300)}`);
    writeSdsFile('logbook.md', lines.join('\n'));
    const context = contextFor('backend');
    assert.ok(context);
    const found = foundLines(context);
    assert.ok(found.length <= 12);
    assert.ok(found.join('\n').length <= 1500);
    assert.ok(found.every((line) => line.length <= 200));
  });

  test('gives only the rule on writing to the owner when nothing matches, and stays silent outside a known project', () => {
    writeSdsFile('logbook.md', '## 2026-11-20 — Backend PRs merged\n');
    for (const prompt of ['да', 'погода сегодня']) {
      const context = contextFor(prompt);
      assert.match(context ?? '', /^\*\*Clear without the agent's context\.\*\*/u);
      assert.match(context ?? '', /«Вимкнути» button on the «Пристрої» page/u);
      assert.deepEqual(foundLines(context), []);
    }
    const stranger = createRepo(path.join(sandbox.workRoot, 'other'));
    assert.equal(contextFor('backend', stranger), null);
  });

  test('ranks a dated heading of an older log.md like one of a logbook.md', () => {
    writeSdsFile('a-notes.md', '# Backend\n');
    writeSdsFile('features/site/log.md', '## 2026-11-20 — Backend\n');
    assert.deepEqual(searchSds({ sdsDir, prompt: 'backend' }), ['features/site/log.md:1: ## 2026-11-20 — Backend', 'a-notes.md:1: # Backend']);
  });

  test('keeps dictionary synonyms and the longest words of a long message', () => {
    const fillers = Array.from({ length: 40 }, (_, index) => `zx${String.fromCharCode(97 + Math.floor(index / 26))}${String.fromCharCode(97 + (index % 26))}q`);
    writeSdsFile('logbook.md', `Backend PRs merged\nParticularity of the import\n${fillers.at(-1)} left out\n`);
    const found = searchSds({ sdsDir, prompt: `${fillers.join(' ')} particularity бекенд` });
    assert.ok(found.includes('logbook.md:1: Backend PRs merged'));
    assert.ok(found.includes('logbook.md:2: Particularity of the import'));
    assert.ok(found.every((line) => !line.startsWith('logbook.md:3:')));
  });

  test('takes other names from the first ten matching domain.md rows only', () => {
    const names = Array.from({ length: 12 }, (_, index) => `kx${String.fromCharCode(97 + index)}vm`);
    const rows = names.map((name) => `| Клопоти | ${name} |`);
    writeSdsFile('domain.md', `| Как говорят | В коде |\n|---|---|\n${rows.join('\n')}\n`);
    writeSdsFile('a-notes.md', `${names[11]} gone\n${names[10]} gone\n${names[0]} kept\n`);
    const found = searchSds({ sdsDir, prompt: 'клопоти' });
    assert.ok(found.includes(`a-notes.md:3: ${names[0]} kept`));
    assert.ok(found.every((line) => !line.startsWith('a-notes.md:1:') && !line.startsWith('a-notes.md:2:')));
  });

  test('scores a line by its different words, not by repeats of one', () => {
    writeSdsFile('a-notes.md', 'backend backend backend\n');
    writeSdsFile('b-notes.md', 'backend deploy\n');
    assert.deepEqual(searchSds({ sdsDir, prompt: 'backend deploy' }), ['b-notes.md:1: backend deploy', 'a-notes.md:1: backend backend backend']);
  });

  test('does not take short or common words for the start of a dictionary word', () => {
    writeSdsFile('logbook.md', 'Tech debt list cleaned\nFixed a bug\nAPI keys rotated\n');
    assert.deepEqual(searchSds({ sdsDir, prompt: 'почему так долго грузится' }), []);
    assert.deepEqual(searchSds({ sdsDir, prompt: 'прошло багато часу' }), []);
    assert.deepEqual(searchSds({ sdsDir, prompt: 'go back please' }), []);
  });

  test('treats ё as е and any apostrophe alike, printing the line as written', () => {
    writeSdsFile('logbook.md', 'Счётчик воды заменён\nPR review done\n');
    assert.deepEqual(searchSds({ sdsDir, prompt: 'что со счетчиком' }), ['logbook.md:1: Счётчик воды заменён']);
    assert.deepEqual(searchSds({ sdsDir, prompt: "зроби рев'ю" }), ['logbook.md:2: PR review done']);
  });
});
