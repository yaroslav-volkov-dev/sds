import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { afterEach, beforeEach, describe, test } from 'node:test';
import { resolveLocations } from '../lib/locations.mjs';
import { checkSdsWrite, renderRefusal } from '../lib/write-check.mjs';
import { SCRIPT_PATH, createSandbox, runSds, sdsDirFor } from './helpers.mjs';

/** @type {import('./helpers.mjs').Sandbox} */
let sandbox;
/** @type {string} */
let sdsDir;

beforeEach(() => {
  sandbox = createSandbox();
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
  return filePath;
};

const writeMap = () => writeSdsFile('features/index.md', '# Features\n\n| Feature | Folder |\n|---|---|\n| Water | `water/` |\n');

/** The check the plugin's write, append and edit commands run. @param {string} toolName @param {Record<string, unknown>} toolInput */
const runCheck = (toolName, toolInput) => {
  const refusal = checkSdsWrite({ toolName, toolInput, locations: resolveLocations({ CLAUDE_CONFIG_DIR: sandbox.configRoot }) });
  return refusal === null ? null : renderRefusal(refusal);
};

/** @param {string} rel @param {string} content */
const runWrite = (rel, content) => runCheck('Write', { file_path: path.join(sdsDir, rel), content });

/** @param {ReturnType<typeof runCheck>} answer */
const refusedIds = (answer) => {
  assert.ok(answer, 'expected the write to be refused');
  assert.equal(answer.hookSpecificOutput.hookEventName, 'PreToolUse');
  assert.equal(answer.hookSpecificOutput.permissionDecision, 'deny');
  return answer.systemMessage.replace(/^.*: /u, '').replace(/\.$/u, '').split(', ');
};

const ONE_TASK = '# 01 — Water counter\n\n**Status:** planned\n**Size:** Medium · **Risk:** Safe — one screen\n\nThe counter jumps after midnight.\n';

/** @param {string} size */
const taskOfSize = (size) => `# 01 — Water counter\n\nSize: ${size} · Risk: Sensitive — shared counter\n`;

const BASKET_TASK = [
  '# 02 — Critical audit items',
  '',
  'Items 1, 2, 3, 5, 15, 18, 21 are done.',
  '',
  '## Порядок робіт',
  'Спершу пункти без питань.',
  'Потім пункти з питаннями.',
  'Регресія наприкінці.',
  'Деплой один раз.',
  '',
  '| Група | Гілка | Пункти |',
  '|---|---|---|',
  '| А | `fix/audit-affiliate-visibility` | 6, 7, 8 |',
  '| Б | `fix/audit-broker-boundaries` | 4, 16 |',
  '',
].join('\n');

describe('the SDS write check', () => {
  test('leaves files outside an SDS alone', () => {
    const filePath = path.join(sandbox.workRoot, 'app', 'notes', 'task.md');
    assert.equal(runCheck('Write', { file_path: filePath, content: BASKET_TASK }), null);
  });

  test('refuses a new task while there is no feature map', () => {
    assert.deepEqual(refusedIds(runWrite('features/water/tasks/01-counter/task.md', ONE_TASK)), ['no-feature-map']);
  });

  test('lets a task through once its feature is on the map', () => {
    writeMap();
    assert.equal(runWrite('features/water/tasks/01-counter/task.md', ONE_TASK), null);
  });

  test('refuses a task under a feature the map does not name', () => {
    writeMap();
    assert.deepEqual(refusedIds(runWrite('features/deposits/tasks/01-popup/task.md', ONE_TASK)), ['feature-not-on-map']);
  });

  test('refuses a new feature file off the map and a scope without a map', () => {
    assert.deepEqual(refusedIds(runWrite('scopes/01-audit/scope.md', '# Audit\n')), ['no-feature-map']);
    writeMap();
    assert.deepEqual(refusedIds(runWrite('features/deposits/feature.md', '# Deposits\n')), ['feature-not-on-map']);
    assert.equal(runWrite('scopes/01-audit/scope.md', '# Audit\n'), null);
  });

  test('refuses a task.md outside a tasks folder', () => {
    writeMap();
    assert.deepEqual(refusedIds(runWrite('features/water/task.md', ONE_TASK)), ['task-outside-tasks-folder']);
  });

  test('a cross-cutting task must name its one mechanism', () => {
    writeMap();
    assert.deepEqual(refusedIds(runWrite('cross-cutting/tasks/01-access/task.md', ONE_TASK)), ['cross-cutting-without-mechanism']);
    const withMechanism = `${ONE_TASK}\n**Чому наскрізна:** одна перевірка доступу для всіх маршрутів.\n`;
    assert.equal(runWrite('cross-cutting/tasks/01-access/task.md', withMechanism), null);
  });

  test('refuses the basket task on every signal it carries', () => {
    writeMap();
    const ids = refusedIds(runWrite('cross-cutting/tasks/02-security-audit-critical/task.md', BASKET_TASK));
    assert.deepEqual(new Set(ids), new Set([
      'cross-cutting-without-mechanism',
      'task-named-after-source',
      'split-table-in-task',
      'plan-in-task',
      'several-branches',
      'item-number-run',
      'task-without-estimate',
    ]));
  });

  test('a new task names its size and risk', () => {
    writeMap();
    const withoutEstimate = ONE_TASK.replace(/\*\*Size:\*\*.*\n/u, '');
    assert.deepEqual(refusedIds(runWrite('features/water/tasks/01-counter/task.md', withoutEstimate)), ['task-without-estimate']);
    const sizeOnly = `${withoutEstimate}\nSize: Small\n`;
    assert.deepEqual(refusedIds(runWrite('features/water/tasks/01-counter/task.md', sizeOnly)), ['task-without-estimate']);
    const inRussian = `${withoutEstimate}\n**Размер:** Extra Large · **Риск:** Critical — ордера\n`;
    assert.equal(runWrite('features/water/tasks/01-counter/task.md', inRussian), null);
  });

  test('a roadmap belongs only to an Extra Large task', () => {
    writeMap();
    writeSdsFile('features/water/tasks/01-counter/task.md', taskOfSize('Large'));
    assert.deepEqual(refusedIds(runWrite('features/water/tasks/01-counter/roadmap.md', '# Roadmap\n')), ['roadmap-without-extra-large']);
    writeSdsFile('features/water/tasks/02-goal/task.md', taskOfSize('Extra Large'));
    assert.equal(runWrite('features/water/tasks/02-goal/roadmap.md', '# Roadmap\n'), null);
    assert.equal(runWrite('features/water/tasks/02-goal/roadmaps/sync-2026-12-10.md', '# Roadmap\n'), null);
    assert.deepEqual(refusedIds(runWrite('cross-cutting/tasks/03-bars/roadmap.md', '# Roadmap\n')), ['roadmap-without-extra-large']);
  });

  test('a new roadmap outside a task folder is refused, an old one stays editable', () => {
    writeMap();
    assert.deepEqual(refusedIds(runWrite('roadmaps/sync-2026-12-10.md', '# Roadmap\n')), ['misplaced-roadmap']);
    assert.deepEqual(refusedIds(runWrite('features/water/roadmap.md', '# Roadmap\n')), ['misplaced-roadmap']);
    assert.deepEqual(refusedIds(runWrite('roadmap.md', '# Roadmap\n')), ['misplaced-roadmap']);
    const oldRoadmap = writeSdsFile('roadmaps/sync-2026-11-01.md', '# Roadmap\n\nPhase 1: planned\n');
    const statusOnly = runCheck('Edit', { file_path: oldRoadmap, old_string: 'Phase 1: planned', new_string: 'Phase 1: done' });
    assert.equal(statusOnly, null);
  });

  test('the one-change line lifts only the soft checks', () => {
    writeMap();
    const softOnly = `${ONE_TASK}\nДоставка: \`fix/counter\`, потім \`fix/counter-follow-up\`.\n\nОдна зміна, бо: друга гілка лише доробляє першу.\n`;
    assert.equal(runWrite('features/water/tasks/01-counter/task.md', softOnly), null);
    const withPlan = `${BASKET_TASK}\nOne change because: it is.\n`;
    const ids = refusedIds(runWrite('features/water/tasks/02-counter/task.md', withPlan));
    assert.deepEqual(new Set(ids), new Set(['split-table-in-task', 'plan-in-task', 'task-without-estimate']));
  });

  test('an Edit counts only the problems it brings in', () => {
    writeMap();
    const filePath = writeSdsFile('features/water/tasks/01-counter/task.md', ONE_TASK);
    const addingPlan = runCheck('Edit', { file_path: filePath, old_string: 'The counter jumps after midnight.\n', new_string: `The counter jumps after midnight.\n\n${BASKET_TASK}` });
    assert.ok(refusedIds(addingPlan).includes('plan-in-task'));

    const oldBasket = writeSdsFile('features/water/tasks/02-old/task.md', BASKET_TASK);
    const statusOnly = runCheck('Edit', { file_path: oldBasket, old_string: '# 02 — Critical audit items', new_string: '# 02 — Critical audit items (paused)' });
    assert.equal(statusOnly, null);
  });

  test('MultiEdit is checked on the text after all its edits', () => {
    writeMap();
    const filePath = writeSdsFile('features/water/tasks/01-counter/task.md', ONE_TASK);
    const answer = runCheck('MultiEdit', {
      file_path: filePath,
      edits: [
        { old_string: '**Status:** planned', new_string: '**Status:** in work' },
        { old_string: 'The counter jumps after midnight.', new_string: 'Fixes 1, 2, 3, 4 of the list.' },
      ],
    });
    assert.deepEqual(refusedIds(answer), ['item-number-run']);
  });

  test('new files in a task folder that already exists need no map', () => {
    writeSdsFile('cross-cutting/tasks/01-old/task.md', ONE_TASK);
    assert.equal(runWrite('cross-cutting/tasks/01-old/logbook.md', '# Log\n'), null);
  });

  test('an SDS inside a repository is checked the same way', () => {
    const legacyTask = path.join(sandbox.workRoot, 'repo', '.claude', 'sds', 'features', 'water', 'tasks', '01-counter', 'task.md');
    const answer = runCheck('Write', { file_path: legacyTask, content: ONE_TASK });
    assert.deepEqual(refusedIds(answer), ['no-feature-map']);
  });

  test('other tools and broken input pass without a word', () => {
    assert.equal(runCheck('Read', { file_path: path.join(sdsDir, 'features/water/tasks/01-x/task.md') }), null);
    const broken = runSds({ sandbox, args: ['pre-tool-use'], stdin: '{not json' });
    assert.equal(broken.exitCode, 0);
    assert.equal(broken.stdout, '');
  });

  test('a real hook process reads its input from stdin', () => {
    const run = spawnSync(process.execPath, [SCRIPT_PATH, 'pre-tool-use'], {
      cwd: sandbox.workRoot,
      input: JSON.stringify({ tool_name: 'Write', tool_input: { file_path: path.join(sdsDir, 'features/water/tasks/01-x/task.md'), content: ONE_TASK } }),
      encoding: 'utf8',
      env: { ...process.env, CLAUDE_CONFIG_DIR: sandbox.configRoot },
    });
    assert.equal(run.status, 0);
    assert.equal(JSON.parse(run.stdout).hookSpecificOutput.permissionDecision, 'deny');
  });
});
