import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { SdsError } from '../errors.mjs';
import { isDirectory } from '../fs-utils.mjs';
import { parseIndexV1 } from '../index-v1.mjs';
import { sdsDirOf } from '../locations.mjs';
import { normalizePath, normalizeRemote, uniqueValues } from '../normalize.mjs';
import { readProject } from '../project.mjs';
import {
  createProjectEntry,
  createRegistry,
  findProjectEntry,
  loadRegistry,
  mergeSignals,
  saveRegistry,
  withProjectEntry,
} from '../registry.mjs';
import { assertNoPositionals, CLI_FIRST_COMMIT_TIMEOUT_MS, succeed, succeedWithJson } from './shared.mjs';

/**
 * @typedef {{ line: number, key?: string, text?: string, reason: string }} ImportProblem
 *
 * @typedef {object} ImportedProject
 * @property {string} key
 * @property {string} project
 * @property {number} repositories
 * @property {number} firstCommits
 * @property {number} remotes
 * @property {number} paths
 * @property {string | null} sdsInRepository
 */

/**
 * Signals of one repository listed in the index: its remote, and from the local path, if it still exists,
 * the first commits, the origin remote and an SDS still kept inside it.
 *
 * @param {import('../index-v1.mjs').IndexRepository} repository
 * @param {{ context: import('./shared.mjs').CommandContext, row: import('../index-v1.mjs').IndexRow }} input
 */
const readRepositorySignals = (repository, { context, row }) => {
  const listedRemote = repository.remote === null ? null : normalizeRemote(repository.remote);
  const remoteProblems =
    repository.remote !== null && listedRemote === null
      ? [{ line: row.line, key: row.key, reason: `remote "${repository.remote}" could not be read` }]
      : [];
  const listedRemotes = listedRemote === null ? [] : [listedRemote];
  if (repository.localPath === null) {
    return { firstCommits: [], remotes: listedRemotes, paths: [], legacySds: null, problems: remoteProblems };
  }
  if (!isDirectory(repository.localPath)) {
    return {
      firstCommits: [],
      remotes: listedRemotes,
      paths: [normalizePath(repository.localPath)],
      legacySds: null,
      problems: [
        ...remoteProblems,
        { line: row.line, key: row.key, reason: `local path ${repository.localPath} does not exist, so its first commits were not read` },
      ],
    };
  }
  const project = readProject({
    cwd: repository.localPath,
    locations: context.locations,
    now: context.now,
    firstCommitTimeoutMs: CLI_FIRST_COMMIT_TIMEOUT_MS,
  });
  const firstCommitProblem =
    project.isGit && project.firstCommitState !== 'ok'
      ? [{ line: row.line, key: row.key, reason: `${repository.localPath}: first commits not read (${project.firstCommitState})` }]
      : [];
  return {
    firstCommits: project.firstCommitState === 'ok' ? project.firstCommits : [],
    remotes: uniqueValues([...listedRemotes, ...project.remotes]),
    paths: [project.path],
    legacySds: project.legacySdsDir,
    problems: [...remoteProblems, ...firstCommitProblem],
  };
};

/**
 * @param {import('../registry.mjs').Registry} registry
 * @param {import('../index-v1.mjs').IndexRow} row
 * @param {import('./shared.mjs').CommandContext} context
 */
const importRow = (registry, row, context) => {
  const repositorySignals = row.repositories.map((repository) => readRepositorySignals(repository, { context, row }));
  const signals = {
    firstCommits: repositorySignals.flatMap((signal) => signal.firstCommits),
    remotes: repositorySignals.flatMap((signal) => signal.remotes),
    paths: repositorySignals.flatMap((signal) => signal.paths),
  };
  const legacySds = repositorySignals.map((signal) => signal.legacySds).find((found) => found !== null) ?? null;
  const entry = findProjectEntry(registry, row.key) ?? createProjectEntry(context.now);
  const merged = mergeSignals(entry, signals).record;
  const updatedEntry = legacySds === null ? merged : { ...merged, legacySds };
  const missingFolderProblems =
    !row.sdsInRepository && legacySds === null && !isDirectory(sdsDirOf(context.locations, row.key))
      ? [{ line: row.line, key: row.key, reason: `SDS folder ${sdsDirOf(context.locations, row.key)} does not exist` }]
      : [];
  const legacyNotFoundProblems =
    row.sdsInRepository && legacySds === null
      ? [{ line: row.line, key: row.key, reason: 'the index puts its SDS inside a repository, but no .claude/sds/ was found at its local paths' }]
      : [];
  return {
    registry: withProjectEntry(registry, row.key, updatedEntry),
    imported: {
      key: row.key,
      project: row.project,
      repositories: row.repositories.length,
      firstCommits: updatedEntry.firstCommits.length,
      remotes: updatedEntry.remotes.length,
      paths: updatedEntry.paths.length,
      sdsInRepository: legacySds,
    },
    problems: [...repositorySignals.flatMap((signal) => signal.problems), ...missingFolderProblems, ...legacyNotFoundProblems],
  };
};

/**
 * @param {import('../registry.mjs').Registry} registry
 * @param {import('./shared.mjs').CommandContext} context
 * @returns {{ registry: import('../registry.mjs').Registry, imported: ImportedProject[], problems: ImportProblem[] }}
 */
const importIndexV1 = (registry, context) => {
  const { locations } = context;
  const parsed = parseIndexV1(fs.readFileSync(locations.indexV1Path, 'utf8'), {
    homeDir: os.homedir(),
    configRoot: locations.configRoot,
  });
  const unreadable = parsed.problems.map(({ line, text, reason }) => ({ line, text, reason }));
  return parsed.rows.reduce(
    (accumulated, row) => {
      const rowImport = importRow(accumulated.registry, row, context);
      return {
        registry: rowImport.registry,
        imported: [...accumulated.imported, rowImport.imported],
        problems: [...accumulated.problems, ...rowImport.problems],
      };
    },
    { registry, imported: /** @type {ImportedProject[]} */ ([]), problems: /** @type {ImportProblem[]} */ (unreadable) },
  );
};

/** INDEX.v1.md, or INDEX.v1-2.md and so on when an earlier import left one. @param {string} indexPath */
const findRenameTarget = (indexPath, attempt = 1) => {
  const suffix = attempt === 1 ? '' : `-${attempt}`;
  const candidate = path.join(path.dirname(indexPath), `INDEX.v1${suffix}.md`);
  return fs.existsSync(candidate) ? findRenameTarget(indexPath, attempt + 1) : candidate;
};

/** @param {{ registryPath: string, created: boolean, indexV1: string | null, renamedTo: string | null, imported: ImportedProject[], problems: ImportProblem[] }} report */
const renderInitText = (report) => {
  const importedLines = report.imported.map((project) => {
    const inRepository = project.sdsInRepository === null ? '' : `; SDS still inside the repository at ${project.sdsInRepository}`;
    return `  ${project.key}: ${project.repositories} repositor${project.repositories === 1 ? 'y' : 'ies'}, ${project.firstCommits} first commit(s), ${project.remotes} remote(s), ${project.paths} path(s)${inRepository}`;
  });
  const problemLines = report.problems.map((problem) => `  line ${problem.line}${problem.key ? ` (${problem.key})` : ''}: ${problem.reason}${problem.text ? `: ${problem.text}` : ''}`);
  return [
    report.created ? `Created the SDS registry: ${report.registryPath}.` : `The SDS registry already exists: ${report.registryPath}.`,
    ...(report.indexV1 === null ? [] : [`Imported from the SDS v1 index ${report.indexV1}:`, ...importedLines]),
    ...(problemLines.length === 0 ? [] : ['Could not read everything:', ...problemLines]),
    report.renamedTo === null ? null : `Renamed the v1 index to ${report.renamedTo}.`,
    report.indexV1 === null && report.created ? 'Nothing to import: each project is linked when a session first opens it.' : null,
  ]
    .filter((line) => line !== null)
    .join('\n');
};

/**
 * First-time setup, safe to run again: creates the registry and imports an SDS v1 index.
 * In-repository SDS folders stay where they are.
 * @param {import('./shared.mjs').CommandContext} context
 */
export const runInit = (context) => {
  assertNoPositionals(context, 'init [--json]');
  const { locations } = context;
  const registryRead = loadRegistry(locations.registryPath);
  if (registryRead.status === 'invalid') throw new SdsError(`${registryRead.error} (${locations.registryPath}); fix or move it, then run init again.`);
  const created = registryRead.status === 'missing';
  const baseRegistry = registryRead.status === 'ok' ? registryRead.registry : createRegistry();
  const hasIndexV1 = fs.existsSync(locations.indexV1Path);
  const imported = hasIndexV1
    ? importIndexV1(baseRegistry, context)
    : { registry: baseRegistry, imported: [], problems: [] };
  if (created || hasIndexV1) saveRegistry(locations.registryPath, imported.registry);
  const renamedTo = hasIndexV1 ? findRenameTarget(locations.indexV1Path) : null;
  if (renamedTo !== null) fs.renameSync(locations.indexV1Path, renamedTo);
  const report = {
    registryPath: locations.registryPath,
    created,
    indexV1: hasIndexV1 ? locations.indexV1Path : null,
    renamedTo,
    imported: imported.imported,
    problems: imported.problems,
  };
  return context.options.json ? succeedWithJson(report) : succeed(renderInitText(report));
};
