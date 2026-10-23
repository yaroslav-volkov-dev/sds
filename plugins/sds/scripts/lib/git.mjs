import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { splitLines } from './normalize.mjs';

const DEFAULT_GIT_TIMEOUT_MS = 5000;
const GIT_OUTPUT_LIMIT_BYTES = 64 * 1024 * 1024;
const REMOTE_URL_LINE = /^remote\.(.+)\.url\s+(.+)$/;

/**
 * @typedef {{ ok: boolean, stdout: string, stderr: string, timedOut: boolean, gitMissing: boolean }} GitResult
 */

/**
 * @param {string} cwd
 * @param {string[]} args
 * @param {number} [timeoutMs]
 * @returns {GitResult}
 */
export const runGit = (cwd, args, timeoutMs = DEFAULT_GIT_TIMEOUT_MS) => {
  const result = spawnSync('git', args, {
    cwd,
    encoding: 'utf8',
    timeout: timeoutMs,
    windowsHide: true,
    maxBuffer: GIT_OUTPUT_LIMIT_BYTES,
  });
  if (result.error) {
    const errorCode = 'code' in result.error ? result.error.code : undefined;
    return {
      ok: false,
      stdout: '',
      stderr: result.error.message,
      timedOut: errorCode === 'ETIMEDOUT',
      gitMissing: errorCode === 'ENOENT',
    };
  }
  return {
    ok: result.status === 0,
    stdout: result.stdout.trim(),
    stderr: result.stderr.trim(),
    timedOut: false,
    gitMissing: false,
  };
};

/**
 * @typedef {{ name: string, url: string }} RemoteUrl
 */

/** @param {string} cwd @returns {RemoteUrl[]} */
export const readRemoteUrls = (cwd) => {
  const listed = runGit(cwd, ['config', '--get-regexp', '^remote\\..*\\.url$']);
  if (!listed.ok) return [];
  return splitLines(listed.stdout)
    .map((line) => REMOTE_URL_LINE.exec(line))
    .filter((match) => match !== null)
    .map(([, name, url]) => ({ name, url }));
};

/**
 * @typedef {object} GitRepo
 * @property {true} isGit
 * @property {string} toplevel   root of the working tree the session is in
 * @property {string} commonDir  the .git folder shared by all worktrees
 * @property {string} mainRoot   root of the main working tree: the parent of the common .git folder
 * @property {boolean} isShallow
 * @property {string | null} head commit id of HEAD, null when there are no commits
 * @property {RemoteUrl[]} remotes
 *
 * @typedef {{ isGit: false, gitMissing: boolean }} NotGitRepo
 */

/** @param {string} cwd @returns {GitRepo | NotGitRepo} */
export const readGitRepo = (cwd) => {
  const probe = runGit(cwd, [
    'rev-parse',
    '--path-format=absolute',
    '--show-toplevel',
    '--git-common-dir',
    '--is-shallow-repository',
  ]);
  if (!probe.ok) return { isGit: false, gitMissing: probe.gitMissing };
  const [toplevelOutput, commonDirOutput, shallowFlag] = splitLines(probe.stdout);
  const toplevel = path.resolve(toplevelOutput);
  const commonDir = path.resolve(commonDirOutput);
  const hasStandardGitDir = path.basename(commonDir).toLowerCase() === '.git';
  const head = runGit(cwd, ['rev-parse', '--verify', '--quiet', 'HEAD^{commit}']);
  return {
    isGit: true,
    toplevel,
    commonDir,
    mainRoot: hasStandardGitDir ? path.dirname(commonDir) : toplevel,
    isShallow: shallowFlag === 'true',
    head: head.ok && head.stdout !== '' ? head.stdout : null,
    remotes: readRemoteUrls(cwd),
  };
};

/**
 * @param {string} cwd @param {string} ancestor @param {string} descendant @param {number} timeoutMs
 */
export const isAncestorCommit = (cwd, ancestor, descendant, timeoutMs) =>
  runGit(cwd, ['merge-base', '--is-ancestor', ancestor, descendant], timeoutMs).ok;

/**
 * Root commits reachable from `head`, or only those not reachable from `excludedHead`.
 * @param {string} cwd @param {string} head @param {string | null} excludedHead @param {number} timeoutMs
 */
export const listRootCommits = (cwd, head, excludedHead, timeoutMs) => {
  const exclusion = excludedHead === null ? [] : ['--not', excludedHead];
  return runGit(cwd, ['rev-list', '--max-parents=0', head, ...exclusion], timeoutMs);
};

/** @param {string} cwd @param {string} relativePath */
export const countTrackedFiles = (cwd, relativePath) => {
  const listed = runGit(cwd, ['ls-files', '--', relativePath]);
  return listed.ok ? splitLines(listed.stdout).length : 0;
};
