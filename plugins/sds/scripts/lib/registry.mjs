import { SdsError } from './errors.mjs';
import { readJsonFile, writeJsonAtomic } from './fs-utils.mjs';
import { uniqueValues } from './normalize.mjs';

export const REGISTRY_VERSION = 1;

/** @type {readonly ('firstCommits' | 'remotes' | 'paths')[]} */
const SIGNAL_FIELDS = ['firstCommits', 'remotes', 'paths'];

/**
 * @typedef {object} ProjectEntry
 * @property {string[]} firstCommits
 * @property {string[]} remotes
 * @property {string[]} paths
 * @property {string} createdAt
 * @property {string} [legacySds] SDS folder still inside a repository, noted by `init` until `migrate` moves it
 * @property {Record<string, RepoInfo>} [repos] the project's repositories by repo key (see `repoKeyOf`)
 *
 * @typedef {object} RepoInfo
 * @property {string} role what the repository is in the project, set by the owner: "mobile app", "backend"
 * @property {string} path its root as last seen by a session; sessions update it after a move
 *
 * @typedef {object} IgnoredEntry
 * @property {string[]} firstCommits
 * @property {string[]} remotes
 * @property {string[]} paths
 * @property {string} ignoredAt
 *
 * @typedef {object} Registry
 * @property {number} version
 * @property {Record<string, ProjectEntry>} projects
 * @property {IgnoredEntry[]} ignored
 * @property {string} [language] the plugin's language on this machine: en, uk or ru (language.mjs); English when absent
 *
 * @typedef {{ status: 'missing' } | { status: 'invalid', error: string } | { status: 'ok', registry: Registry }} RegistryRead
 */

/** @returns {Registry} */
export const createRegistry = () => ({ version: REGISTRY_VERSION, projects: {}, ignored: [] });

/** @param {Date} now @returns {ProjectEntry} */
export const createProjectEntry = (now) => ({ firstCommits: [], remotes: [], paths: [], createdAt: now.toISOString() });

/** @param {unknown} value */
const isPlainObject = (value) => value !== null && typeof value === 'object' && !Array.isArray(value);

/** @param {unknown} value @returns {string[]} */
const readStringList = (value) => (Array.isArray(value) ? value.filter((item) => typeof item === 'string') : []);

/**
 * @template {object} T
 * @param {T & Partial<Record<'firstCommits' | 'remotes' | 'paths', unknown>>} record
 */
const withSignalLists = (record) => ({
  ...record,
  firstCommits: readStringList(record.firstCommits),
  remotes: readStringList(record.remotes),
  paths: readStringList(record.paths),
});

/** @template {object} T @param {T & { repos?: unknown }} record */
const withRepoList = (record) => (record.repos === undefined ? record : { ...record, repos: readRepos(record.repos) });

/** @param {unknown} data */
const findRegistryProblem = (data) => {
  if (!isPlainObject(data)) return 'registry.json does not hold a JSON object';
  const { version } = /** @type {{ version?: unknown }} */ (data);
  if (version !== REGISTRY_VERSION) {
    return `registry.json has format version ${String(version)}, this plugin reads version ${REGISTRY_VERSION}`;
  }
  return null;
};

/** @param {Record<string, unknown>} data @returns {Registry} */
const toRegistry = (data) => {
  const projects = isPlainObject(data.projects) ? /** @type {Record<string, unknown>} */ (data.projects) : {};
  const ignored = Array.isArray(data.ignored) ? data.ignored : [];
  return {
    ...data,
    version: REGISTRY_VERSION,
    projects: Object.fromEntries(
      Object.entries(projects)
        .filter(([, entry]) => isPlainObject(entry))
        .map(([key, entry]) => [key, /** @type {ProjectEntry} */ (withRepoList(withSignalLists(/** @type {object} */ (entry))))]),
    ),
    ignored: ignored
      .filter((entry) => isPlainObject(entry))
      .map((entry) => /** @type {IgnoredEntry} */ (withSignalLists(entry))),
  };
};

/** @param {string} registryPath @returns {RegistryRead} */
export const loadRegistry = (registryPath) => {
  const read = readJsonFile(registryPath);
  if (read.status === 'missing') return { status: 'missing' };
  if (read.status === 'invalid') return { status: 'invalid', error: `registry.json is not valid JSON: ${read.error}` };
  const problem = findRegistryProblem(read.data);
  if (problem !== null) return { status: 'invalid', error: problem };
  return { status: 'ok', registry: toRegistry(/** @type {Record<string, unknown>} */ (read.data)) };
};

/**
 * The registry for a command that needs `init` to have run.
 * @param {string} registryPath
 */
export const requireRegistry = (registryPath) => {
  const read = loadRegistry(registryPath);
  if (read.status === 'missing') throw new SdsError('SDS is not set up on this machine yet: run init first (/sds:init).');
  if (read.status === 'invalid') throw new SdsError(`${read.error} (${registryPath}).`);
  return read.registry;
};

/** @param {string} registryPath @param {Registry} registry */
export const saveRegistry = (registryPath, registry) => writeJsonAtomic(registryPath, registry);

/** @param {unknown} value @returns {Record<string, RepoInfo>} */
const readRepos = (value) =>
  isPlainObject(value)
    ? Object.fromEntries(
        Object.entries(/** @type {Record<string, unknown>} */ (value)).filter(
          ([, info]) => isPlainObject(info) && typeof info.role === 'string' && typeof info.path === 'string',
        ),
      )
    : {};

/**
 * A repository is known by its remote, which survives a move; a folder without a remote, by its path.
 * A folder without git is always known by its path: its remotes are those of the repositories inside it.
 * @param {{ isGit: boolean, remotes: string[], path: string }} project
 */
export const repoKeyOf = (project) => (project.isGit ? project.remotes[0] : undefined) ?? `path:${project.path}`;

/** @param {ProjectEntry} entry @param {string} repoKey @param {RepoInfo} info @returns {ProjectEntry} */
export const withRepo = (entry, repoKey, info) => ({ ...entry, repos: { ...(entry.repos ?? {}), [repoKey]: info } });

/** @param {Registry} registry @param {string} key */
export const findProjectEntry = (registry, key) =>
  Object.hasOwn(registry.projects, key) ? registry.projects[key] : null;

/** @param {Registry} registry */
export const listProjectKeys = (registry) => Object.keys(registry.projects).sort((left, right) => left.localeCompare(right));

/**
 * @template {{ firstCommits: string[], remotes: string[], paths: string[] }} T
 * @param {T} record
 * @param {import('./project.mjs').Signals} signals
 * @returns {{ record: T, changed: boolean }}
 */
export const mergeSignals = (record, signals) => {
  const merged = {
    ...record,
    firstCommits: uniqueValues([...record.firstCommits, ...signals.firstCommits]),
    remotes: uniqueValues([...record.remotes, ...signals.remotes]),
    paths: uniqueValues([...record.paths, ...signals.paths]),
  };
  const changed = SIGNAL_FIELDS.some((field) => merged[field].length !== record[field].length);
  return { record: merged, changed };
};

/** @param {Registry} registry @param {string} key @param {ProjectEntry} entry @returns {Registry} */
export const withProjectEntry = (registry, key, entry) => ({
  ...registry,
  projects: { ...registry.projects, [key]: entry },
});

/**
 * @template {{ remotes: string[], paths: string[] }} T
 * @param {T} record
 * @param {import('./project.mjs').Signals} signals
 * @returns {T}
 */
const withoutLocationSignals = (record, signals) => {
  const movedRepoKeys = [...signals.remotes, ...signals.paths.map((signalPath) => `path:${signalPath}`)];
  const repos = /** @type {{ repos?: Record<string, RepoInfo> }} */ (record).repos;
  const keptRepos =
    repos === undefined
      ? {}
      : { repos: Object.fromEntries(Object.entries(repos).filter(([repoKey]) => !movedRepoKeys.includes(repoKey))) };
  return {
    ...record,
    ...keptRepos,
    remotes: record.remotes.filter((remote) => !signals.remotes.includes(remote)),
    paths: record.paths.filter((recordPath) => !signals.paths.includes(recordPath)),
  };
};

/** @param {{ remotes: string[], paths: string[] }} before @param {{ remotes: string[], paths: string[] }} after */
const lostSignals = (before, after) =>
  before.remotes.length !== after.remotes.length || before.paths.length !== after.paths.length;

/**
 * Takes this folder's path and remote away from every other record, so a project re-linked to another key
 * or marked "no SDS" is not claimed by its old record. First commits stay: projects started from one
 * template share them. An ignored record left with no path and no remote described only this folder and goes.
 *
 * @param {Registry} registry
 * @param {import('./project.mjs').Signals} signals
 * @param {string | null} keepKey the project the folder now belongs to
 * @returns {{ registry: Registry, detachedFrom: string[], droppedIgnored: number }}
 */
export const detachLocationSignals = (registry, signals, keepKey) => {
  const projectEntries = Object.entries(registry.projects).map(([key, entry]) => {
    const updated = key === keepKey ? entry : withoutLocationSignals(entry, signals);
    return { key, entry: updated, changed: lostSignals(entry, updated) };
  });
  const keptIgnored = registry.ignored
    .map((entry) => withoutLocationSignals(entry, signals))
    .filter((entry) => entry.remotes.length > 0 || entry.paths.length > 0);
  return {
    registry: {
      ...registry,
      projects: Object.fromEntries(projectEntries.map(({ key, entry }) => [key, entry])),
      ignored: keptIgnored,
    },
    detachedFrom: projectEntries.filter(({ changed }) => changed).map(({ key }) => key),
    droppedIgnored: registry.ignored.length - keptIgnored.length,
  };
};
