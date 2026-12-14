import { signalsOf } from '../project.mjs';
import { detachLocationSignals, mergeSignals, requireRegistry, saveRegistry } from '../registry.mjs';
import { SdsError } from '../errors.mjs';
import { assertNoPositionals, listNestedRepoOwners, readProjectForCommand, succeed } from './shared.mjs';

/**
 * Remembers the folder as "no SDS here"; session-start stays silent for it afterwards.
 * An earlier "no SDS" record of the same folder (same path or remote) is merged into one.
 * @param {import('./shared.mjs').CommandContext} context
 */
export const runIgnore = (context) => {
  assertNoPositionals(context, 'ignore [--cwd <dir>]');
  const { locations, now } = context;
  const registry = requireRegistry(locations.registryPath);
  const project = readProjectForCommand(context);
  const owners = listNestedRepoOwners(registry, project);
  if (owners.length > 0) {
    throw new SdsError(
      `${project.root} is the project's shared folder and its repositories belong to SDS project ${owners.join(', ')}: marking it "no SDS" would take their remotes and roles away. Run ignore --cwd <path to the repository> in each repository instead.`,
    );
  }
  const signals = signalsOf(project);
  const isSameFolder = (/** @type {import('../registry.mjs').IgnoredEntry} */ entry) =>
    entry.paths.includes(project.path) || entry.remotes.some((remote) => signals.remotes.includes(remote));
  const sameFolderEntries = registry.ignored.filter(isSameFolder);
  const emptyEntry = { firstCommits: [], remotes: [], paths: [], ignoredAt: sameFolderEntries[0]?.ignoredAt ?? now.toISOString() };
  const earlierSignals = sameFolderEntries.reduce((record, entry) => mergeSignals(record, entry).record, emptyEntry);
  const ignoredEntry = mergeSignals(earlierSignals, signals).record;
  const detached = detachLocationSignals(
    { ...registry, ignored: registry.ignored.filter((entry) => !isSameFolder(entry)) },
    signals,
    null,
  );
  saveRegistry(locations.registryPath, { ...detached.registry, ignored: [...detached.registry.ignored, ignoredEntry] });
  return succeed(
    [
      `SDS stays silent in ${project.root} from now on.`,
      detached.detachedFrom.length > 0 ? `This folder's path and remote were taken from: ${detached.detachedFrom.join(', ')}.` : null,
      'To link it later: link <key>, or link --new <key>.',
    ]
      .filter((line) => line !== null)
      .join('\n'),
  );
};
