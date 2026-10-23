import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { afterEach, beforeEach, describe, test } from 'node:test';
import { MAX_CONTEXT_LENGTH } from '../lib/context.mjs';
import { ensureMemoryLink } from '../lib/memory-link.mjs';
import {
  createRepo,
  createSandbox,
  firstCommitsOf,
  isLinkTo,
  memoryDirFor,
  memoryTargetFor,
  normalizePath,
  projectEntry,
  runSessionStart,
  writeRegistry,
} from './helpers.mjs';

const MERGE_DIR_NAME = /^_merge-\d{4}-\d{2}-\d{2}$/;

/** @type {import('./helpers.mjs').Sandbox} */
let sandbox;

beforeEach(() => {
  sandbox = createSandbox();
});

afterEach(() => {
  sandbox.dispose();
});

describe('ensureMemoryLink', () => {
  /** @returns {{ memoryDir: string, target: string }} */
  const paths = () => ({
    memoryDir: path.join(sandbox.configRoot, 'projects', 'C--work-app', 'memory'),
    target: path.join(sandbox.configRoot, 'memory', 'app'),
  });

  test('creates a new link and the target folder', () => {
    const { memoryDir, target } = paths();
    const result = ensureMemoryLink({ memoryDir, target, now: new Date() });
    assert.equal(result.action, 'created');
    assert.ok(isLinkTo(memoryDir, target));
    fs.writeFileSync(path.join(memoryDir, 'note.md'), 'through the link');
    assert.equal(fs.readFileSync(path.join(target, 'note.md'), 'utf8'), 'through the link');
  });

  test('leaves a correct link untouched', () => {
    const { memoryDir, target } = paths();
    ensureMemoryLink({ memoryDir, target, now: new Date() });
    const before = fs.lstatSync(memoryDir);
    const result = ensureMemoryLink({ memoryDir, target, now: new Date() });
    assert.equal(result.action, 'unchanged');
    assert.equal(fs.lstatSync(memoryDir).ino, before.ino);
    assert.ok(isLinkTo(memoryDir, target));
  });

  test('replaces a link that points elsewhere and keeps the other folder', () => {
    const { memoryDir, target } = paths();
    const elsewhere = path.join(sandbox.root, 'elsewhere');
    fs.mkdirSync(elsewhere);
    fs.writeFileSync(path.join(elsewhere, 'keep.md'), 'keep');
    fs.mkdirSync(path.dirname(memoryDir), { recursive: true });
    fs.symlinkSync(elsewhere, memoryDir, process.platform === 'win32' ? 'junction' : 'dir');

    const result = ensureMemoryLink({ memoryDir, target, now: new Date() });
    assert.equal(result.action, 'replaced');
    assert.ok(isLinkTo(memoryDir, target));
    assert.equal(fs.readFileSync(path.join(elsewhere, 'keep.md'), 'utf8'), 'keep');
  });

  test('replaces a dangling link', () => {
    const { memoryDir, target } = paths();
    const gone = path.join(sandbox.root, 'gone');
    fs.mkdirSync(gone);
    fs.mkdirSync(path.dirname(memoryDir), { recursive: true });
    fs.symlinkSync(gone, memoryDir, process.platform === 'win32' ? 'junction' : 'dir');
    fs.rmSync(gone, { recursive: true });
    assert.equal(ensureMemoryLink({ memoryDir, target, now: new Date() }).action, 'replaced');
    assert.ok(isLinkTo(memoryDir, target));
  });

  test('moves a real folder into the target; a name clash goes to _merge-<date>, an identical file is dropped', () => {
    const { memoryDir, target } = paths();
    fs.mkdirSync(memoryDir, { recursive: true });
    fs.writeFileSync(path.join(memoryDir, 'MEMORY.md'), '- [Old index](old.md)\n');
    fs.writeFileSync(path.join(memoryDir, 'old.md'), 'old note');
    fs.writeFileSync(path.join(memoryDir, 'same.md'), 'same content');
    fs.mkdirSync(target, { recursive: true });
    fs.writeFileSync(path.join(target, 'MEMORY.md'), '- [New index](new.md)\n');
    fs.writeFileSync(path.join(target, 'same.md'), 'same content');

    const result = ensureMemoryLink({ memoryDir, target, now: new Date() });
    assert.equal(result.action, 'moved');
    assert.ok(isLinkTo(memoryDir, target));
    assert.equal(fs.readFileSync(path.join(target, 'old.md'), 'utf8'), 'old note');
    assert.equal(fs.readFileSync(path.join(target, 'MEMORY.md'), 'utf8'), '- [New index](new.md)\n', 'never overwritten');

    const mergeDirs = fs.readdirSync(target).filter((name) => name.startsWith('_merge-'));
    assert.equal(mergeDirs.length, 1);
    assert.match(mergeDirs[0], MERGE_DIR_NAME);
    assert.deepEqual(fs.readdirSync(path.join(target, mergeDirs[0])), ['MEMORY.md']);
    assert.equal(fs.readFileSync(path.join(target, mergeDirs[0], 'MEMORY.md'), 'utf8'), '- [Old index](old.md)\n');
    assert.equal(result.action === 'moved' && result.duplicateCount, 1);
  });

  test('reports a file in the way instead of throwing', () => {
    const { memoryDir, target } = paths();
    fs.mkdirSync(path.dirname(memoryDir), { recursive: true });
    fs.writeFileSync(memoryDir, 'not a folder');
    assert.equal(ensureMemoryLink({ memoryDir, target, now: new Date() }).action, 'failed');
  });
});

describe('memory link through session-start', () => {
  /** @param {string} name */
  const setUpProject = (name) => {
    const repo = createRepo(path.join(sandbox.workRoot, name));
    writeRegistry(sandbox, { projects: { [name]: projectEntry({ firstCommits: firstCommitsOf(repo) }) } });
    return repo;
  };

  test('includes MEMORY.md only in the session that made the link', () => {
    const repo = setUpProject('alpha');
    const target = memoryTargetFor(sandbox, 'alpha');
    fs.mkdirSync(target, { recursive: true });
    fs.writeFileSync(path.join(target, 'MEMORY.md'), '- [Ports](ports.md) - dev server runs on 3300\n');

    const first = runSessionStart(sandbox, repo);
    assert.match(first.stdout, /Memory index \(.*MEMORY\.md\)/);
    assert.match(first.stdout, /dev server runs on 3300/);
    assert.ok(isLinkTo(memoryDirFor(sandbox, repo), target));

    const second = runSessionStart(sandbox, repo);
    assert.doesNotMatch(second.stdout, /dev server runs on 3300/);
  });

  test('a long MEMORY.md is cut so the whole context stays within the limit', () => {
    const repo = setUpProject('alpha');
    const target = memoryTargetFor(sandbox, 'alpha');
    fs.mkdirSync(target, { recursive: true });
    fs.writeFileSync(path.join(target, 'MEMORY.md'), `${'- [Long note](long.md) - details\n'.repeat(1000)}`);
    const result = runSessionStart(sandbox, repo);
    assert.ok(result.stdout.length <= MAX_CONTEXT_LENGTH, String(result.stdout.length));
    assert.match(result.stdout, /SDS rules, always on/);
    assert.match(result.stdout, /cut to fit the session context/);
  });

  test('asks Claude to merge files set aside in _merge-<date>, every session until it is done', () => {
    const repo = setUpProject('alpha');
    const target = memoryTargetFor(sandbox, 'alpha');
    fs.mkdirSync(target, { recursive: true });
    fs.writeFileSync(path.join(target, 'MEMORY.md'), 'new index\n');
    const memoryDir = memoryDirFor(sandbox, repo);
    fs.mkdirSync(memoryDir, { recursive: true });
    fs.writeFileSync(path.join(memoryDir, 'MEMORY.md'), 'old index\n');

    const first = runSessionStart(sandbox, repo);
    assert.match(first.stdout, /Memory files set aside in .*_merge-\d{4}-\d{2}-\d{2}/);
    assert.match(first.stdout, /Merge each into the memory file of the same name/);
    const second = runSessionStart(sandbox, repo);
    assert.match(second.stdout, /Memory files set aside in/);
  });

  test("uses the transcript's project folder when it differs at the project root, and says so", () => {
    const repo = setUpProject('alpha');
    const transcriptPath = path.join(sandbox.configRoot, 'projects', 'Custom-Project-Name', 'abc.jsonl');
    const result = runSessionStart(sandbox, repo, { transcript_path: transcriptPath });
    assert.match(result.stdout, /keeps this project's data in projects\/Custom-Project-Name/);
    assert.ok(isLinkTo(path.join(sandbox.configRoot, 'projects', 'Custom-Project-Name', 'memory'), memoryTargetFor(sandbox, 'alpha')));
    assert.equal(fs.existsSync(memoryDirFor(sandbox, repo)), false);
  });

  test('ignores the transcript folder when the session runs in a subfolder', () => {
    const repo = setUpProject('alpha');
    const subfolder = path.join(repo, 'src');
    fs.mkdirSync(subfolder);
    const transcriptPath = path.join(sandbox.configRoot, 'projects', 'Subfolder-Name', 'abc.jsonl');
    runSessionStart(sandbox, subfolder, { transcript_path: transcriptPath });
    assert.ok(isLinkTo(memoryDirFor(sandbox, repo), memoryTargetFor(sandbox, 'alpha')));
  });

  test('skips linking when the folder name would be over 200 characters', () => {
    const deepFolder = path.join(sandbox.workRoot, 'x'.repeat(120), 'y'.repeat(100));
    fs.mkdirSync(deepFolder, { recursive: true });
    writeRegistry(sandbox, { projects: { deep: projectEntry({ paths: [normalizePath(deepFolder)] }) } });
    const result = runSessionStart(sandbox, deepFolder);
    assert.match(result.stdout, /"deep"/);
    assert.match(result.stdout, /Memory link skipped: .*longer than 200 characters/);
  });
});
