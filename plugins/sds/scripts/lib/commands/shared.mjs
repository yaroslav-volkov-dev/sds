import fs from 'node:fs';
import path from 'node:path';
import { SdsError } from '../errors.mjs';
import { isDirectory } from '../fs-utils.mjs';
import { fillTerms } from '../language.mjs';
import { memoryTargetOf } from '../locations.mjs';
import { describeMemoryLink, ensureMemoryLink, resolveMemoryLocation } from '../memory-link.mjs';
import { pathsEqual } from '../normalize.mjs';
import { readProject, signalsOf } from '../project.mjs';
import {
  createProjectEntry,
  detachLocationSignals,
  findProjectEntry,
  mergeSignals,
  saveRegistry,
  withProjectEntry,
} from '../registry.mjs';

/** Commands run by Claude or the owner may take their time on a huge repository; the hook may not. */
export const CLI_FIRST_COMMIT_TIMEOUT_MS = 120_000;
export const HOOK_FIRST_COMMIT_TIMEOUT_MS = 3_000;

/**
 * @typedef {object} CommandOptions
 * @property {string} [cwd]
 * @property {boolean} [json]
 * @property {boolean} [new]
 * @property {string} [key]
 *
 * @typedef {object} CommandContext
 * @property {import('../locations.mjs').Locations} locations
 * @property {string} cwd
 * @property {boolean} cwdGiven
 * @property {CommandOptions} options
 * @property {string[]} positionals
 * @property {string} stdinText
 * @property {string} scriptPath
 * @property {Date} now
 *
 * @typedef {{ exitCode: number, stdout: string, stderr: string }} CommandResult
 */

/** A hook's JSON input from stdin; empty or broken input reads as an empty object. @param {string} stdinText @returns {Record<string, unknown>} */
export const parseHookInput = (stdinText) => {
  if (stdinText.trim() === '') return {};
  try {
    const data = JSON.parse(stdinText);
    return data !== null && typeof data === 'object' && !Array.isArray(data) ? data : {};
  } catch {
    return {};
  }
};

/** A non-empty string field of a hook's input, or null. @param {unknown} value */
export const stringOrNull = (value) => (typeof value === 'string' && value !== '' ? value : null);

/** @param {string} text @returns {CommandResult} */
export const succeed =(text) => ({ exitCode: 0, stdout: text === '' || text.endsWith('\n') ? text : `${text}\n`, stderr: '' });

/** @param {unknown} data @returns {CommandResult} */
export const succeedWithJson = (data) => succeed(JSON.stringify(data, null, 2));

/** @param {string} folder */
export const assertFolderExists = (folder) => {
  if (!isDirectory(folder)) throw new SdsError(`Folder not found: ${folder}`);
};

/** @param {CommandContext} context @param {string} usage */
export const assertNoPositionals = (context, usage) => {
  if (context.positionals.length > 0) throw new SdsError(`Unexpected argument "${context.positionals[0]}". Usage: ${usage}`);
};

/** @param {CommandContext} context */
export const readProjectForCommand = (context) => {
  assertFolderExists(context.cwd);
  return readProject({
    cwd: context.cwd,
    locations: context.locations,
    now: context.now,
    firstCommitTimeoutMs: CLI_FIRST_COMMIT_TIMEOUT_MS,
  });
};

/**
 * SDS projects that hold the repositories inside the project's shared folder, found by their first commits and remotes.
 * Linking or ignoring the shared folder takes those signals, and the repositories' roles, away from such a project.
 * @param {import('../registry.mjs').Registry} registry
 * @param {import('../project.mjs').Project} project
 */
export const listNestedRepoOwners = (registry, project) => {
  if (!project.hasNestedRepos) return [];
  const signals = signalsOf(project);
  return Object.entries(registry.projects)
    .filter(
      ([, entry]) =>
        entry.firstCommits.some((commit) => signals.firstCommits.includes(commit)) ||
        entry.remotes.some((remote) => signals.remotes.includes(remote)),
    )
    .map(([key]) => key)
    .sort((left, right) => left.localeCompare(right));
};

/** @param {string} scriptPath @param {string} fileName */
const readRulesFile = (scriptPath, fileName) => {
  const rulesPath = path.join(path.dirname(scriptPath), '..', 'rules', fileName);
  return fs.existsSync(rulesPath) ? fs.readFileSync(rulesPath, 'utf8') : null;
};

/** @param {string} scriptPath */
export const readCoreRules = (scriptPath) => readRulesFile(scriptPath, 'core.md');

/** The constitution is put above everything else the hook gives a session. @param {string} scriptPath */
export const readConstitution = (scriptPath) => readRulesFile(scriptPath, 'constitution.md');

/** How to write to the owner: given with every message, where the session context has no room left. @param {string} scriptPath */
export const readOwnerTextRule = (scriptPath) => readRulesFile(scriptPath, 'owner-text.md');

/**
 * The order of work on a task, the presentation format and polls: given with every message, like the rule above, and
 * with every poll the plugin keeps from the owner. A template: its `{{takeOption}}`, `{{startQuestion}}` and other
 * terms are filled in the plugin's language.
 * @param {string} scriptPath @param {import('../language.mjs').Terms} terms
 */
export const readWorkOrderRule = (scriptPath, terms) => {
  const template = readRulesFile(scriptPath, 'work-order.md');
  return template === null ? null : fillTerms(template, terms);
};

/**
 * @typedef {object} MemoryLinkOutcome
 * @property {string} target
 * @property {import('../memory-link.mjs').MemoryLocation} location
 * @property {import('../memory-link.mjs').MemoryLinkResult | null} result null when linking was skipped
 * @property {string} description
 */

/**
 * @param {{ locations: import('../locations.mjs').Locations, key: string, projectRoot: string, sessionCwd: string | null, transcriptPath: string | null, now: Date }} input
 * @returns {MemoryLinkOutcome}
 */
export const linkMemory = ({ locations, key, projectRoot, sessionCwd, transcriptPath, now }) => {
  const target = memoryTargetOf(locations, key);
  const location = resolveMemoryLocation({ locations, projectRoot, sessionCwd, transcriptPath });
  if (!location.ok) return { target, location, result: null, description: `Memory link skipped: ${location.reason}.` };
  const result = ensureMemoryLink({ memoryDir: location.memoryDir, target, now });
  return { target, location, result, description: describeMemoryLink(result, location.memoryDir, target) };
};

/** @param {import('../project.mjs').Signals} signals */
export const describeSignals = (signals) => {
  const firstCommits = `${signals.firstCommits.length} first commit(s)`;
  const remotes = signals.remotes.length === 0 ? 'no remote' : `remote ${signals.remotes.join(', ')}`;
  return `${firstCommits}, ${remotes}, path ${signals.paths.join(', ')}`;
};

/** @param {import('../registry.mjs').ProjectEntry} entry */
export const withoutLegacyMark = (entry) =>
  /** @type {import('../registry.mjs').ProjectEntry} */ (
    Object.fromEntries(Object.entries(entry).filter(([field]) => field !== 'legacySds'))
  );

/**
 * Records the project's signals under the key, takes its path and remote away from other records,
 * saves the registry and links the memory folder.
 *
 * @param {{ registry: import('../registry.mjs').Registry, key: string, project: import('../project.mjs').Project, context: CommandContext, movedLegacySds?: string | null }} input
 */
export const attachProject = ({ registry, key, project, context, movedLegacySds = null }) => {
  const signals = signalsOf(project);
  const detached = detachLocationSignals(registry, signals, key);
  const entry = findProjectEntry(detached.registry, key) ?? createProjectEntry(context.now);
  const isLegacyMarkMoved =
    movedLegacySds !== null && entry.legacySds !== undefined && pathsEqual(entry.legacySds, movedLegacySds);
  const merged = mergeSignals(isLegacyMarkMoved ? withoutLegacyMark(entry) : entry, signals).record;
  const updatedRegistry = withProjectEntry(detached.registry, key, merged);
  saveRegistry(context.locations.registryPath, updatedRegistry);
  const memory = linkMemory({
    locations: context.locations,
    key,
    projectRoot: project.root,
    sessionCwd: context.cwd,
    transcriptPath: null,
    now: context.now,
  });
  return { signals, detachedFrom: detached.detachedFrom, droppedIgnored: detached.droppedIgnored, memory };
};

/**
 * Report lines shared by link and migrate.
 * @param {ReturnType<typeof attachProject>} attached
 * @param {import('../project.mjs').Project} project
 */
export const describeAttachment = (attached, project) => {
  const { result, target } = attached.memory;
  const mergeDir = result?.action === 'moved' ? result.mergeDir : null;
  const isFreshLink = result !== null && ['created', 'replaced', 'moved'].includes(result.action);
  const memoryIndexPath = path.join(target, 'MEMORY.md');
  const memoryIndexNote =
    isFreshLink && fs.existsSync(memoryIndexPath)
      ? `This session started before the memory link existed: read ${memoryIndexPath} now.`
      : null;
  return [
    `Recorded: ${describeSignals(attached.signals)}.`,
    attached.detachedFrom.length > 0 ? `This folder's path and remote were taken from: ${attached.detachedFrom.join(', ')}.` : null,
    attached.droppedIgnored > 0 ? `Removed the "no SDS" mark for this folder.` : null,
    `Memory: ${attached.memory.description}`,
    memoryIndexNote,
    mergeDir === null
      ? null
      : `Merge each file in ${mergeDir} into the memory file of the same name, update MEMORY.md, then delete that folder.`,
    ...project.warnings.map((warning) => `Note: ${warning}.`),
  ].filter((line) => line !== null);
};
