import fs from 'node:fs';
import path from 'node:path';
import { SdsError } from '../errors.mjs';
import { copyDirectoryVerified, isMissingOrEmptyDirectory } from '../fs-utils.mjs';
import { countTrackedFiles } from '../git.mjs';
import { sdsDirOf } from '../locations.mjs';
import { isValidKey, KEY_RULES } from '../normalize.mjs';
import { requireRegistry } from '../registry.mjs';
import { assertNoPositionals, attachProject, describeAttachment, readProjectForCommand, succeed } from './shared.mjs';

const USAGE = 'migrate --key <key> [--cwd <dir>]';

/** @param {import('./shared.mjs').CommandContext} context */
const readKeyOption = (context) => {
  assertNoPositionals(context, USAGE);
  const { key } = context.options;
  if (key === undefined) throw new SdsError(`Usage: ${USAGE}`);
  if (!isValidKey(key)) throw new SdsError(`"${key}" is not a valid key: ${KEY_RULES}.`);
  return key;
};

/** Removes what a failed copy left; an empty target folder that existed before comes back. @param {string} target @param {boolean} targetExisted */
const discardCopy = (target, targetExisted) => {
  fs.rmSync(target, { recursive: true, force: true });
  if (targetExisted) fs.mkdirSync(target, { recursive: true });
};

/**
 * @param {string} legacySdsDir @param {string} target an absent or empty folder
 * @returns {number} files copied and verified
 */
const copyLegacySds = (legacySdsDir, target) => {
  const targetExisted = fs.existsSync(target);
  if (targetExisted) fs.rmdirSync(target);
  try {
    const copy = copyDirectoryVerified(legacySdsDir, target);
    if (copy.mismatched.length === 0) return copy.fileCount;
    discardCopy(target, targetExisted);
    throw new SdsError(
      `The copy of ${copy.mismatched.length} file(s) did not match the original (${copy.mismatched.slice(0, 3).join(', ')}); nothing was removed from the repository.`,
    );
  } catch (error) {
    if (error instanceof SdsError) throw error;
    discardCopy(target, targetExisted);
    throw new SdsError(`Copying ${legacySdsDir} to ${target} failed: ${error instanceof Error ? error.message : String(error)}; nothing was removed from the repository.`);
  }
};

/**
 * Moves the SDS kept inside the repository to <config root>/sds/<key>/, registers and links the project,
 * and removes the repository folder only after every file of the copy is verified.
 * @param {import('./shared.mjs').CommandContext} context
 */
export const runMigrate = (context) => {
  const key = readKeyOption(context);
  const { locations } = context;
  const registry = requireRegistry(locations.registryPath);
  const project = readProjectForCommand(context);
  const legacySdsDir = project.legacySdsDir;
  if (legacySdsDir === null) {
    throw new SdsError(`There is no SDS inside this repository: ${path.join(project.toplevel ?? project.root, '.claude', 'sds')} does not exist.`);
  }
  const target = sdsDirOf(locations, key);
  if (!isMissingOrEmptyDirectory(target)) {
    throw new SdsError(`${target} already exists and is not empty: choose another key, or merge the two SDS folders by hand.`);
  }

  const fileCount = copyLegacySds(legacySdsDir, target);
  const attached = attachProject({ registry, key, project, context, movedLegacySds: legacySdsDir });
  const repositoryRoot = path.dirname(path.dirname(legacySdsDir));
  const trackedCount = countTrackedFiles(repositoryRoot, '.claude/sds');
  fs.rmSync(legacySdsDir, { recursive: true });
  const trackedNote =
    trackedCount === 0
      ? null
      : `git tracked ${trackedCount} file(s) of that folder: git status now shows them as deleted; committing that is the owner's call.`;
  return succeed(
    [
      `Moved ${fileCount} file(s) from ${legacySdsDir} to ${target}; every file was verified before the repository folder was removed.`,
      `Linked ${project.root} to SDS project "${key}".`,
      ...describeAttachment(attached, project),
      trackedNote,
    ]
      .filter((line) => line !== null)
      .join('\n'),
  );
};
