import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

const RENAME_ATTEMPTS = 5;
const RENAME_RETRY_DELAY_MS = 25;
const RETRYABLE_RENAME_CODES = new Set(['EPERM', 'EACCES', 'EBUSY']);

/**
 * @typedef {{ status: 'missing' } | { status: 'invalid', error: string } | { status: 'ok', data: unknown }} JsonRead
 */

/** @param {string} filePath @returns {JsonRead} */
export const readJsonFile = (filePath) => {
  if (!fs.existsSync(filePath)) return { status: 'missing' };
  try {
    return { status: 'ok', data: JSON.parse(fs.readFileSync(filePath, 'utf8')) };
  } catch (error) {
    return { status: 'invalid', error: error instanceof Error ? error.message : String(error) };
  }
};

/** @param {number} milliseconds */
export const pauseSync = (milliseconds) => {
  Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, milliseconds);
};

/**
 * Windows refuses a rename for a moment while an antivirus or indexer holds the file.
 * @param {string} fromPath @param {string} toPath @param {number} [attempt]
 */
const renameWithRetry = (fromPath, toPath, attempt = 1) => {
  try {
    fs.renameSync(fromPath, toPath);
  } catch (error) {
    const isRetryable = error instanceof Error && 'code' in error && RETRYABLE_RENAME_CODES.has(String(error.code));
    if (!isRetryable || attempt >= RENAME_ATTEMPTS) throw error;
    pauseSync(RENAME_RETRY_DELAY_MS * attempt);
    renameWithRetry(fromPath, toPath, attempt + 1);
  }
};

/** Writes a temporary file next to the target, then renames it over the target. @param {string} filePath @param {string} content */
export const writeFileAtomic = (filePath, content) => {
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  const temporaryPath = `${filePath}.${process.pid}.${crypto.randomUUID()}.tmp`;
  fs.writeFileSync(temporaryPath, content);
  try {
    renameWithRetry(temporaryPath, filePath);
  } catch (error) {
    fs.rmSync(temporaryPath, { force: true });
    throw error;
  }
};

/** @param {string} filePath @param {unknown} data */
export const writeJsonAtomic = (filePath, data) => writeFileAtomic(filePath, `${JSON.stringify(data, null, 2)}\n`);

/** @param {string} target */
export const isDirectory = (target) => fs.statSync(target, { throwIfNoEntry: false })?.isDirectory() ?? false;

/** @param {string} directory */
export const isMissingOrEmptyDirectory = (directory) => {
  if (!fs.existsSync(directory)) return true;
  return isDirectory(directory) && fs.readdirSync(directory).length === 0;
};

/**
 * Top-level names without hidden ones, folders with a trailing slash; null when the folder does not exist.
 * @param {string} directory
 * @returns {string[] | null}
 */
export const listVisibleEntries = (directory) => {
  if (!isDirectory(directory)) return null;
  return fs
    .readdirSync(directory, { withFileTypes: true })
    .filter((entry) => !entry.name.startsWith('.'))
    .map((entry) => (entry.isDirectory() ? `${entry.name}/` : entry.name))
    .sort((left, right) => left.localeCompare(right));
};

/**
 * Relative paths of every file below the folder.
 * @param {string} directory
 * @param {string} [prefix]
 * @returns {string[]}
 */
export const listFilesRecursive = (directory, prefix = '') =>
  fs.readdirSync(path.join(directory, prefix), { withFileTypes: true }).flatMap((entry) => {
    const relativePath = path.join(prefix, entry.name);
    return entry.isDirectory() ? listFilesRecursive(directory, relativePath) : [relativePath];
  });

/** @param {string} filePath */
const hashFile = (filePath) => crypto.createHash('sha256').update(fs.readFileSync(filePath)).digest('hex');

/** @param {string} leftPath @param {string} rightPath */
export const haveSameFileContent = (leftPath, rightPath) => {
  const leftStats = fs.statSync(leftPath, { throwIfNoEntry: false });
  const rightStats = fs.statSync(rightPath, { throwIfNoEntry: false });
  const areBothFiles = Boolean(leftStats?.isFile() && rightStats?.isFile());
  const haveSameSize = areBothFiles && leftStats?.size === rightStats?.size;
  return haveSameSize && hashFile(leftPath) === hashFile(rightPath);
};

/**
 * Copies a folder and checks every file of the source against its copy.
 * @param {string} source
 * @param {string} target
 * @returns {{ fileCount: number, mismatched: string[] }}
 */
export const copyDirectoryVerified = (source, target) => {
  fs.cpSync(source, target, { recursive: true, errorOnExist: true, force: false, preserveTimestamps: true });
  const sourceFiles = listFilesRecursive(source);
  const mismatched = sourceFiles.filter(
    (relativePath) => !haveSameFileContent(path.join(source, relativePath), path.join(target, relativePath)),
  );
  return { fileCount: sourceFiles.length, mismatched };
};

/** Rename, or copy and delete when the two paths are on different volumes. @param {string} fromPath @param {string} toPath */
export const moveEntry = (fromPath, toPath) => {
  try {
    renameWithRetry(fromPath, toPath);
  } catch (error) {
    const isCrossDevice = error instanceof Error && 'code' in error && error.code === 'EXDEV';
    if (!isCrossDevice) throw error;
    fs.cpSync(fromPath, toPath, { recursive: true, errorOnExist: true, force: false, preserveTimestamps: true });
    fs.rmSync(fromPath, { recursive: true });
  }
};

/** @param {Date} date */
export const formatLocalDate = (date) => {
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${date.getFullYear()}-${month}-${day}`;
};
