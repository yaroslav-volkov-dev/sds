import fs from 'node:fs';
import path from 'node:path';
import { readFirstCommits } from './first-commits.mjs';
import { isDirectory } from './fs-utils.mjs';
import { readGitRepo } from './git.mjs';
import { normalizePath, normalizeRemote, pathsEqual, uniqueValues } from './normalize.mjs';

/**
 * @typedef {'ok' | 'no-git' | 'no-commits' | 'shallow' | 'unavailable' | 'not-read'} FirstCommitState
 *
 * @typedef {object} Project
 * @property {string} cwd
 * @property {boolean} isGit
 * @property {boolean} hasNestedRepos a folder without git holding git repositories right inside it: the project's shared folder
 * @property {boolean} gitMissing
 * @property {string} root            main repository root for git, the folder itself otherwise
 * @property {string | null} toplevel root of the current working tree
 * @property {boolean} isShallow
 * @property {boolean} hasCommits
 * @property {string} path            normalized root, the path signal
 * @property {string[]} remotes       normalized origin, or every remote when there is no origin; for a folder without git,
 *                                    those of the repositories right inside it
 * @property {import('./git.mjs').RemoteUrl[]} remoteUrls
 * @property {string | null} legacySdsDir SDS kept inside the repository, the older layout
 * @property {FirstCommitState} firstCommitState
 * @property {string[]} firstCommits
 * @property {string[]} warnings
 *
 * @typedef {{ firstCommits: string[], remotes: string[], paths: string[] }} Signals
 */

/** @param {import('./git.mjs').RemoteUrl[]} remoteUrls */
const selectSignalRemotes = (remoteUrls) => {
  const originUrls = remoteUrls.filter((remote) => remote.name === 'origin');
  const chosenUrls = originUrls.length > 0 ? originUrls : remoteUrls;
  return uniqueValues(chosenUrls.map((remote) => normalizeRemote(remote.url)).filter((remote) => remote !== null));
};

/**
 * `.claude/sds/` in the working tree root or the main repository root, unless it is the global SDS folder itself
 * (a home folder kept in git).
 * @param {import('./git.mjs').GitRepo} repo
 * @param {import('./locations.mjs').Locations} locations
 */
const findLegacySdsDir = (repo, locations) => {
  const candidates = [repo.toplevel, repo.mainRoot]
    .map((root) => path.join(root, '.claude', 'sds'))
    .filter((candidate) => isDirectory(candidate) && !pathsEqual(candidate, locations.sdsRoot));
  return candidates[0] ?? null;
};

/**
 * @param {import('./git.mjs').GitRepo} repo
 * @param {{ locations: import('./locations.mjs').Locations, now: Date, firstCommitTimeoutMs: number | null }} options
 * @returns {{ firstCommitState: FirstCommitState, firstCommits: string[], warnings: string[] }}
 */
const readRepoFirstCommits = (repo, { locations, now, firstCommitTimeoutMs }) => {
  if (repo.head === null) return { firstCommitState: 'no-commits', firstCommits: [], warnings: [] };
  if (repo.isShallow) return { firstCommitState: 'shallow', firstCommits: [], warnings: [] };
  if (firstCommitTimeoutMs === null) return { firstCommitState: 'not-read', firstCommits: [], warnings: [] };
  const read = readFirstCommits({
    repo: { ...repo, head: repo.head },
    cachePath: locations.cachePath,
    timeoutMs: firstCommitTimeoutMs,
    now,
  });
  if (!read.ok) {
    const problem = read.timedOut ? 'reading the first commits took too long' : `git rev-list failed: ${read.error}`;
    return { firstCommitState: 'unavailable', firstCommits: [], warnings: [problem] };
  }
  return { firstCommitState: 'ok', firstCommits: read.firstCommits, warnings: read.cacheWarning ? [read.cacheWarning] : [] };
};

/** @param {string} folder @returns {string[]} */
const listNestedRepoDirs = (folder) => {
  try {
    return fs
      .readdirSync(folder)
      .map((name) => path.join(folder, name))
      .filter((entryPath) => fs.existsSync(path.join(entryPath, '.git')));
  } catch {
    return [];
  }
};

/**
 * Signals of the git repositories right inside a folder that is not a repository itself,
 * such as an Orca workspace holding a worktree of every repository of the project.
 * @param {string} folder
 * @param {{ locations: import('./locations.mjs').Locations, now: Date, firstCommitTimeoutMs: number | null }} options
 * @returns {{ repoCount: number, firstCommitState: FirstCommitState, firstCommits: string[], remotes: string[], warnings: string[] }}
 */
const readNestedRepoSignals = (folder, options) => {
  const reads = listNestedRepoDirs(folder)
    .map((repoDir) => readGitRepo(repoDir))
    .flatMap((repo) => (repo.isGit ? [{ remotes: selectSignalRemotes(repo.remotes), ...readRepoFirstCommits(repo, options) }] : []));
  const fullReads = reads.filter((read) => read.firstCommitState === 'ok');
  return {
    repoCount: reads.length,
    firstCommitState: fullReads.length > 0 ? 'ok' : 'no-git',
    firstCommits: uniqueValues(fullReads.flatMap((read) => read.firstCommits)),
    remotes: uniqueValues(reads.flatMap((read) => read.remotes)),
    warnings: reads.flatMap((read) => read.warnings),
  };
};

/**
 * Everything the plugin knows about the folder a command or session runs in.
 * @param {{ cwd: string, locations: import('./locations.mjs').Locations, now: Date, firstCommitTimeoutMs?: number | null }} input
 * @returns {Project}
 */
export const readProject = ({ cwd, locations, now, firstCommitTimeoutMs = null }) => {
  const absoluteCwd = path.resolve(cwd);
  const repo = readGitRepo(absoluteCwd);
  if (!repo.isGit) {
    const nested = readNestedRepoSignals(absoluteCwd, { locations, now, firstCommitTimeoutMs });
    return {
      cwd: absoluteCwd,
      isGit: false,
      hasNestedRepos: nested.repoCount > 0,
      gitMissing: repo.gitMissing,
      root: absoluteCwd,
      toplevel: null,
      isShallow: false,
      hasCommits: false,
      path: normalizePath(absoluteCwd),
      remotes: nested.remotes,
      remoteUrls: [],
      legacySdsDir: null,
      firstCommitState: nested.firstCommitState,
      firstCommits: nested.firstCommits,
      warnings: repo.gitMissing ? ['git is not available, so the folder is recognised by its path only'] : nested.warnings,
    };
  }
  const firstCommitRead = readRepoFirstCommits(repo, { locations, now, firstCommitTimeoutMs });
  return {
    cwd: absoluteCwd,
    isGit: true,
    hasNestedRepos: false,
    gitMissing: false,
    root: repo.mainRoot,
    toplevel: repo.toplevel,
    isShallow: repo.isShallow,
    hasCommits: repo.head !== null,
    path: normalizePath(repo.mainRoot),
    remotes: selectSignalRemotes(repo.remotes),
    remoteUrls: repo.remotes,
    legacySdsDir: findLegacySdsDir(repo, locations),
    ...firstCommitRead,
  };
};

/**
 * Signals to record for a project: first commits only from a full clone.
 * @param {Project} project
 * @returns {Signals}
 */
export const signalsOf = (project) => ({
  firstCommits: project.firstCommitState === 'ok' ? project.firstCommits : [],
  remotes: project.remotes,
  paths: [project.path],
});
