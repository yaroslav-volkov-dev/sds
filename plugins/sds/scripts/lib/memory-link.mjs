import fs from 'node:fs';
import path from 'node:path';
import { formatLocalDate, haveSameFileContent, isDirectory, moveEntry } from './fs-utils.mjs';
import { pathsEqual } from './normalize.mjs';

/** Claude Code shortens longer folder names with a hash it does not document. */
const MAX_PROJECT_DIR_NAME_LENGTH = 200;
const MERGE_DIR_PREFIX = '_merge-';
const MEMORY_INDEX_FILE = 'MEMORY.md';

/**
 * Claude Code's folder name for a project: every character other than A-Z, a-z and 0-9 becomes "-".
 * @param {string} projectRoot
 */
export const sanitizeProjectDirName = (projectRoot) => projectRoot.replace(/[^a-zA-Z0-9]/g, '-');

/**
 * @param {import('./locations.mjs').Locations} locations
 * @param {string | null} transcriptPath
 */
const readTranscriptProjectName = (locations, transcriptPath) => {
  if (!transcriptPath) return null;
  const projectDir = path.dirname(path.resolve(transcriptPath));
  const isInProjectsRoot = pathsEqual(path.dirname(projectDir), locations.projectsRoot);
  return isInProjectsRoot ? path.basename(projectDir) : null;
};

/**
 * @typedef {{ ok: true, name: string, memoryDir: string, computedName: string }
 *   | { ok: false, reason: string }} MemoryLocation
 */

/**
 * The auto memory folder Claude Code uses for a project. When the session runs in the project root,
 * the folder Claude Code put this session's transcript in is the authority.
 *
 * @param {{ locations: import('./locations.mjs').Locations, projectRoot: string, sessionCwd?: string | null, transcriptPath?: string | null }} input
 * @returns {MemoryLocation}
 */
export const resolveMemoryLocation = ({ locations, projectRoot, sessionCwd = null, transcriptPath = null }) => {
  const computedName = sanitizeProjectDirName(projectRoot);
  const isSessionAtRoot = sessionCwd !== null && pathsEqual(sessionCwd, projectRoot);
  const transcriptName = isSessionAtRoot ? readTranscriptProjectName(locations, transcriptPath) : null;
  const name = transcriptName ?? computedName;
  if (name.length > MAX_PROJECT_DIR_NAME_LENGTH) {
    return {
      ok: false,
      reason: `Claude Code's folder name for ${projectRoot} is longer than ${MAX_PROJECT_DIR_NAME_LENGTH} characters and is shortened in a way the plugin cannot reproduce`,
    };
  }
  return { ok: true, name, memoryDir: path.join(locations.projectsRoot, name, 'memory'), computedName };
};

/** @param {string} linkPath @param {string} target */
const linksTo = (linkPath, target) => {
  try {
    return pathsEqual(fs.realpathSync(linkPath), fs.realpathSync(target));
  } catch {
    return false;
  }
};

/** @param {string} linkPath */
const readLinkTarget = (linkPath) => {
  try {
    return fs.readlinkSync(linkPath);
  } catch {
    return null;
  }
};

/**
 * @typedef {{ state: 'missing' } | { state: 'linked' } | { state: 'linked-elsewhere', currentTarget: string | null }
 *   | { state: 'directory' } | { state: 'blocked' }} MemoryDirState
 */

/** @param {string} memoryDir @param {string | null} target @returns {MemoryDirState} */
export const inspectMemoryDir = (memoryDir, target) => {
  const stats = fs.lstatSync(memoryDir, { throwIfNoEntry: false });
  if (stats === undefined) return { state: 'missing' };
  if (stats.isSymbolicLink()) {
    const pointsToTarget = target !== null && linksTo(memoryDir, target);
    return pointsToTarget ? { state: 'linked' } : { state: 'linked-elsewhere', currentTarget: readLinkTarget(memoryDir) };
  }
  return stats.isDirectory() ? { state: 'directory' } : { state: 'blocked' };
};

/** On Windows a junction, which needs no administrator rights. @param {string} target @param {string} linkPath */
const createLink = (target, linkPath) => {
  fs.mkdirSync(path.dirname(linkPath), { recursive: true });
  fs.symlinkSync(target, linkPath, process.platform === 'win32' ? 'junction' : 'dir');
};

/** @param {string} directory @param {string} name @param {number} [attempt] @returns {string} */
const findFreePath = (directory, name, attempt = 1) => {
  const parsed = path.parse(name);
  const candidate = attempt === 1 ? name : `${parsed.name}-${attempt}${parsed.ext}`;
  const candidatePath = path.join(directory, candidate);
  return fs.existsSync(candidatePath) ? findFreePath(directory, name, attempt + 1) : candidatePath;
};

/**
 * @param {{ sourceDir: string, target: string, mergeDir: string, name: string }} input
 * @returns {'moved' | 'duplicate' | 'clashed'}
 */
const moveMemoryEntry = ({ sourceDir, target, mergeDir, name }) => {
  const fromPath = path.join(sourceDir, name);
  const toPath = path.join(target, name);
  if (!fs.existsSync(toPath)) {
    moveEntry(fromPath, toPath);
    return 'moved';
  }
  if (haveSameFileContent(fromPath, toPath)) {
    fs.rmSync(fromPath);
    return 'duplicate';
  }
  fs.mkdirSync(mergeDir, { recursive: true });
  moveEntry(fromPath, findFreePath(mergeDir, name));
  return 'clashed';
};

/**
 * Moves a real memory folder's files into the target. A name that already exists there is never overwritten:
 * the file goes to <target>/_merge-<date>/ for Claude to merge by hand; an identical copy is simply dropped.
 * @param {string} sourceDir @param {string} target @param {Date} now
 */
const moveMemoryContents = (sourceDir, target, now) => {
  const mergeDir = path.join(target, `${MERGE_DIR_PREFIX}${formatLocalDate(now)}`);
  const names = fs.readdirSync(sourceDir);
  const outcomes = names.map((name) => ({ name, outcome: moveMemoryEntry({ sourceDir, target, mergeDir, name }) }));
  const clashes = outcomes.filter(({ outcome }) => outcome === 'clashed').map(({ name }) => name);
  return {
    movedCount: outcomes.filter(({ outcome }) => outcome === 'moved').length,
    duplicateCount: outcomes.filter(({ outcome }) => outcome === 'duplicate').length,
    clashes,
    mergeDir: clashes.length > 0 ? mergeDir : null,
  };
};

/**
 * @typedef {{ action: 'created' } | { action: 'unchanged' } | { action: 'replaced', previousTarget: string | null }
 *   | { action: 'moved', movedCount: number, duplicateCount: number, clashes: string[], mergeDir: string | null }
 *   | { action: 'failed', reason: string }} MemoryLinkResult
 */

/** @type {Record<MemoryDirState['state'], (input: { memoryDir: string, target: string, now: Date, inspection: MemoryDirState }) => MemoryLinkResult>} */
const LINK_HANDLERS = {
  missing: ({ memoryDir, target }) => {
    createLink(target, memoryDir);
    return { action: 'created' };
  },
  linked: () => ({ action: 'unchanged' }),
  'linked-elsewhere': ({ memoryDir, target, inspection }) => {
    fs.unlinkSync(memoryDir);
    createLink(target, memoryDir);
    return { action: 'replaced', previousTarget: 'currentTarget' in inspection ? inspection.currentTarget : null };
  },
  directory: ({ memoryDir, target, now }) => {
    const moved = moveMemoryContents(memoryDir, target, now);
    fs.rmdirSync(memoryDir);
    createLink(target, memoryDir);
    return { action: 'moved', ...moved };
  },
  blocked: ({ memoryDir }) => ({ action: 'failed', reason: `${memoryDir} is a file, not a folder` }),
};

/**
 * Makes Claude Code's memory folder for the project a link to <config root>/memory/<key>/.
 * @param {{ memoryDir: string, target: string, now: Date }} input
 * @returns {MemoryLinkResult}
 */
export const ensureMemoryLink = ({ memoryDir, target, now }) => {
  try {
    fs.mkdirSync(target, { recursive: true });
    const inspection = inspectMemoryDir(memoryDir, target);
    return LINK_HANDLERS[inspection.state]({ memoryDir, target, now, inspection });
  } catch (error) {
    return { action: 'failed', reason: error instanceof Error ? error.message : String(error) };
  }
};

/** Leftovers of earlier merges that Claude has not finished. @param {string} target */
export const listMergeDirs = (target) => {
  if (!isDirectory(target)) return [];
  return fs
    .readdirSync(target, { withFileTypes: true })
    .filter((entry) => entry.isDirectory() && entry.name.startsWith(MERGE_DIR_PREFIX))
    .map((entry) => path.join(target, entry.name));
};

/** @param {string} target */
export const readMemoryIndex = (target) => {
  const indexPath = path.join(target, MEMORY_INDEX_FILE);
  return fs.existsSync(indexPath) ? fs.readFileSync(indexPath, 'utf8') : null;
};

/**
 * One sentence for the person or Claude about what happened to the memory folder.
 * @param {MemoryLinkResult} result @param {string} memoryDir @param {string} target
 */
export const describeMemoryLink = (result, memoryDir, target) => {
  switch (result.action) {
    case 'created':
      return `Linked ${memoryDir} to ${target}.`;
    case 'unchanged':
      return `${memoryDir} already links to ${target}.`;
    case 'replaced':
      return `${memoryDir} linked to ${result.previousTarget ?? 'another folder'}; it now links to ${target}.`;
    case 'moved': {
      const clashNote =
        result.mergeDir === null ? '' : ` ${result.clashes.length} file(s) whose names were taken went to ${result.mergeDir}.`;
      return `Moved ${result.movedCount} file(s) from the old memory folder ${memoryDir} to ${target} and linked it there.${clashNote}`;
    }
    case 'failed':
      return `Could not link ${memoryDir} to ${target}: ${result.reason}.`;
  }
};
