import fs from 'node:fs';
import path from 'node:path';
import { describeSignal, renderFailure, renderFound, renderLegacy, renderNotInitialised, renderUnknown } from '../context.mjs';
import { isDirectory, listVisibleEntries } from '../fs-utils.mjs';
import { sdsDirOf } from '../locations.mjs';
import { listMergeDirs, readMemoryIndex } from '../memory-link.mjs';
import { pathsEqual, toCommandPath } from '../normalize.mjs';
import { readProject, signalsOf } from '../project.mjs';
import { describeSdsFileCommands } from './sds-file.mjs';
import { recognizeProject } from '../recognize.mjs';
import { findProjectEntry, listProjectKeys, loadRegistry, mergeSignals, repoKeyOf, saveRegistry, withProjectEntry, withRepo } from '../registry.mjs';
import {
  HOOK_FIRST_COMMIT_TIMEOUT_MS,
  linkMemory,
  parseHookInput,
  readConstitution,
  readCoreRules,
  succeed,
  withoutLegacyMark,
} from './shared.mjs';

/** Link actions after which Claude Code may have read the memory folder before it pointed at the SDS memory. */
const FRESH_LINK_ACTIONS = new Set(['created', 'replaced', 'moved']);

/** @param {unknown} value */
const stringOrNull = (value) => (typeof value === 'string' && value.trim() !== '' ? value : null);

/** @param {import('../registry.mjs').ProjectEntry} entry */
const dropStaleLegacyMark = (entry) =>
  entry.legacySds !== undefined && !isDirectory(entry.legacySds) ? withoutLegacyMark(entry) : entry;

/**
 * A repository moved since the last session: its role keeps pointing at where it is now.
 * Another clone of the same remote does not take the path while the recorded folder still holds a repository.
 * @param {import('../registry.mjs').ProjectEntry} entry @param {import('../project.mjs').Project} project
 */
const withCurrentRepoPath = (entry, project) => {
  const repoKey = repoKeyOf(project);
  const info = entry.repos?.[repoKey];
  const isPathCurrent =
    info === undefined || pathsEqual(info.path, project.root) || fs.existsSync(path.join(info.path, '.git'));
  return isPathCurrent ? entry : withRepo(entry, repoKey, { ...info, path: project.root });
};

/** @param {import('../project.mjs').Project} project */
const describeSharedFolder = (project) =>
  project.hasNestedRepos
    ? [`This folder (${project.root}) is the project's shared folder, not a repository: the repositories are inside it. To give one a role, run role with --cwd <repository path>.`]
    : [];

/**
 * Lines for the project's repositories, and how to give this one a role when the project has others.
 * In the project's shared folder none of them is this one.
 * @param {{ entry: import('../registry.mjs').ProjectEntry | null, project: import('../project.mjs').Project, scriptPath: string }} input
 */
const describeRepos = ({ entry, project, scriptPath }) => {
  const repos = Object.entries(entry?.repos ?? {});
  const currentKey = repoKeyOf(project);
  const repoLines = repos.map(([repoKey, info]) => {
    const thisMark = !project.hasNestedRepos && repoKey === currentKey ? ' (this repository)' : '';
    const remoteNote = repoKey.startsWith('path:') ? '' : `, ${repoKey}`;
    return `- ${info.role}${thisMark}: ${info.path}${remoteNote}`;
  });
  const hasOtherRepos = repos.some(([repoKey]) => repoKey !== currentKey);
  const hasOwnRole = repos.some(([repoKey]) => repoKey === currentKey);
  const roleNote =
    hasOtherRepos && !hasOwnRole && !project.hasNestedRepos
      ? [`- This repository (${project.root}) has no role yet: ask the owner what it is and run node "${toCommandPath(scriptPath)}" role "<role>".`]
      : [];
  return [...repoLines, ...roleNote];
};

/**
 * Adds this folder's current signals to its project and saves the registry only when something changed.
 * @param {{ registry: import('../registry.mjs').Registry, key: string, project: import('../project.mjs').Project, registryPath: string }} input
 * @returns {string | null} a note when the registry could not be saved
 */
const recordCurrentSignals = ({ registry, key, project, registryPath }) => {
  const entry = findProjectEntry(registry, key);
  if (entry === null) return null;
  const merged = mergeSignals(entry, signalsOf(project));
  const withoutStaleMark = dropStaleLegacyMark(merged.record);
  const updatedEntry = withCurrentRepoPath(withoutStaleMark, project);
  const hasChanged = merged.changed || updatedEntry !== merged.record;
  if (!hasChanged) return null;
  try {
    saveRegistry(registryPath, withProjectEntry(registry, key, updatedEntry));
    return null;
  } catch (error) {
    return `The registry could not be updated with this folder's signals: ${error instanceof Error ? error.message : String(error)}.`;
  }
};

/**
 * @param {import('./shared.mjs').MemoryLinkOutcome} memory
 * @returns {string[]}
 */
const describeMemoryForSession = (memory) => {
  const { location, result } = memory;
  const nameNote =
    location.ok && location.name !== location.computedName
      ? `Claude Code keeps this project's data in projects/${location.name}, not projects/${location.computedName} as computed from the path; the memory link uses ${location.name}.`
      : null;
  const linkNote = result === null || result.action !== 'unchanged' ? memory.description : null;
  const mergeNotes = listMergeDirs(memory.target).map(
    (mergeDir) =>
      `Memory files set aside in ${mergeDir}: their names were already taken. Merge each into the memory file of the same name, update MEMORY.md, then delete that folder.`,
  );
  return [nameNote, linkNote, ...mergeNotes].filter((note) => note !== null);
};

/**
 * @param {{ registry: import('../registry.mjs').Registry, recognition: { key: string, signal: import('../recognize.mjs').Signal, byPath: boolean }, project: import('../project.mjs').Project, context: import('./shared.mjs').CommandContext, sessionCwd: string, transcriptPath: string | null }} input
 */
const renderFoundProject = ({ registry, recognition, project, context, sessionCwd, transcriptPath }) => {
  const { locations, now } = context;
  const registryNote = recordCurrentSignals({ registry, key: recognition.key, project, registryPath: locations.registryPath });
  const memory = linkMemory({ locations, key: recognition.key, projectRoot: project.root, sessionCwd, transcriptPath, now });
  const isFreshLink = memory.result !== null && FRESH_LINK_ACTIONS.has(memory.result.action);
  const memoryIndexContent = isFreshLink ? readMemoryIndex(memory.target) : null;
  const sdsDir = sdsDirOf(locations, recognition.key);
  const updatedRead = loadRegistry(locations.registryPath);
  const latestRegistry = updatedRead.status === 'ok' ? updatedRead.registry : registry;
  return renderFound({
    key: recognition.key,
    sdsDir,
    entries: listVisibleEntries(sdsDir),
    memoryTarget: memory.target,
    signalText: describeSignal(recognition.signal, recognition.byPath),
    notes: [describeSdsFileCommands(context.scriptPath), ...describeSharedFolder(project), ...describeMemoryForSession(memory), ...(registryNote === null ? [] : [registryNote]), ...project.warnings],
    repoLines: describeRepos({ entry: findProjectEntry(latestRegistry, recognition.key), project, scriptPath: context.scriptPath }),
    memoryIndex: memoryIndexContent === null ? null : { path: path.join(memory.target, 'MEMORY.md'), content: memoryIndexContent },
    coreRules: readCoreRules(context.scriptPath),
    constitution: readConstitution(context.scriptPath),
  });
};

/** The plugin's name in its own marketplace.json and plugin.json. */
const PLUGIN_NAME = 'sds';

/** @param {string} filePath @returns {any} */
const readJsonOrNull = (filePath) => {
  try {
    return JSON.parse(fs.readFileSync(filePath, 'utf8'));
  } catch {
    return null;
  }
};

/**
 * The source of this plugin: a marketplace that lists it, or the plugin's own folder. Its records are the code
 * itself, so it is no SDS project and needs no question.
 * @param {import('../project.mjs').Project} project
 */
const isPluginSource = (project) =>
  [project.toplevel, project.root]
    .filter((root) => root !== null)
    .some((root) => {
      const marketplace = readJsonOrNull(path.join(root, '.claude-plugin', 'marketplace.json'));
      const plugin = readJsonOrNull(path.join(root, '.claude-plugin', 'plugin.json'));
      const listsPlugin = Array.isArray(marketplace?.plugins) && marketplace.plugins.some((entry) => entry?.name === PLUGIN_NAME);
      return listsPlugin || plugin?.name === PLUGIN_NAME;
    });

/** @param {import('./shared.mjs').CommandContext} context */
const buildSessionContext = (context) => {
  const { locations, now } = context;
  const hookInput = parseHookInput(context.stdinText);
  const sessionCwd = context.cwdGiven ? context.cwd : (stringOrNull(hookInput.cwd) ?? context.cwd);
  const transcriptPath = stringOrNull(hookInput.transcript_path);
  if (!isDirectory(sessionCwd)) return '';

  const registryRead = loadRegistry(locations.registryPath);
  if (registryRead.status === 'missing') {
    const project = readProject({ cwd: sessionCwd, locations, now });
    return renderNotInitialised({
      indexV1Path: fs.existsSync(locations.indexV1Path) ? locations.indexV1Path : null,
      legacySdsDir: project.legacySdsDir,
    });
  }
  if (registryRead.status === 'invalid') return renderFailure(`${registryRead.error} (${locations.registryPath}).`);

  const { registry } = registryRead;
  const project = readProject({ cwd: sessionCwd, locations, now, firstCommitTimeoutMs: HOOK_FIRST_COMMIT_TIMEOUT_MS });
  const recognition = recognizeProject(registry, project);
  if (project.legacySdsDir !== null) {
    return renderLegacy({
      legacySdsDir: project.legacySdsDir,
      entries: listVisibleEntries(project.legacySdsDir),
      knownKey: recognition.status === 'found' ? recognition.key : null,
      repoLines:
        recognition.status === 'found'
          ? describeRepos({ entry: findProjectEntry(registry, recognition.key), project, scriptPath: context.scriptPath })
          : [],
      coreRules: readCoreRules(context.scriptPath),
      constitution: readConstitution(context.scriptPath),
      writeCommands: describeSdsFileCommands(context.scriptPath),
    });
  }
  switch (recognition.status) {
    case 'ignored':
      return '';
    case 'unknown':
      if (isPluginSource(project)) return '';
      return renderUnknown({
        reason: recognition.reason,
        candidates: recognition.candidates,
        keys: listProjectKeys(registry),
        root: project.root,
        folderName: path.basename(project.root),
        scriptPath: context.scriptPath,
        mayBeNoProject: !project.isGit && recognition.reason !== 'ambiguous',
      });
    case 'found':
      return renderFoundProject({ registry, recognition, project, context, sessionCwd, transcriptPath });
  }
};

/**
 * Hook mode: prints the session context and never fails the session over an expected situation.
 * @param {import('./shared.mjs').CommandContext} context
 * @returns {import('./shared.mjs').CommandResult}
 */
export const runSessionStart = (context) => {
  try {
    return succeed(buildSessionContext(context));
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    const stack = error instanceof Error && error.stack ? `${error.stack}\n` : '';
    return { exitCode: 0, stdout: `${renderFailure(`session start failed: ${message}.`)}\n`, stderr: stack };
  }
};
