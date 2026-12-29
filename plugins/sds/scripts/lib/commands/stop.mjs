import fs from 'node:fs';
import path from 'node:path';
import { clearPendingEdits, readPendingEdits, recordsBehaviourCheck } from '../agent-edits.mjs';
import { readJsonFile, writeJsonAtomic } from '../fs-utils.mjs';
import { hidesPresentationIn } from '../hidden-text.mjs';
import { answerProblemNote } from '../presentation.mjs';
import { findScopeProblem, readLastTurn } from '../scope.mjs';
import { readTerms } from '../language.mjs';
import { sessionFileOf } from '../session-files.mjs';
import { saveAnswerNote } from '../answer-note.mjs';
import { findSdsDir } from './find-sds-dir.mjs';
import { parseHookInput, stringOrNull, succeed } from './shared.mjs';

export const SCOPE_LOG_FILE = 'scope-log.jsonl';

/** How many answers in a row are sent back for hidden text before the plugin lets the agent stop: no endless loop. */
const MAX_SENT_BACK = 3;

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

/** @param {string} sdsRoot @param {string} sessionId */
const sentBackFileOf = (sdsRoot, sessionId) => sessionFileOf(sdsRoot, sessionId, '.sent-back.json');

/** @typedef {{ count: number, checked: number }} SentBack */

/** The answers sent back in this turn and the texts of the turn already checked. @param {string} filePath @returns {SentBack} */
const readSentBack = (filePath) => {
  const read = readJsonFile(filePath);
  const data = read.status === 'ok' && read.data !== null && typeof read.data === 'object' ? /** @type {Record<string, unknown>} */ (read.data) : {};
  return { count: typeof data.count === 'number' ? data.count : 0, checked: typeof data.checked === 'number' ? data.checked : 0 };
};

/** Every text message of the turn, the last answer included even when the transcript does not have it yet. @param {string[]} texts @param {string | null} lastAnswer */
const turnTextsOf = (texts, lastAnswer) => (lastAnswer === null || texts.at(-1) === lastAnswer ? texts : [...texts, lastAnswer]);

/**
 * Whether the owner did not see a presentation in the messages of the turn not checked yet (hidden-text.mjs).
 * @param {string[]} texts
 */
const hidesPresentation = (texts) => texts.some(hidesPresentationIn);

/**
 * What the Stop hook answers about a hidden presentation: the agent gives it again as a poll; after MAX_SENT_BACK answers sent
 * back in one turn the agent stops, and the owner gets one line that a part of the answer was not shown. A new turn
 * starts the count again, and every message of the turn is read once.
 * @param {string} sdsRoot @param {string} sessionId @param {{ texts: string[], isContinuation: boolean, terms: import('../language.mjs').Terms }} turn
 * @returns {Record<string, unknown> | null}
 */
const hiddenTextAnswer = (sdsRoot, sessionId, { texts, isContinuation, terms }) => {
  const filePath = sentBackFileOf(sdsRoot, sessionId);
  const sentBack = isContinuation ? readSentBack(filePath) : { count: 0, checked: 0 };
  const isHidden = hidesPresentation(texts.slice(sentBack.checked));
  if (!isHidden || sentBack.count >= MAX_SENT_BACK) {
    fs.rmSync(filePath, { force: true });
    return isHidden ? { systemMessage: terms.hiddenNotice } : null;
  }
  writeJsonAtomic(filePath, { count: sentBack.count + 1, checked: texts.length });
  return {
    decision: 'block',
    reason: 'SDS: your text held a presentation, and the owner did not see that part. Give it as a poll (AskUserQuestion) in the SDS format; text to the owner holds no presentations.',
  };
};

/**
 * Hook mode when the agent stops, in a project with SDS:
 * - a turn whose messages held a presentation, which the owner did not see (hidden-text.mjs), is sent back: the agent
 *   gives it again as a poll; at most MAX_SENT_BACK times a turn, then the owner gets one line;
 * - an answer that offers two or more ways in text gets a note for the agent's next answer (presentation.mjs);
 * - an answer to a task analysis that gives an estimate without recording the scope in task.md, or is too long, is
 *   written to <sdsRoot>/scope-log.jsonl for review; never blocked, the owner has already seen it;
 * - a "Behaviour check:" line recorded in this turn ends the reminder about code edited by agents (sds:delegate),
 *   which the prompt context gives with every message until then.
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
    const sessionId = stringOrNull(hookInput.session_id);
    if (sessionId === null) return succeed('');
    saveAnswerNote(context.locations.sdsRoot, sessionId, answerProblemNote(answer), context.now);
    const isChecked = readPendingEdits(context.locations.sdsRoot, sessionId) !== null && recordsBehaviourCheck(turn.commands);
    if (isChecked) clearPendingEdits(context.locations.sdsRoot, sessionId);
    const texts = turnTextsOf(turn.texts, stringOrNull(hookInput.last_assistant_message));
    const terms = readTerms(context.locations.registryPath);
    const hiddenAnswer = hiddenTextAnswer(context.locations.sdsRoot, sessionId, { texts, isContinuation, terms });
    return succeed(hiddenAnswer === null ? '' : JSON.stringify(hiddenAnswer));
  } catch {
    return succeed('');
  }
};
