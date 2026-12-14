import { SdsError } from '../errors.mjs';
import { recognizeProject } from '../recognize.mjs';
import { findProjectEntry, repoKeyOf, requireRegistry, saveRegistry, withProjectEntry, withRepo } from '../registry.mjs';
import { readProjectForCommand, succeed } from './shared.mjs';

const USAGE = 'role "<what this repository is in the project>" [--cwd <dir>]';

/**
 * Records what this repository is in its SDS project ("mobile app", "backend"), so sessions in the project's
 * other repositories know where it lives.
 * @param {import('./shared.mjs').CommandContext} context
 */
export const runRole = (context) => {
  const role = context.positionals.join(' ').trim();
  if (role === '') throw new SdsError(`Usage: ${USAGE}`);
  const registry = requireRegistry(context.locations.registryPath);
  const project = readProjectForCommand(context);
  if (project.hasNestedRepos) {
    throw new SdsError(`${project.root} is the project's shared folder, not a repository: run role with --cwd <path to the repository>.`);
  }
  const recognition = recognizeProject(registry, project);
  if (recognition.status !== 'found') {
    throw new SdsError(`${project.root} is not linked to an SDS project: link it first (/sds:link).`);
  }
  const entry = findProjectEntry(registry, recognition.key);
  if (entry === null) throw new SdsError(`SDS project "${recognition.key}" is missing from the registry.`);
  const updatedEntry = withRepo(entry, repoKeyOf(project), { role, path: project.root });
  saveRegistry(context.locations.registryPath, withProjectEntry(registry, recognition.key, updatedEntry));
  return succeed(`${project.root} is now "${role}" in SDS project "${recognition.key}".`);
};
