import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { afterEach, beforeEach, test } from 'node:test';
import { readFirstCommits } from '../lib/first-commits.mjs';
import { readGitRepo } from '../lib/git.mjs';
import { normalizePath } from '../lib/normalize.mjs';
import { addCommit, createRepo, createSandbox, firstCommitsOf, git } from './helpers.mjs';

const TIMEOUT_MS = 30_000;

/** @type {import('./helpers.mjs').Sandbox} */
let sandbox;
/** @type {string} */
let cachePath;

beforeEach(() => {
  sandbox = createSandbox();
  cachePath = path.join(sandbox.configRoot, 'sds', '.cache.json');
});

afterEach(() => {
  sandbox.dispose();
});

/** @param {string} repoPath */
const readRepo = (repoPath) => {
  const repo = readGitRepo(repoPath);
  assert.ok(repo.isGit && repo.head !== null);
  return { ...repo, head: repo.head };
};

/** @param {string} repoPath */
const read = (repoPath) => readFirstCommits({ repo: readRepo(repoPath), cachePath, timeoutMs: TIMEOUT_MS, now: new Date() });

test('first commits are cached per git common dir and reused for the same HEAD', () => {
  fs.mkdirSync(path.dirname(cachePath), { recursive: true });
  const repo = createRepo(path.join(sandbox.workRoot, 'app'), { commits: 2 });
  assert.deepEqual(read(repo), { ok: true, firstCommits: firstCommitsOf(repo) });

  const cache = JSON.parse(fs.readFileSync(cachePath, 'utf8'));
  const cacheKey = normalizePath(readRepo(repo).commonDir);
  assert.deepEqual(cache.firstCommits[cacheKey].firstCommits, firstCommitsOf(repo));

  const marked = { ...cache, firstCommits: { [cacheKey]: { ...cache.firstCommits[cacheKey], firstCommits: ['cached'] } } };
  fs.writeFileSync(cachePath, JSON.stringify(marked));
  assert.deepEqual(read(repo), { ok: true, firstCommits: ['cached'] }, 'the cache is used, git is not asked again');
});

test('a newer HEAD extends the cached result with the roots of the new history only', () => {
  fs.mkdirSync(path.dirname(cachePath), { recursive: true });
  const repo = createRepo(path.join(sandbox.workRoot, 'app'));
  read(repo);
  const cacheKey = normalizePath(readRepo(repo).commonDir);
  const cache = JSON.parse(fs.readFileSync(cachePath, 'utf8'));
  fs.writeFileSync(
    cachePath,
    JSON.stringify({ ...cache, firstCommits: { [cacheKey]: { ...cache.firstCommits[cacheKey], firstCommits: ['cached'] } } }),
  );

  addCommit(repo);
  assert.deepEqual(read(repo), { ok: true, firstCommits: ['cached'] });

  git(repo, 'checkout', '-q', '--orphan', 'other-root');
  addCommit(repo);
  const otherRoot = git(repo, 'rev-parse', 'HEAD');
  git(repo, 'checkout', '-q', 'main');
  git(repo, 'merge', '-q', '--allow-unrelated-histories', '-m', 'merge other root', 'other-root');
  assert.deepEqual(read(repo), { ok: true, firstCommits: ['cached', otherRoot] });
});

test('nothing is cached before SDS is set up', () => {
  const repo = createRepo(path.join(sandbox.workRoot, 'app'));
  assert.deepEqual(read(repo), { ok: true, firstCommits: firstCommitsOf(repo) });
  assert.equal(fs.existsSync(cachePath), false);
});
