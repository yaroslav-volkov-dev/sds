import fs from 'node:fs';
import { describeSignal, describeUnknownReason } from '../context.mjs';
import { isDirectory } from '../fs-utils.mjs';
import { memoryTargetOf, sdsDirOf } from '../locations.mjs';
import { inspectMemoryDir, listMergeDirs, resolveMemoryLocation } from '../memory-link.mjs';
import { readPluginVersion } from '../plugin-version.mjs';
import { recognizeProject } from '../recognize.mjs';
import { findProjectEntry, listProjectKeys, loadRegistry, repoKeyOf } from '../registry.mjs';
import { assertNoPositionals, readProjectForCommand, succeed, succeedWithJson } from './shared.mjs';

/**
 * @typedef {'not-initialised' | 'registry-invalid' | 'legacy' | 'found' | 'ignored' | 'unknown'} SessionStartMode
 */

/** @param {string} directory */
const countEntries = (directory) => (isDirectory(directory) ? fs.readdirSync(directory).length : 0);

/**
 * Claude Code's memory folder for this project and what is in it; with a key, whether it links to the SDS memory.
 * @param {{ locations: import('../locations.mjs').Locations, project: import('../project.mjs').Project, key: string | null }} input
 */
const inspectMemory = ({ locations, project, key }) => {
  const location = resolveMemoryLocation({ locations, projectRoot: project.root, sessionCwd: project.cwd });
  if (!location.ok) return { skipped: location.reason };
  const target = key === null ? null : memoryTargetOf(locations, key);
  const inspection = inspectMemoryDir(location.memoryDir, target);
  return {
    memoryDir: location.memoryDir,
    target,
    state: inspection.state,
    currentTarget: 'currentTarget' in inspection ? inspection.currentTarget : null,
    fileCount: inspection.state === 'directory' ? countEntries(location.memoryDir) : null,
    mergeDirs: target === null ? [] : listMergeDirs(target),
  };
};

/**
 * What session-start prints for this folder, in the same order of checks.
 * @param {import('../registry.mjs').RegistryRead['status']} registryState
 * @param {import('../project.mjs').Project} project
 * @param {import('../recognize.mjs').Recognition | null} recognition
 * @returns {SessionStartMode}
 */
const decideSessionStartMode = (registryState, project, recognition) => {
  if (registryState === 'missing') return 'not-initialised';
  if (registryState === 'invalid' || recognition === null) return 'registry-invalid';
  if (project.legacySdsDir !== null) return 'legacy';
  return recognition.status;
};

/** @param {import('./shared.mjs').CommandContext} context */
const buildStatusReport = (context) => {
  const { locations } = context;
  const registryRead = loadRegistry(locations.registryPath);
  const project = readProjectForCommand(context);
  const registry = registryRead.status === 'ok' ? registryRead.registry : null;
  const recognition = registry === null ? null : recognizeProject(registry, project);
  const key = recognition?.status === 'found' ? recognition.key : null;
  const sessionStart = decideSessionStartMode(registryRead.status, project, recognition);
  return {
    plugin: { version: readPluginVersion(context.scriptPath), scriptPath: context.scriptPath },
    configRoot: locations.configRoot,
    registry: {
      path: locations.registryPath,
      state: registryRead.status,
      error: registryRead.status === 'invalid' ? registryRead.error : null,
      keys: registry === null ? [] : listProjectKeys(registry),
      ignoredCount: registry === null ? 0 : registry.ignored.length,
    },
    legacy: {
      indexV1: fs.existsSync(locations.indexV1Path) ? locations.indexV1Path : null,
      inRepository: project.legacySdsDir,
    },
    project: {
      cwd: project.cwd,
      root: project.root,
      git: project.isGit,
      shallow: project.isShallow,
      hasCommits: project.hasCommits,
      firstCommitState: project.firstCommitState,
      firstCommits: project.firstCommits,
      remotes: project.remotes,
      path: project.path,
      warnings: project.warnings,
    },
    recognition: describeRecognition(recognition, locations),
    repos: registry === null || key === null ? [] : listRepos(findProjectEntry(registry, key), project),
    sessionStart,
    memory: inspectMemory({ locations, project, key }),
  };
};

/**
 * In the project's shared folder no repository is the current one.
 * @param {import('../registry.mjs').ProjectEntry | null} entry @param {import('../project.mjs').Project} project
 */
const listRepos = (entry, project) =>
  Object.entries(entry?.repos ?? {}).map(([repoKey, info]) => ({
    repoKey,
    ...info,
    isCurrent: !project.hasNestedRepos && repoKey === repoKeyOf(project),
  }));

/**
 * @param {import('../recognize.mjs').Recognition | null} recognition
 * @param {import('../locations.mjs').Locations} locations
 */
const describeRecognition = (recognition, locations) => {
  if (recognition === null) return null;
  switch (recognition.status) {
    case 'found':
      return {
        ...recognition,
        signalText: describeSignal(recognition.signal, recognition.byPath),
        sdsDir: sdsDirOf(locations, recognition.key),
      };
    case 'ignored':
      return { ...recognition, signalText: describeSignal(recognition.signal, false) };
    case 'unknown':
      return { ...recognition, reasonText: describeUnknownReason(recognition.reason, recognition.candidates) };
  }
};

/** @type {Record<SessionStartMode, string>} */
const SESSION_START_TEXT = {
  'not-initialised': 'suggests /sds:init',
  'registry-invalid': 'reports the broken registry',
  legacy: 'points Claude to the SDS inside the repository',
  found: 'gives Claude the SDS path, the memory path and the rules',
  ignored: 'stays silent ("no SDS" for this folder)',
  unknown: 'asks the owner which SDS project this folder belongs to',
};

/** @param {ReturnType<typeof inspectMemory>} memory */
const describeMemoryLine = (memory) => {
  if ('skipped' in memory) return `Memory: not linked: ${memory.skipped}.`;
  const states = {
    missing: `${memory.memoryDir} does not exist yet`,
    linked: `${memory.memoryDir} links to ${memory.target}`,
    'linked-elsewhere': `${memory.memoryDir} links to ${memory.currentTarget ?? 'another folder'}`,
    directory: `${memory.memoryDir} is a plain folder with ${memory.fileCount ?? 0} entr${memory.fileCount === 1 ? 'y' : 'ies'}`,
    blocked: `${memory.memoryDir} is a file, not a folder`,
  };
  return `Memory: ${states[memory.state]}.`;
};

/** @param {ReturnType<typeof describeRecognition>} recognition */
const describeRecognitionLine = (recognition) => {
  if (recognition === null) return null;
  switch (recognition.status) {
    case 'found':
      return `Recognised as "${recognition.key}" by ${recognition.signalText}; SDS folder ${recognition.sdsDir}.`;
    case 'ignored':
      return `Marked "no SDS" (matched by ${recognition.signalText}).`;
    case 'unknown':
      return `Not recognised: ${recognition.reasonText}.`;
  }
};

/** @param {ReturnType<typeof buildStatusReport>} report */
const renderStatusText = (report) => {
  const { registry, legacy, project, recognition } = report;
  const registryLines = {
    ok: `Registry: ${registry.path} (${registry.keys.length} project(s), ${registry.ignoredCount} "no SDS" folder(s)).`,
    missing: 'Registry: not set up on this machine; run /sds:init.',
    invalid: `Registry: unreadable: ${registry.error}.`,
  };
  const firstCommitText = project.firstCommits.length > 0 ? project.firstCommits.join(', ') : project.firstCommitState;
  const gitDetails = [
    project.shallow ? 'shallow clone' : null,
    project.hasCommits ? null : 'no commits',
    `first commits: ${firstCommitText}`,
    `remotes: ${project.remotes.join(', ') || 'none'}`,
  ].filter((detail) => detail !== null);
  const projectLine = project.git
    ? `Project: ${project.root} (git; ${gitDetails.join('; ')}).`
    : `Project: ${project.root} (not a git repository).`;
  return [
    `Plugin: sds ${report.plugin.version ?? 'version unknown'} (${report.plugin.scriptPath}).`,
    `Config root: ${report.configRoot}`,
    registryLines[registry.state],
    legacy.indexV1 === null ? null : `SDS v1 index not imported yet: ${legacy.indexV1}.`,
    legacy.inRepository === null ? null : `SDS inside the repository: ${legacy.inRepository} (/sds:migrate moves it).`,
    projectLine,
    describeRecognitionLine(recognition),
    ...report.repos.map((repo) => `Repository "${repo.role}"${repo.isCurrent ? ' (this one)' : ''}: ${repo.path} (${repo.repoKey}).`),
    describeMemoryLine(report.memory),
    ...('mergeDirs' in report.memory ? report.memory.mergeDirs.map((mergeDir) => `Memory files waiting to be merged: ${mergeDir}.`) : []),
    `At session start the plugin ${SESSION_START_TEXT[report.sessionStart]}.`,
    ...project.warnings.map((warning) => `Note: ${warning}.`),
  ]
    .filter((line) => line !== null)
    .join('\n');
};

/** @param {import('./shared.mjs').CommandContext} context */
export const runStatus = (context) => {
  assertNoPositionals(context, 'status [--json] [--cwd <dir>]');
  const report = buildStatusReport(context);
  return context.options.json ? succeedWithJson(report) : succeed(renderStatusText(report));
};
