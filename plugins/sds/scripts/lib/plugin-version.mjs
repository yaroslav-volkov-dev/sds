import path from 'node:path';
import { readJsonFile } from './fs-utils.mjs';

/**
 * The plugin's version from its `.claude-plugin/plugin.json`: Claude Code updates an installed copy only when this
 * string changes, so every release raises it (CHANGELOG.md holds what each version brought).
 */

/** @param {string} scriptPath the path of scripts/sds.mjs */
export const pluginManifestPathOf = (scriptPath) => path.join(path.dirname(scriptPath), '..', '.claude-plugin', 'plugin.json');

/** The installed copy's version, or null when its plugin.json cannot be read. @param {string} scriptPath @returns {string | null} */
export const readPluginVersion = (scriptPath) => {
  const read = readJsonFile(pluginManifestPathOf(scriptPath));
  if (read.status !== 'ok' || read.data === null || typeof read.data !== 'object') return null;
  const { version } = /** @type {{ version?: unknown }} */ (read.data);
  return typeof version === 'string' && version !== '' ? version : null;
};
