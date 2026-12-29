import { isTaskAnalysis, SCOPE_RULE } from '../scope.mjs';
import { searchSds } from '../sds-search.mjs';
import { leadCheckReason, readPendingEdits } from '../agent-edits.mjs';
import { readTerms } from '../language.mjs';
import fs from 'node:fs';
import path from 'node:path';
import { sdsMarkOf } from '../session-files.mjs';
import { describeWorkState, readWorkState, takeAnswerNote } from '../work-order.mjs';
import { findSdsDir } from './find-sds-dir.mjs';
import { parseHookInput, readOwnerTextRule, readWorkOrderRule, stringOrNull, succeed } from './shared.mjs';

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
 * Where the work stands (work-order.mjs), the note on the agent's previous answer and the reminder about code edited
 * by agents and not yet checked, for the agent before it answers. The owner's words move nothing: only the buttons of
 * the plugin's polls do.
 * @param {import('./shared.mjs').CommandContext} context @param {string | null} sessionId @param {import('../language.mjs').Terms} terms
 * @returns {string[]}
 */
const workNotesOf = (context, sessionId, terms) => {
  if (sessionId === null) return [];
  const state = readWorkState(context.locations.sdsRoot, sessionId);
  const pending = readPendingEdits(context.locations.sdsRoot, sessionId);
  const leadCheck = pending === null ? null : leadCheckReason(pending.files);
  return [describeWorkState(state, terms), takeAnswerNote(context.locations.sdsRoot, sessionId), leadCheck].filter((text) => text !== null);
};

/**
 * Marks the session as one in an SDS project, or takes the mark away: the display hook hides questions and
 * presentations from the agent's text only in a marked session.
 * @param {import('./shared.mjs').CommandContext} context @param {string | null} sessionId @param {boolean} inSds
 */
const markSession = (context, sessionId, inSds) => {
  if (sessionId === null) return;
  const markPath = sdsMarkOf(context.locations.sdsRoot, sessionId);
  if (!inSds) {
    fs.rmSync(markPath, { force: true });
    return;
  }
  fs.mkdirSync(path.dirname(markPath), { recursive: true });
  fs.writeFileSync(markPath, '');
};

/**
 * Hook mode on every message of the owner: marks the session as one in an SDS project or not (display-hook.mjs), and
 * puts the rule on writing to the owner, the order of work on a task with where the work stands, the SDS lines the
 * message is about, and the task scope rule when the message asks to analyse, present or estimate a task into the
 * agent's context.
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
    const sessionId = stringOrNull(hookInput.session_id);
    markSession(context, sessionId, sdsDir !== null);
    if (sdsDir === null) return succeed('');
    const terms = readTerms(context.locations.registryPath);
    const workNotes = workNotesOf(context, sessionId, terms);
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
