import path from 'node:path';
import { fileURLToPath } from 'node:url';

const KEY_PATTERN = /^(?!-)[a-z0-9-]{1,64}(?<!-)$/;
const MAX_KEY_LENGTH = 64;
const URL_SCHEME = /^[a-z][a-z0-9+.-]*:\/\//i;
const FILE_URL = /^file:\/\//i;
const SCP_LIKE_REMOTE = /^(?:[^@/\s]+@)?([^:/\s]+):(.+)$/;
const BARE_REMOTE = /^([^:/\s]+)\/(.+)$/;
const WINDOWS_DRIVE_PATH = /^[a-z]:[\\/]/i;
const WINDOWS_LONG_PATH_PREFIX = /^\\\\\?\\/;

/** @param {string} platform */
const pathApiFor = (platform) => (platform === 'win32' ? path.win32 : path.posix);

/**
 * Absolute path with forward slashes and no trailing slash, lowercased on Windows.
 * @param {string} rawPath
 * @param {string} [platform]
 */
export const normalizePath = (rawPath, platform = process.platform) => {
  const absolutePath = pathApiFor(platform).resolve(rawPath.replace(WINDOWS_LONG_PATH_PREFIX, ''));
  const forwardSlashed = absolutePath.replaceAll('\\', '/');
  const withoutTrailingSlash = forwardSlashed.length > 1 ? forwardSlashed.replace(/\/+$/, '') : forwardSlashed;
  return platform === 'win32' ? withoutTrailingSlash.toLowerCase() : withoutTrailingSlash;
};

/** @param {string} left @param {string} right @param {string} [platform] */
export const pathsEqual = (left, right, platform = process.platform) =>
  normalizePath(left, platform) === normalizePath(right, platform);

/** @param {string} value */
const stripGitSuffix = (value) => value.replace(/\/+$/, '').replace(/\.git$/i, '').replace(/\/+$/, '');

/** @param {string} value */
const decodeSafely = (value) => {
  try {
    return decodeURIComponent(value);
  } catch {
    return value;
  }
};

/** @param {string} url */
const isLocalPathRemote = (url) =>
  WINDOWS_DRIVE_PATH.test(url) || url.startsWith('/') || url.startsWith('\\') || url.startsWith('.');

/** @param {string} url @param {string} platform */
const normalizeFileUrlRemote = (url, platform) => {
  try {
    return stripGitSuffix(normalizePath(fileURLToPath(url), platform));
  } catch {
    return null;
  }
};

/**
 * @typedef {{ host: string, repoPath: string }} RemoteLocation
 */

/** @param {string} url @returns {RemoteLocation | null} */
const parseSchemeRemote = (url) => {
  const parsed = URL.canParse(url) ? new URL(url) : null;
  if (parsed === null || parsed.hostname === '') return null;
  return { host: parsed.hostname, repoPath: decodeSafely(parsed.pathname) };
};

/** @param {string} url @returns {RemoteLocation | null} */
const parseSchemelessRemote = (url) => {
  const match = SCP_LIKE_REMOTE.exec(url) ?? BARE_REMOTE.exec(url);
  if (match === null) return null;
  const [, host, repoPath] = match;
  return { host, repoPath };
};

/** @param {RemoteLocation} location */
const joinRemoteLocation = ({ host, repoPath }) => {
  const cleanRepoPath = stripGitSuffix(repoPath.replace(/^\/+/, '')).replace(/\/{2,}/g, '/');
  if (cleanRepoPath === '') return null;
  return `${host}/${cleanRepoPath}`.toLowerCase();
};

/**
 * A remote URL reduced to "host/owner/repo": lowercase, without protocol, user, port or a trailing .git.
 * A local remote (a path or a file:// URL) becomes its normalized path.
 * @param {string} rawUrl
 * @param {string} [platform]
 * @returns {string | null}
 */
export const normalizeRemote = (rawUrl, platform = process.platform) => {
  const url = rawUrl.trim();
  if (url === '') return null;
  if (FILE_URL.test(url)) return normalizeFileUrlRemote(url, platform);
  if (isLocalPathRemote(url)) return stripGitSuffix(normalizePath(url, platform));
  const location = URL_SCHEME.test(url) ? parseSchemeRemote(url) : parseSchemelessRemote(url);
  return location === null ? null : joinRemoteLocation(location);
};

/** @param {unknown} key */
export const isValidKey = (key) => typeof key === 'string' && KEY_PATTERN.test(key);

export const KEY_RULES = 'lowercase letters, digits and dashes, 1-64 characters, no dash at either end';

/**
 * Best-effort key from a project name: "everydayApp2025" gives "everydayapp2025".
 * @param {string} name
 */
export const slugifyKey = (name) =>
  name
    .normalize('NFKD')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+/, '')
    .slice(0, MAX_KEY_LENGTH)
    .replace(/-+$/, '');

/** @template T @param {T[]} values @returns {T[]} */
export const uniqueValues = (values) => [...new Set(values)];

/** @param {string} text */
export const splitLines = (text) =>
  text
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line !== '');

/** Forward slashes, so a printed command works in Git Bash and PowerShell alike. @param {string} filePath */
export const toCommandPath = (filePath) => filePath.replaceAll('\\', '/');
