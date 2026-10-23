import os from 'node:os';
import path from 'node:path';

/**
 * @typedef {object} Locations
 * @property {string} configRoot  Claude Code's config folder: $CLAUDE_CONFIG_DIR or ~/.claude
 * @property {string} sdsRoot     <configRoot>/sds, one SDS folder per key
 * @property {string} registryPath
 * @property {string} cachePath
 * @property {string} indexV1Path the SDS v1 index, imported by `init`
 * @property {string} memoryRoot  <configRoot>/memory, one auto memory folder per key
 * @property {string} projectsRoot Claude Code's per-project folders
 */

/**
 * @param {Record<string, string | undefined>} env
 * @returns {Locations}
 */
export const resolveLocations = (env) => {
  const configuredRoot = env.CLAUDE_CONFIG_DIR?.trim();
  const configRoot = path.resolve(configuredRoot || path.join(os.homedir(), '.claude'));
  const sdsRoot = path.join(configRoot, 'sds');
  return {
    configRoot,
    sdsRoot,
    registryPath: path.join(sdsRoot, 'registry.json'),
    cachePath: path.join(sdsRoot, '.cache.json'),
    indexV1Path: path.join(sdsRoot, 'INDEX.md'),
    memoryRoot: path.join(configRoot, 'memory'),
    projectsRoot: path.join(configRoot, 'projects'),
  };
};

/** @param {Locations} locations @param {string} key */
export const sdsDirOf = (locations, key) => path.join(locations.sdsRoot, key);

/** @param {Locations} locations @param {string} key */
export const memoryTargetOf = (locations, key) => path.join(locations.memoryRoot, key);
