import { isDirectory } from '../fs-utils.mjs';
import { sdsDirOf } from '../locations.mjs';
import { readProject } from '../project.mjs';
import { recognizeProject } from '../recognize.mjs';
import { loadRegistry } from '../registry.mjs';
import { isTaskAnalysis, SCOPE_RULE } from '../scope.mjs';
import { searchSds } from '../sds-search.mjs';
import { HOOK_FIRST_COMMIT_TIMEOUT_MS, parseHookInput, succeed } from './shared.mjs';

/** @param {unknown} value */
const stringOrNull = (value) => (typeof value === 'string' && value !== '' ? value : null);

/**
 * The SDS folder of the project the session runs in; null when there is none or the project is not recognised.
 * @param {{ cwd: string, locations: import('../locations.mjs').Locations, now: Date }} input
 * @returns {string | null}
 */
const findSdsDir = ({ cwd, locations, now }) => {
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

/** @param {string} sdsDir @param {string[]} lines */
const linesBlock = (sdsDir, lines) =>
  lines.length === 0
    ? []
    : [
        `SDS lines this message may be about (paths inside ${sdsDir}). For anything about the project's history, decisions, tasks or who did what, open these files and answer from them, not from memory:`,
        ...lines,
      ];

/** @param {string} sdsDir @param {string[]} lines @param {boolean} withScopeRule */
const renderContext = (sdsDir, lines, withScopeRule) => ({
  hookSpecificOutput: {
    hookEventName: 'UserPromptSubmit',
    additionalContext: [...(withScopeRule ? [SCOPE_RULE] : []), ...linesBlock(sdsDir, lines)].join('\n'),
  },
});

/**
 * Hook mode on every message of the owner: puts the SDS lines the message is about into the agent's context, and the
 * task scope rule when the message asks to analyse, present or estimate a task.
 * Silent when there is no SDS or nothing applies; its own failure never blocks the message.
 * @param {import('./shared.mjs').CommandContext} context
 * @returns {import('./shared.mjs').CommandResult}
 */
export const runPromptContext = (context) => {
  try {
    const hookInput = parseHookInput(context.stdinText);
    const prompt = stringOrNull(hookInput.prompt);
    if (prompt === null) return succeed('');
    const cwd = context.cwdGiven ? context.cwd : (stringOrNull(hookInput.cwd) ?? context.cwd);
    const sdsDir = findSdsDir({ cwd, locations: context.locations, now: context.now });
    if (sdsDir === null) return succeed('');
    const lines = searchSds({ sdsDir, prompt });
    const withScopeRule = isTaskAnalysis(prompt);
    const isSilent = lines.length === 0 && !withScopeRule;
    return succeed(isSilent ? '' : JSON.stringify(renderContext(sdsDir, lines, withScopeRule)));
  } catch {
    return succeed('');
  }
};
