import fs from 'node:fs';
import { SdsError } from '../errors.mjs';
import { memoryTargetOf, sdsDirOf } from '../locations.mjs';
import { isValidKey, KEY_RULES } from '../normalize.mjs';
import { createProjectEntry, findProjectEntry, listProjectKeys, requireRegistry, withProjectEntry } from '../registry.mjs';
import { attachProject, describeAttachment, listNestedRepoOwners, readProjectForCommand, succeed } from './shared.mjs';

const USAGE = 'link <key> | link --new <key> [--cwd <dir>]';

/** @param {import('./shared.mjs').CommandContext} context */
const readKeyArgument = (context) => {
  const [key, extra] = context.positionals;
  if (key === undefined || extra !== undefined) throw new SdsError(`Usage: ${USAGE}`);
  if (!isValidKey(key)) throw new SdsError(`"${key}" is not a valid key: ${KEY_RULES}.`);
  return key;
};

/** @param {string} key @param {import('../registry.mjs').Registry} registry */
const describeUnknownKey = (key, registry) => {
  const keys = listProjectKeys(registry);
  const known = keys.length === 0 ? 'there are no SDS projects yet' : `known keys: ${keys.join(', ')}`;
  return `There is no SDS project "${key}" (${known}). To create it, run link --new ${key}.`;
};

/**
 * `link <key>` links the folder to an existing SDS project; `link --new <key>` creates the project first.
 * @param {import('./shared.mjs').CommandContext} context
 */
export const runLink = (context) => {
  const key = readKeyArgument(context);
  const { locations, now } = context;
  const registry = requireRegistry(locations.registryPath);
  const isNew = context.options.new === true;
  const existingEntry = findProjectEntry(registry, key);
  if (isNew && existingEntry !== null) {
    throw new SdsError(`SDS project "${key}" already exists: run link ${key} to link this folder to it.`);
  }
  if (!isNew && existingEntry === null) throw new SdsError(describeUnknownKey(key, registry));

  const project = readProjectForCommand(context);
  const otherOwners = listNestedRepoOwners(registry, project).filter((owner) => owner !== key);
  if (otherOwners.length > 0) {
    throw new SdsError(
      `${project.root} is the project's shared folder and its repositories belong to SDS project ${otherOwners.join(', ')}: linking it to "${key}" would take their remotes and roles away. Link it to ${otherOwners.join(' or ')}, or link each repository with --cwd <path to the repository>.`,
    );
  }
  const sdsDir = sdsDirOf(locations, key);
  if (isNew) {
    fs.mkdirSync(sdsDir, { recursive: true });
    fs.mkdirSync(memoryTargetOf(locations, key), { recursive: true });
  }
  const baseRegistry = isNew ? withProjectEntry(registry, key, createProjectEntry(now)) : registry;
  const attached = attachProject({ registry: baseRegistry, key, project, context });
  const legacyNote =
    project.legacySdsDir === null
      ? null
      : `This repository still keeps an SDS inside it at ${project.legacySdsDir}; sessions use that folder until /sds:migrate moves it.`;
  return succeed(
    [
      isNew ? `Created SDS project "${key}": ${sdsDir}.` : null,
      `Linked ${project.root} to SDS project "${key}" (SDS folder ${sdsDir}).`,
      ...describeAttachment(attached, project),
      legacyNote,
    ]
      .filter((line) => line !== null)
      .join('\n'),
  );
};
