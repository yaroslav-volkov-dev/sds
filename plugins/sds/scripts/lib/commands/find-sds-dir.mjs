import { isDirectory } from '../fs-utils.mjs';
import { sdsDirOf } from '../locations.mjs';
import { readProject } from '../project.mjs';
import { recognizeProject } from '../recognize.mjs';
import { loadRegistry } from '../registry.mjs';
import { HOOK_FIRST_COMMIT_TIMEOUT_MS } from './shared.mjs';

/**
 * The SDS folder of the project the session runs in; null when there is none or the project is not recognised.
 * @param {{ cwd: string, locations: import('../locations.mjs').Locations, now: Date }} input
 * @returns {string | null}
 */
export const findSdsDir = ({ cwd, locations, now }) => {
  if (!isDirectory(cwd)) return null;
  const registryRead = loadRegistry(locations.registryPath);
  if (registryRead.status !== 'ok') return null;
  const project = readProject({ cwd, locations, now, firstCommitTimeoutMs: HOOK_FIRST_COMMIT_TIMEOUT_MS });
  if (project.legacySdsDir !== null) return project.legacySdsDir;
  const recognition = recognizeProject(registryRead.registry, project);
  if (recognition.status !== 'found') return null;
  const sdsDir = sdsDirOf(locations, recognition.key);
  return isDirectory(sdsDir) ? sdsDir : null;
};

