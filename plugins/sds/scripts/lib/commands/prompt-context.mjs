import { isTaskAnalysis, SCOPE_RULE } from '../scope.mjs';
import { searchSds } from '../sds-search.mjs';
import { leadCheckReason, readPendingEdits } from '../agent-edits.mjs';
import { readTerms } from '../language.mjs';
import { describeWorkState, readWorkState, saveWorkState, stateAfterOwner, takeAnswerNote } from '../work-order.mjs';
import { findSdsDir } from './find-sds-dir.mjs';
import { parseHookInput, readOwnerTextRule, readWorkOrderRule, succeed } from './shared.mjs';

/** @param {unknown} value */
const stringOrNull = (value) => (typeof value === 'string' && value !== '' ? value : null);

/** @param {string} sdsDir @param {string[]} lines */
const linesBlock = (sdsDir, lines) =>
  lines.length === 0
    ? []
    : [
        `SDS lines this message may be about (paths inside ${sdsDir}). For anything about the project's history, decisions, tasks or who did what, open these files and answer from them, not from memory:`,
        ...lines,
      ];

/**
 * @param {{ sdsDir: string, lines: string[], withScopeRule: boolean, ownerTextRule: string | null, workOrderRule: string | null, workNotes: string[] }} input
 */
const renderContext = ({ sdsDir, lines, withScopeRule, ownerTextRule, workOrderRule, workNotes }) => ({
  hookSpecificOutput: {
    hookEventName: 'UserPromptSubmit',
    additionalContext: [
      ...(ownerTextRule === null ? [] : [ownerTextRule.trim()]),
      ...(workOrderRule === null ? [] : [workOrderRule.trim()]),
      ...workNotes,
      ...(withScopeRule ? [SCOPE_RULE] : []),
      ...linesBlock(sdsDir, lines),
    ].join('\n'),
  },
});

/**
 * The owner's "берём", the task he names and "начинай" move the session's stage of work (work-order.mjs). A stage
 * already on the table moves even when the session has left the SDS project, so code is never held back by words the
 * plugin did not hear; a new stage starts only in an SDS project. Returns where the work now stands, the note on the
 * agent's previous answer and the reminder about code edited by agents and not yet checked, for the agent before it
 * answers.
 * @param {import('./shared.mjs').CommandContext} context @param {unknown} sessionId @param {string} prompt @param {boolean} inSds
 * @param {import('../language.mjs').Terms} terms
 * @returns {string[]}
 */
const recordOwnerWord = (context, sessionId, prompt, inSds, terms) => {
  const session = stringOrNull(sessionId);
  if (session === null) return [];
  const before = readWorkState(context.locations.sdsRoot, session);
  if (before === null && !inSds) return [];
  const after = stateAfterOwner(before, prompt);
  saveWorkState(context.locations.sdsRoot, session, before, after, context.now);
  const pending = readPendingEdits(context.locations.sdsRoot, session);
  const leadCheck = pending === null ? null : leadCheckReason(pending.files);
  return [describeWorkState(after, terms), takeAnswerNote(context.locations.sdsRoot, session), leadCheck].filter((text) => text !== null);
};

/**
 * Hook mode on every message of the owner: records the owner's "берём" and "начинай" for the session, and puts the
 * rule on writing to the owner, the order of work on a task, the SDS lines the message is about, and the task scope
 * rule when the message asks to analyse, present or estimate a task into the agent's context.
 * Silent when there is no SDS; its own failure never blocks the message.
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
    const terms = readTerms(context.locations.registryPath);
    const workNotes = recordOwnerWord(context, hookInput.session_id, prompt, sdsDir !== null, terms);
    if (sdsDir === null) return succeed('');
    const lines = searchSds({ sdsDir, prompt });
    const withScopeRule = isTaskAnalysis(prompt);
    const ownerTextRule = readOwnerTextRule(context.scriptPath);
    const workOrderRule = readWorkOrderRule(context.scriptPath, terms);
    const isSilent = lines.length === 0 && !withScopeRule && ownerTextRule === null && workOrderRule === null && workNotes.length === 0;
    return succeed(isSilent ? '' : JSON.stringify(renderContext({ sdsDir, lines, withScopeRule, ownerTextRule, workOrderRule, workNotes })));
  } catch {
    return succeed('');
  }
};
