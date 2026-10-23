import fs from 'node:fs';
import path from 'node:path';
import { readJsonFile, writeJsonAtomic } from './fs-utils.mjs';
import { isAncestorCommit, listRootCommits } from './git.mjs';
import { normalizePath, splitLines, uniqueValues } from './normalize.mjs';

const CACHE_VERSION = 1;
const MAX_CACHED_REPOSITORIES = 200;

/**
 * @typedef {{ head: string, firstCommits: string[], updatedAt: string }} CachedFirstCommits
 * @typedef {{ version: number, firstCommits: Record<string, CachedFirstCommits> }} FirstCommitCache
 * @typedef {{ ok: true, firstCommits: string[] } | { ok: false, timedOut: boolean, error: string }} FirstCommitRead
 */

/** @returns {FirstCommitCache} */
const createCache = () => ({ version: CACHE_VERSION, firstCommits: {} });

/** @param {string} cachePath @returns {FirstCommitCache} */
const loadCache = (cachePath) => {
  const read = readJsonFile(cachePath);
  if (read.status !== 'ok') return createCache();
  const data = /** @type {Partial<FirstCommitCache> | null} */ (read.data);
  const isUsable = data?.version === CACHE_VERSION && typeof data.firstCommits === 'object' && data.firstCommits !== null;
  return isUsable ? /** @type {FirstCommitCache} */ (data) : createCache();
};

/** @param {FirstCommitCache} cache @param {string} cacheKey */
const findCached = (cache, cacheKey) =>
  Object.hasOwn(cache.firstCommits, cacheKey) ? cache.firstCommits[cacheKey] : null;

/** Keeps the most recently updated repositories so the cache stays small. @param {FirstCommitCache} cache */
const pruneCache = (cache) => {
  const newestFirst = Object.entries(cache.firstCommits).sort(([, left], [, right]) =>
    right.updatedAt.localeCompare(left.updatedAt),
  );
  return { ...cache, firstCommits: Object.fromEntries(newestFirst.slice(0, MAX_CACHED_REPOSITORIES)) };
};

/**
 * First commits of a full clone: `git rev-list --max-parents=0 HEAD`, cached per git common dir.
 * A cached result for an older HEAD that is an ancestor of the current one is extended
 * with the root commits of the new history only, so a huge repository is walked once.
 *
 * @param {{ repo: import('./git.mjs').GitRepo & { head: string }, cachePath: string, timeoutMs: number, now: Date }} input
 * @returns {FirstCommitRead & { cacheWarning?: string }}
 */
export const readFirstCommits = ({ repo, cachePath, timeoutMs, now }) => {
  const cache = loadCache(cachePath);
  const cacheKey = normalizePath(repo.commonDir);
  const cached = findCached(cache, cacheKey);
  if (cached?.head === repo.head) return { ok: true, firstCommits: cached.firstCommits };

  const canExtendCached = cached !== null && isAncestorCommit(repo.toplevel, cached.head, repo.head, timeoutMs);
  const listed = listRootCommits(repo.toplevel, repo.head, canExtendCached ? cached.head : null, timeoutMs);
  if (!listed.ok) return { ok: false, timedOut: listed.timedOut, error: listed.stderr };

  const newRoots = splitLines(listed.stdout);
  const firstCommits = canExtendCached ? uniqueValues([...cached.firstCommits, ...newRoots]) : newRoots;
  const isSdsSetUp = fs.existsSync(path.dirname(cachePath));
  if (!isSdsSetUp) return { ok: true, firstCommits };

  const updatedEntry = { head: repo.head, firstCommits, updatedAt: now.toISOString() };
  const updatedCache = pruneCache({ ...cache, firstCommits: { ...cache.firstCommits, [cacheKey]: updatedEntry } });
  try {
    writeJsonAtomic(cachePath, updatedCache);
    return { ok: true, firstCommits };
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    return { ok: true, firstCommits, cacheWarning: `first-commit cache not saved: ${message}` };
  }
};
