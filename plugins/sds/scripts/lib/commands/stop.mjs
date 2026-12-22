import fs from 'node:fs';
import path from 'node:path';
import { clearPendingEdits, isWaitingForAgents, leadCheckReason, readPendingEdits, recordsBehaviourCheck } from '../agent-edits.mjs';
import { answerProblemReason, fullPresentationOf } from '../presentation.mjs';
import { findScopeProblem, isTaskAnalysis, readLastTurn } from '../scope.mjs';
import { asksToStart, givesEstimate, readWorkState, saveWorkState, stateAfterAgent } from '../work-order.mjs';
import { findSdsDir } from './find-sds-dir.mjs';
import { parseHookInput, succeed } from './shared.mjs';

export const SCOPE_LOG_FILE = 'scope-log.jsonl';

/** @param {unknown} value */
const stringOrNull = (value) => (typeof value === 'string' && value !== '' ? value : null);

/**
 * @param {import('./shared.mjs').CommandContext} context @param {string} sdsDir @param {string} transcriptPath
 * @param {ReturnType<typeof readLastTurn>} turn @param {string} answer
 */
const logScopeProblem = (context, sdsDir, transcriptPath, turn, answer) => {
  const problem = findScopeProblem({ prompt: turn.prompt, answer, commands: turn.commands });
  if (problem === null) return;
  const entry = { at: context.now.toISOString(), project: path.basename(sdsDir), problem, answerChars: answer.length, transcript: transcriptPath };
  fs.mkdirSync(context.locations.sdsRoot, { recursive: true });
  fs.appendFileSync(path.join(context.locations.sdsRoot, SCOPE_LOG_FILE), `${JSON.stringify(entry)}\n`);
};

/**
 * A presentation puts its task on the table, an estimate waits for "начинай" (work-order.mjs).
 * @param {import('./shared.mjs').CommandContext} context @param {string} sessionId
 * @param {ReturnType<typeof readLastTurn>} turn @param {string} answer
 */
const recordAgentStep = (context, sessionId, turn, answer) => {
  const before = readWorkState(context.locations.sdsRoot, sessionId);
  const after = stateAfterAgent(before, {
    presentedTask: fullPresentationOf(answer)?.task ?? null,
    estimated: givesEstimate([...turn.texts, answer].join('\n')),
    asksToStart: asksToStart(answer),
    isNewEstimate: isTaskAnalysis(turn.prompt),
  });
  saveWorkState(context.locations.sdsRoot, sessionId, before, after, context.now);
};

/**
 * Hook mode when the agent stops, in a project with SDS:
 * - the stage of work moves on a presentation or an estimate in the answer (work-order.mjs);
 * - an answer that offers two or more ways without the full presentation, breaks the presentation format, or ends
 *   with a question with options in text that should have been a poll is sent back once (presentation.mjs);
 * - an answer to a task analysis that gives an estimate without recording the scope in task.md, or is too long, is
 *   written to <sdsRoot>/scope-log.jsonl for review; never blocked, the owner has already seen it;
 * - code edited by agents in this session and not yet checked by the lead sends the lead back once to read the diffs
 *   and record a "Behaviour check:" line (sds:delegate); not while agents are still running.
 * Silent outside an SDS project, never fails the stop.
 * @param {import('./shared.mjs').CommandContext} context
 * @returns {import('./shared.mjs').CommandResult}
 */
export const runStop = (context) => {
  try {
    const hookInput = parseHookInput(context.stdinText);
    const transcriptPath = stringOrNull(hookInput.transcript_path);
    if (transcriptPath === null) return succeed('');
    const cwd = context.cwdGiven ? context.cwd : (stringOrNull(hookInput.cwd) ?? context.cwd);
    const sdsDir = findSdsDir({ cwd, locations: context.locations, now: context.now });
    if (sdsDir === null) return succeed('');
    const turn = readLastTurn(transcriptPath);
    const isContinuation = hookInput.stop_hook_active === true;
    const answer = stringOrNull(hookInput.last_assistant_message) ?? turn.texts.at(-1) ?? '';
    if (!isContinuation) logScopeProblem(context, sdsDir, transcriptPath, turn, answer);
    const answerReason = isContinuation ? null : answerProblemReason(answer);
    const sessionId = stringOrNull(hookInput.session_id);
    if (sessionId !== null) recordAgentStep(context, sessionId, turn, answer);
    const pending = sessionId === null ? null : readPendingEdits(context.locations.sdsRoot, sessionId);
    const isChecked = pending !== null && sessionId !== null && recordsBehaviourCheck(turn.commands);
    if (isChecked && sessionId !== null) clearPendingEdits(context.locations.sdsRoot, sessionId);
    const needsLeadCheck = pending !== null && !isChecked && !isContinuation && !isWaitingForAgents(hookInput.background_tasks);
    const reasons = [answerReason, needsLeadCheck ? leadCheckReason(pending.files) : null].filter((reason) => reason !== null);
    return succeed(reasons.length === 0 ? '' : JSON.stringify({ decision: 'block', reason: reasons.join('\n\n') }));
  } catch {
    return succeed('');
  }
};
