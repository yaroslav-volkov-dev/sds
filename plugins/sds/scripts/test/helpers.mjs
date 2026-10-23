import { execFileSync, spawnSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { runCli } from '../lib/cli.mjs';
import { normalizePath } from '../lib/normalize.mjs';

export const SCRIPT_PATH = fileURLToPath(new URL('../sds.mjs', import.meta.url));

/** Test repositories must not pick up the developer's git config: signing, hooks, templates. */
const gitIsolationDir = fs.mkdtempSync(path.join(os.tmpdir(), 'sds-gitconfig-'));
const emptyGitConfig = path.join(gitIsolationDir, 'gitconfig');
fs.writeFileSync(emptyGitConfig, '');
process.env.GIT_CONFIG_GLOBAL = emptyGitConfig;
process.env.GIT_CONFIG_NOSYSTEM = '1';
process.on('exit', () => fs.rmSync(gitIsolationDir, { recursive: true, force: true }));

/**
 * @typedef {{ root: string, configRoot: string, workRoot: string, dispose: () => void }} Sandbox
 */

/** @returns {Sandbox} */
export const createSandbox = () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'sds-test-'));
  const configRoot = path.join(root, 'config');
  const workRoot = path.join(root, 'work');
  fs.mkdirSync(configRoot, { recursive: true });
  fs.mkdirSync(workRoot, { recursive: true });
  return { root, configRoot, workRoot, dispose: () => fs.rmSync(root, { recursive: true, force: true }) };
};

/** @param {string} cwd @param {...string} args */
export const git = (cwd, ...args) =>
  execFileSync('git', ['-c', 'user.name=SDS Test', '-c', 'user.email=sds@example.com', '-c', 'commit.gpgsign=false', ...args], {
    cwd,
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe'],
  }).trim();

/** Every commit carries random content, so two repositories never share a first commit by accident. @param {string} repoPath */
export const addCommit = (repoPath) => {
  const fileName = `file-${crypto.randomUUID()}.txt`;
  fs.writeFileSync(path.join(repoPath, fileName), crypto.randomUUID());
  git(repoPath, 'add', fileName);
  git(repoPath, 'commit', '-q', '-m', `add ${fileName}`);
};

/** @param {string} repoPath @param {{ commits?: number, remote?: string | null }} [options] */
export const createRepo = (repoPath, { commits = 1, remote = null } = {}) => {
  fs.mkdirSync(repoPath, { recursive: true });
  git(repoPath, 'init', '-q', '-b', 'main');
  Array.from({ length: commits }).map(() => addCommit(repoPath));
  if (remote !== null) git(repoPath, 'remote', 'add', 'origin', remote);
  return repoPath;
};

/** @param {string} repoPath */
export const firstCommitsOf = (repoPath) => git(repoPath, 'rev-list', '--max-parents=0', 'HEAD').split(/\r?\n/);

/** @param {string} sourcePath @param {string} targetPath */
export const fullClone = (sourcePath, targetPath) => {
  git(path.dirname(targetPath), 'clone', '-q', sourcePath, targetPath);
  return targetPath;
};

/** --depth works only over a URL: a plain local path makes git ignore it. @param {string} sourcePath @param {string} targetPath */
export const shallowClone = (sourcePath, targetPath) => {
  git(path.dirname(targetPath), 'clone', '-q', '--depth', '1', pathToFileURL(sourcePath).href, targetPath);
  return targetPath;
};

/**
 * @param {{ sandbox: Sandbox, args: string[], cwd?: string, stdin?: string, now?: Date }} input
 */
export const runSds = ({ sandbox, args, cwd, stdin = '', now }) =>
  runCli({
    argv: args,
    stdinText: stdin,
    env: { CLAUDE_CONFIG_DIR: sandbox.configRoot },
    processCwd: cwd ?? sandbox.workRoot,
    scriptPath: SCRIPT_PATH,
    now,
  });

/**
 * session-start with a hook JSON, the way Claude Code calls it.
 * @param {Sandbox} sandbox @param {string} cwd @param {Record<string, unknown>} [extra]
 */
export const runSessionStart = (sandbox, cwd, extra = {}) =>
  runSds({
    sandbox,
    args: ['session-start'],
    stdin: JSON.stringify({ session_id: 'test-session', source: 'startup', cwd, ...extra }),
  });

/** A real child process fed the hook JSON on stdin. @param {Sandbox} sandbox @param {Record<string, unknown>} hookInput */
export const spawnSessionStart = (sandbox, hookInput) =>
  spawnSync(process.execPath, [SCRIPT_PATH, 'session-start'], {
    cwd: sandbox.workRoot,
    input: JSON.stringify(hookInput),
    encoding: 'utf8',
    env: { ...process.env, CLAUDE_CONFIG_DIR: sandbox.configRoot },
  });

/** @param {{ firstCommits?: string[], remotes?: string[], paths?: string[] }} [signals] */
export const projectEntry = ({ firstCommits = [], remotes = [], paths = [] } = {}) => ({
  firstCommits,
  remotes,
  paths,
  createdAt: '2026-01-01T00:00:00.000Z',
});

/** @param {Sandbox} sandbox @param {{ projects?: Record<string, unknown>, ignored?: unknown[] }} registry */
export const writeRegistry = (sandbox, { projects = {}, ignored = [] } = {}) => {
  const sdsRoot = path.join(sandbox.configRoot, 'sds');
  fs.mkdirSync(sdsRoot, { recursive: true });
  fs.writeFileSync(path.join(sdsRoot, 'registry.json'), JSON.stringify({ version: 1, projects, ignored }, null, 2));
};

/** @param {Sandbox} sandbox */
export const readRegistry = (sandbox) =>
  JSON.parse(fs.readFileSync(path.join(sandbox.configRoot, 'sds', 'registry.json'), 'utf8'));

/** Claude Code's memory folder for a project root. @param {Sandbox} sandbox @param {string} projectRoot */
export const memoryDirFor = (sandbox, projectRoot) =>
  path.join(sandbox.configRoot, 'projects', projectRoot.replace(/[^a-zA-Z0-9]/g, '-'), 'memory');

/** @param {Sandbox} sandbox @param {string} key */
export const memoryTargetFor = (sandbox, key) => path.join(sandbox.configRoot, 'memory', key);

/** @param {Sandbox} sandbox @param {string} key */
export const sdsDirFor = (sandbox, key) => path.join(sandbox.configRoot, 'sds', key);

/** @param {string} linkPath @param {string} target */
export const isLinkTo = (linkPath, target) => {
  const stats = fs.lstatSync(linkPath, { throwIfNoEntry: false });
  return Boolean(stats?.isSymbolicLink()) && normalizePath(fs.realpathSync(linkPath)) === normalizePath(fs.realpathSync(target));
};

export { normalizePath };
