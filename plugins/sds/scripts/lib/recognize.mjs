/**
 * @typedef {'first-commit' | 'remote' | 'path'} Signal
 * @typedef {'no-git' | 'no-commits' | 'shallow' | 'first-commits-unavailable' | 'unknown-first-commit' | 'ambiguous'} UnknownReason
 *
 * @typedef {{ status: 'found', key: string, signal: Signal, byPath: boolean }
 *   | { status: 'ignored', signal: Signal }
 *   | { status: 'unknown', reason: UnknownReason, candidates: string[] }} Recognition
 *
 * @typedef {{ kind: 'project', key: string, firstCommits: string[], remotes: string[], paths: string[] }
 *   | { kind: 'ignored', firstCommits: string[], remotes: string[], paths: string[] }} MatchRecord
 */

/** @type {Record<Exclude<import('./project.mjs').FirstCommitState, 'ok'>, UnknownReason>} */
const UNKNOWN_REASON_BY_FIRST_COMMIT_STATE = {
  'no-git': 'no-git',
  'no-commits': 'no-commits',
  shallow: 'shallow',
  unavailable: 'first-commits-unavailable',
  'not-read': 'first-commits-unavailable',
};

/** @param {import('./registry.mjs').Registry} registry @returns {MatchRecord[]} */
const collectRecords = (registry) => [
  ...Object.entries(registry.projects).map(([key, entry]) => ({
    kind: /** @type {const} */ ('project'),
    key,
    firstCommits: entry.firstCommits,
    remotes: entry.remotes,
    paths: entry.paths,
  })),
  ...registry.ignored.map((entry) => ({
    kind: /** @type {const} */ ('ignored'),
    firstCommits: entry.firstCommits,
    remotes: entry.remotes,
    paths: entry.paths,
  })),
];

/** @param {string[]} left @param {string[]} right */
const intersects = (left, right) => left.some((value) => right.includes(value));

/** @param {MatchRecord} record @param {Signal} signal @param {boolean} byPath @returns {Recognition} */
const recognitionOf = (record, signal, byPath) =>
  record.kind === 'project' ? { status: 'found', key: record.key, signal, byPath } : { status: 'ignored', signal };

/**
 * One match wins; several are told apart by the path; still several gives the owner only those projects to pick from.
 * @param {MatchRecord[]} matches
 * @param {string} projectPath
 * @param {Signal} signal
 * @returns {Recognition}
 */
const settleMatches = (matches, projectPath, signal) => {
  if (matches.length === 1) return recognitionOf(matches[0], signal, false);
  const onThisPath = matches.filter((record) => record.paths.includes(projectPath));
  if (onThisPath.length === 1) return recognitionOf(onThisPath[0], signal, true);
  const remaining = onThisPath.length > 1 ? onThisPath : matches;
  const candidates = remaining.flatMap((record) => (record.kind === 'project' ? [record.key] : []));
  if (candidates.length === 0) return { status: 'ignored', signal };
  return { status: 'unknown', reason: 'ambiguous', candidates: [...new Set(candidates)].sort() };
};

/**
 * Which SDS project, if any, the folder belongs to. Ignored records take part like projects,
 * so a folder marked "no SDS" is recognised by the same signals and stays silent.
 *
 * @param {import('./registry.mjs').Registry} registry
 * @param {import('./project.mjs').Project} project
 * @returns {Recognition}
 */
export const recognizeProject = (registry, project) => {
  const records = collectRecords(registry);
  const hasFullHistory = project.firstCommitState === 'ok';
  const byFirstCommit = hasFullHistory ? records.filter((record) => intersects(record.firstCommits, project.firstCommits)) : [];
  if (byFirstCommit.length > 0) return settleMatches(byFirstCommit, project.path, 'first-commit');

  const byRemote = records.filter((record) => intersects(record.remotes, project.remotes));
  if (byRemote.length > 0) return settleMatches(byRemote, project.path, 'remote');

  const byPath = records.filter((record) => record.paths.includes(project.path));
  if (byPath.length > 0) return settleMatches(byPath, project.path, 'path');

  const reason = project.firstCommitState === 'ok' ? 'unknown-first-commit' : UNKNOWN_REASON_BY_FIRST_COMMIT_STATE[project.firstCommitState];
  return { status: 'unknown', reason, candidates: [] };
};
