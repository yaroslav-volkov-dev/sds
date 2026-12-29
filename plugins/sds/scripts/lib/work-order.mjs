import fs from 'node:fs';
import { readJsonFile, writeJsonAtomic } from './fs-utils.mjs';
import { TERMS } from './language.mjs';
import { sessionFileOf } from './session-files.mjs';

/**
 * The order of work on a task (sds:task-presentation): the presentation → the owner's «Take it» button → the agent's
 * questions → the estimate → the owner's «Start» button → code. The owner never types a word the plugin waits for: the
 * stage moves only on the buttons of the poll the plugin itself showed (kept as the poll on screen until it is
 * answered), and on the estimate in the agent's answer. Small · Safe needs no «Start» (sds:rules, "Changing an
 * estimate"). It is kept in files per session that only the hooks write (session-files.mjs).
 */

/** @typedef {'presented' | 'taken' | 'estimated' | 'started'} Stage */
/**
 * `task` is the task being worked on, null when no poll has named it; `previous` is the work a presentation put
 * aside, back again when the owner skips the presented task.
 * @typedef {{ stage: Stage, task: string | null, previous: WorkState | null }} WorkState
 */
/** The plugin's poll the owner has on screen. @typedef {{ kind: 'task' | 'start', question: string, task: string | null }} PendingPoll */

/** Stages in which code waits for the owner's «Start». */
const BEFORE_START = new Set(['presented', 'taken', 'estimated']);
/** Stages from which the owner can be asked to start: the work is estimated, or no task is on the table. */
const STARTABLE = new Set(['estimated', 'started']);
const STAGES = new Set(['presented', 'taken', 'estimated', 'started']);
const LANGUAGE_TERMS = Object.values(TERMS);

const MARKDOWN_EMPHASIS = /[*_`]/gu;
const SIZE_FIELD = /(?<![\p{L}\p{N}])(?:size|размер|розмір)\s*[:—–-]\s*(?<size>extra[\s-]+large|small|medium|large)(?![\p{L}\p{N}])/iu;
const RISK_FIELD = /(?<![\p{L}\p{N}])(?:risk|риск|ризик)\s*[:—–-]\s*(?<risk>safe|sensitive|critical)(?![\p{L}\p{N}])/iu;

/**
 * The estimate an answer gives: its size and risk, or null.
 * @param {string} text @returns {{ size: string, risk: string } | null}
 */
export const estimateOf = (text) => {
  const plain = text.replace(MARKDOWN_EMPHASIS, '');
  const size = SIZE_FIELD.exec(plain)?.groups?.size;
  const risk = RISK_FIELD.exec(plain)?.groups?.risk;
  return size === undefined || risk === undefined ? null : { size: size.toLowerCase(), risk: risk.toLowerCase() };
};

/** @param {{ size: string, risk: string }} estimate */
const needsNoStart = (estimate) => estimate.size === 'small' && estimate.risk === 'safe';

/** @param {WorkState | null} state */
export const waitsForStart = (state) => state !== null && BEFORE_START.has(state.stage);

/** Whether the start poll may be shown: not before the task is taken and estimated. @param {WorkState | null} state */
export const canAskStart = (state) => state === null || STARTABLE.has(state.stage);

/** @param {WorkState | null} state @returns {WorkState | null} */
const withoutPrevious = (state) => (state === null ? null : { ...state, previous: null });

/**
 * The stage when the plugin shows a task presentation: the task is on the table, and the work it puts aside comes back
 * if the owner skips it.
 * @param {WorkState | null} state @param {string} task @returns {WorkState}
 */
export const stateAfterPresentation = (state, task) => ({
  stage: 'presented',
  task,
  previous: withoutPrevious(state?.stage === 'presented' ? state.previous : state),
});

/** @param {string} answer @param {'takeOption' | 'skipOption' | 'startOption'} key */
const isButton = (answer, key) => LANGUAGE_TERMS.some((terms) => answer === terms[key]);

/**
 * The stage after the owner answers the plugin's poll: «Take it» takes the presented task, «Skip it» brings back the
 * work it put aside, «Start» starts the work. Any other answer leaves the stage as it was.
 * @param {WorkState | null} state @param {PendingPoll} poll @param {string} answer @returns {WorkState | null}
 */
export const stateAfterAnswer = (state, poll, answer) => {
  const isPresented = state?.stage === 'presented' && state.task === poll.task;
  if (poll.kind === 'task' && isButton(answer, 'takeOption')) return { stage: 'taken', task: poll.task, previous: null };
  if (poll.kind === 'task' && isButton(answer, 'skipOption') && isPresented) return state.previous;
  if (poll.kind === 'start' && isButton(answer, 'startOption') && canAskStart(state)) return { stage: 'started', task: state?.task ?? null, previous: null };
  return state;
};

/**
 * The stage after an answer of the agent with an estimate: it waits for «Start», unless it is Small · Safe, which goes
 * on at once. Once started, only an estimate the owner asked for (a new task) holds the code back again; a report that
 * repeats the estimate does not.
 * @param {WorkState | null} state @param {{ estimate: { size: string, risk: string } | null, isNewEstimate: boolean }} turn
 * @returns {WorkState | null}
 */
export const stateAfterAgent = (state, { estimate, isNewEstimate }) => {
  if (estimate === null) return state;
  const isAtTask = state !== null && (state.stage === 'taken' || state.stage === 'estimated');
  if (needsNoStart(estimate)) return isAtTask ? { stage: 'started', task: state.task, previous: null } : state;
  const holdsBack = state?.stage !== 'started' || isNewEstimate;
  return holdsBack ? { stage: 'estimated', task: state?.task ?? null, previous: null } : state;
};

/** @param {unknown} data @returns {WorkState | null} */
const workStateOf = (data) => {
  if (data === null || typeof data !== 'object') return null;
  const { stage, task, previous } = /** @type {Record<string, unknown>} */ (data);
  if (typeof stage !== 'string' || !STAGES.has(stage)) return null;
  return { stage: /** @type {Stage} */ (stage), task: typeof task === 'string' ? task : null, previous: withoutPrevious(workStateOf(previous)) };
};

/** @param {string} sdsRoot @param {string} sessionId */
const stateFileOf = (sdsRoot, sessionId) => sessionFileOf(sdsRoot, sessionId, '.json');

/** @param {string} sdsRoot @param {string} sessionId @returns {WorkState | null} */
export const readWorkState = (sdsRoot, sessionId) => {
  const read = readJsonFile(stateFileOf(sdsRoot, sessionId));
  return read.status === 'ok' ? workStateOf(read.data) : null;
};

/**
 * Writes the state when it changed; null clears the table.
 * @param {string} sdsRoot @param {string} sessionId @param {WorkState | null} before @param {WorkState | null} after @param {Date} now
 */
export const saveWorkState = (sdsRoot, sessionId, before, after, now) => {
  if (JSON.stringify(before) === JSON.stringify(after)) return;
  if (after === null) {
    fs.rmSync(stateFileOf(sdsRoot, sessionId), { force: true });
    return;
  }
  writeJsonAtomic(stateFileOf(sdsRoot, sessionId), { ...after, updatedAt: now.toISOString() });
};

/** @param {string} sdsRoot @param {string} sessionId */
const pendingPollFileOf = (sdsRoot, sessionId) => sessionFileOf(sdsRoot, sessionId, '.poll.json');

/** The plugin's poll the owner is about to see. @param {string} sdsRoot @param {string} sessionId @param {PendingPoll | null} poll */
export const savePendingPoll = (sdsRoot, sessionId, poll) => {
  if (poll === null) {
    fs.rmSync(pendingPollFileOf(sdsRoot, sessionId), { force: true });
    return;
  }
  writeJsonAtomic(pendingPollFileOf(sdsRoot, sessionId), poll);
};

/** The plugin's poll on screen, removed once read. @param {string} sdsRoot @param {string} sessionId @returns {PendingPoll | null} */
export const takePendingPoll = (sdsRoot, sessionId) => {
  const filePath = pendingPollFileOf(sdsRoot, sessionId);
  const read = readJsonFile(filePath);
  fs.rmSync(filePath, { force: true });
  if (read.status !== 'ok' || read.data === null || typeof read.data !== 'object') return null;
  const { kind, question, task } = /** @type {Record<string, unknown>} */ (read.data);
  if ((kind !== 'task' && kind !== 'start') || typeof question !== 'string') return null;
  return { kind, question, task: typeof task === 'string' ? task : null };
};

/** @param {string} sdsRoot @param {string} sessionId */
const feedbackFileOf = (sdsRoot, sessionId) => sessionFileOf(sdsRoot, sessionId, '.feedback.json');

/**
 * What the agent's last answer broke (two ways offered in text), kept for its next answer: the agent gets the note with
 * the owner's next message.
 * @param {string} sdsRoot @param {string} sessionId @param {string | null} note @param {Date} now
 */
export const saveAnswerNote = (sdsRoot, sessionId, note, now) => {
  if (note === null) return;
  writeJsonAtomic(feedbackFileOf(sdsRoot, sessionId), { note, at: now.toISOString() });
};

/** The note on the last answer, removed once read. @param {string} sdsRoot @param {string} sessionId @returns {string | null} */
export const takeAnswerNote = (sdsRoot, sessionId) => {
  const filePath = feedbackFileOf(sdsRoot, sessionId);
  const read = readJsonFile(filePath);
  if (read.status !== 'ok') return null;
  fs.rmSync(filePath, { force: true });
  const note = read.data !== null && typeof read.data === 'object' && 'note' in read.data ? read.data.note : null;
  return typeof note === 'string' && note !== '' ? note : null;
};

/** @param {WorkState} state */
const describeTask = (state) => (state.task === null ? 'The task' : `The task «${state.task}»`);

/** @type {Record<Exclude<Stage, 'started'>, (state: WorkState, terms: import('./language.mjs').Terms) => string>} */
const NEXT_STEP = {
  presented: (state, terms) => `${describeTask(state)} is presented and the owner has not pressed «${terms.takeOption}». Ask questions about it only after that.`,
  taken: (state, terms) =>
    `${describeTask(state)} is taken. Next: your questions, one poll each, then the estimate (size and risk), then the start poll «${terms.startQuestion}»; code waits for the owner's «${terms.startOption}».`,
  estimated: (state, terms) => `${describeTask(state)} is estimated. Next: the start poll «${terms.startQuestion}»; code waits for the owner's «${terms.startOption}».`,
};

/**
 * Where the work stands, for the agent before it answers: what is on the table and what the next step is, in the
 * words of the plugin's language.
 * @param {WorkState | null} state @param {import('./language.mjs').Terms} terms @returns {string | null}
 */
export const describeWorkState = (state, terms) => (state === null || state.stage === 'started' ? null : `Work order now: ${NEXT_STEP[state.stage](state, terms)}`);

/** Why the start poll is not shown yet. @param {WorkState} state @param {import('./language.mjs').Terms} terms */
export const notStartableProblem = (state, terms) =>
  `the start poll comes after the owner's «${terms.takeOption}» and your estimate (size and risk): ${NEXT_STEP[/** @type {'presented' | 'taken'} */ (state.stage)](state, terms)}`;

/** @type {Record<Exclude<Stage, 'started'>, (terms: import('./language.mjs').Terms) => string>} */
const WAITING_STEP = {
  presented: () => 'it is presented and not taken yet',
  taken: () => 'it is taken, but not estimated and started yet',
  estimated: (terms) => `it is estimated, and the owner has not pressed «${terms.startOption}» yet`,
};

/** Why code waits. @param {WorkState} state @param {import('./language.mjs').Terms} terms */
export const notStartedReason = (state, terms) => {
  const step = WAITING_STEP[/** @type {Exclude<Stage, 'started'>} */ (state.stage)](terms);
  return `${describeTask(state)} waits for the owner: ${step}. Code is written only after the owner presses «${terms.startOption}» in the start poll (AskUserQuestion with the one line «${terms.startQuestion}»; the plugin puts the buttons). Finish the step you are at, then ask the start poll; words typed by the owner do not start the work.`;
};
