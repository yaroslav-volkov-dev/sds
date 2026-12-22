import fs from 'node:fs';
import path from 'node:path';
import { readJsonFile, writeJsonAtomic } from './fs-utils.mjs';

/**
 * The order of work on a task (sds:task-presentation): the presentation → the owner's "берём" → the agent's
 * questions → the estimate → the owner's "начинай" → code. The stage is kept in a file per session that only the hooks
 * write: the owner's words move it on UserPromptSubmit, the agent's answers on Stop. The agent cannot move it itself:
 * SDS folders are not written with Write, Edit or the shell, and the plugin's write commands refuse this folder.
 */

export const WORK_ORDER_DIR = '.work-order';

/** @typedef {'presented' | 'taken' | 'estimated' | 'started'} Stage */
/** @typedef {{ stage: Stage, task: string | null, asksToStart?: boolean }} WorkState */

/** Stages in which code waits for the owner's "начинай". */
const BEFORE_START = new Set(['presented', 'taken', 'estimated']);
const STAGES = new Set(['presented', 'taken', 'estimated', 'started']);

/** A word counts only as an order: not after a negation and not asked back as a question ("начинаем?"). */
/** Up to two words may stand between a negation and the word: «не говорил начинай», «don't you start». */
const NOT_NEGATED = String.raw`(?<!\p{L})(?<!(?<!\p{L})(?:не|ні|not|don't|do\s+not|won't|can't|cannot|doesn't|didn't|isn't)\s+(?:\p{L}+\s+){0,2})`;
const NOT_ASKED = String.raw`(?!\p{L})(?!\s*\?)`;
const TAKE_WORDS = new RegExp(`${NOT_NEGATED}(?:бер[её]м|беремо|бери(?:те)?|берімо|take\\s+it|we\\s+take\\s+it)${NOT_ASKED}`, 'iu');
const START_WORDS = new RegExp(
  `${NOT_NEGATED}(?:начинай(?:те)?|начинаем|начни(?:те)?|приступай(?:те)?|приступаем|делай(?:те)?|починай(?:те)?|починаємо|почни(?:ть)?|роби|робіть|стартуй(?:те)?|погнали|поехали|поїхали|вперёд|вперед|реализуй(?:те)?|реалізуй(?:те)?|(?:можешь|можно|можеш|можна)\\s+(?:начинать|приступать|починати)|go\\s+ahead|(?<!(?:npm|pnpm|yarn|bun|run|-)\\s*)start|proceed)${NOT_ASKED}`,
  'iu',
);
/** A sentence that is a question: its words ask, they do not order ("Делай как считаешь нужным?"). */
const QUESTION_SENTENCE = /[^.!?\n]*\?/gu;
/** The agent's closing question about starting: «Начинать?», «Приступаю?», «Can I start?». */
const START_QUESTION = /(?<!\p{L})(?:начина\p{L}*|начн\p{L}*|приступа\p{L}*|почина\p{L}*|почн\p{L}*|start\p{L}*|proceed)[^?\n]{0,40}\?\s*$/iu;
/** A whole message that only says yes: the answer to the agent's "Берём?" or "Начинать?". */
const BARE_YES = /^\s*(?:да|так|yes|ага|угу|ок|ok|okay|окей|давай|\+)[\s.!)]*$/iu;

const MARKDOWN_EMPHASIS = /[*_`]/gu;
const SIZE_FIELD = /(?<![\p{L}\p{N}])(?:size|размер|розмір)\s*[:—–-]\s*(?:extra[\s-]+large|small|medium|large)(?![\p{L}\p{N}])/iu;
const RISK_FIELD = /(?<![\p{L}\p{N}])(?:risk|риск|ризик)\s*[:—–-]\s*(?:safe|sensitive|critical)(?![\p{L}\p{N}])/iu;

/** @param {string} text */
const withoutQuestions = (text) => text.replace(QUESTION_SENTENCE, ' ');

/** @param {string} prompt */
export const isStartWord = (prompt) => START_WORDS.test(withoutQuestions(prompt));

/** @param {string} answer */
export const asksToStart = (answer) => START_QUESTION.test(answer.trim());

/** @param {string} text */
export const givesEstimate = (text) => {
  const plain = text.replace(MARKDOWN_EMPHASIS, '');
  return SIZE_FIELD.test(plain) && RISK_FIELD.test(plain);
};

/** @param {WorkState | null} state */
export const waitsForStart = (state) => state !== null && BEFORE_START.has(state.stage);

/**
 * The stage after a message of the owner: "начинай" starts the work (also before any task is on the table, so an
 * estimate later in the same turn does not hold the code back), "берём" takes a presented task, a bare "да" moves one
 * step on (presented → taken, estimated → started) and starts the work when the agent has just asked «Начинать?».
 * @param {WorkState | null} state @param {string} prompt
 * @returns {WorkState | null}
 */
export const stateAfterOwner = (state, prompt) => {
  if (state?.stage === 'started') return state;
  const orders = withoutQuestions(prompt);
  if (START_WORDS.test(orders)) return { stage: 'started', task: state?.task ?? null };
  if (state === null) return null;
  const saysYes = BARE_YES.test(prompt);
  if (saysYes && (state.asksToStart === true || state.stage === 'estimated')) return { stage: 'started', task: state.task };
  if (state.stage === 'presented' && (TAKE_WORDS.test(orders) || saysYes)) return { stage: 'taken', task: state.task };
  return { stage: state.stage, task: state.task };
};

/**
 * The stage after an answer of the agent: a new presentation puts its task on the table, an estimate waits for
 * "начинай". Once started, only an estimate the owner asked for (a new task) holds the code back again; a report that
 * repeats the estimate does not. A closing «Начинать?» is remembered, so a bare "да" starts the work.
 * @param {WorkState | null} state
 * @param {{ presentedTask: string | null, estimated: boolean, asksToStart: boolean, isNewEstimate: boolean }} turn
 * @returns {WorkState | null}
 */
export const stateAfterAgent = (state, { presentedTask, estimated, asksToStart: asks, isNewEstimate }) => {
  const next = (() => {
    if (presentedTask !== null) return { stage: /** @type {Stage} */ ('presented'), task: presentedTask };
    const holdsBack = estimated && (state?.stage !== 'started' || isNewEstimate);
    if (holdsBack) return { stage: /** @type {Stage} */ ('estimated'), task: state?.task ?? null };
    return state === null ? null : { stage: state.stage, task: state.task };
  })();
  if (next === null) return null;
  return asks && next.stage !== 'started' ? { ...next, asksToStart: true } : next;
};

/** The owner's choice in a poll, as Claude Code reports it: "question"="answer". */
const POLL_ANSWER = /"(?:[^"\\]|\\.)*"="(?<answer>(?:[^"\\]|\\.)*)"/gu;
const ASK_TOOL = 'AskUserQuestion';

/** @param {unknown} content */
const textOfBlocks = (content) =>
  typeof content === 'string' ? content : Array.isArray(content) ? content.map((block) => (typeof block?.text === 'string' ? block.text : '')).join('\n') : '';

/**
 * The owner's answers to the agent's polls since the owner's last typed message: a poll answer is the owner's word too,
 * and no UserPromptSubmit reports it. Only the chosen answers count, never the question the agent wrote.
 * @param {string} transcriptPath @returns {string[]}
 */
export const readPollAnswers = (transcriptPath) =>
  fs
    .readFileSync(transcriptPath, 'utf8')
    .split('\n')
    .reduce(
      (acc, line) => {
        let entry;
        try {
          entry = JSON.parse(line);
        } catch {
          return acc;
        }
        const blocks = Array.isArray(entry?.message?.content) ? entry.message.content : [];
        if (entry?.type === 'assistant') {
          const ids = blocks.filter((block) => block?.type === 'tool_use' && block.name === ASK_TOOL).map((block) => block.id);
          return { ...acc, pollIds: [...acc.pollIds, ...ids] };
        }
        if (entry?.type !== 'user') return acc;
        const results = blocks.filter((block) => block?.type === 'tool_result');
        if (results.length === 0) return entry.isMeta === true ? acc : { pollIds: [], answers: [] };
        const answers = results
          .filter((block) => acc.pollIds.includes(block.tool_use_id))
          .flatMap((block) => [...textOfBlocks(block.content).matchAll(POLL_ANSWER)].map((match) => match.groups?.answer ?? ''));
        return { ...acc, answers: [...acc.answers, ...answers] };
      },
      /** @type {{ pollIds: unknown[], answers: string[] }} */ ({ pollIds: [], answers: [] }),
    ).answers;

/** @param {string} sdsRoot @param {string} sessionId */
const stateFileOf = (sdsRoot, sessionId) => path.join(sdsRoot, WORK_ORDER_DIR, `${sessionId.replace(/[^\w.-]/g, '_')}.json`);

/**
 * @param {string} sdsRoot @param {string} sessionId
 * @returns {WorkState | null}
 */
export const readWorkState = (sdsRoot, sessionId) => {
  const read = readJsonFile(stateFileOf(sdsRoot, sessionId));
  if (read.status !== 'ok' || read.data === null || typeof read.data !== 'object') return null;
  const { stage, task, asksToStart: asks } = /** @type {Record<string, unknown>} */ (read.data);
  if (typeof stage !== 'string' || !STAGES.has(stage)) return null;
  return { stage: /** @type {Stage} */ (stage), task: typeof task === 'string' ? task : null, ...(asks === true ? { asksToStart: true } : {}) };
};

/** Writes the state when it changed. @param {string} sdsRoot @param {string} sessionId @param {WorkState | null} before @param {WorkState | null} after @param {Date} now */
export const saveWorkState = (sdsRoot, sessionId, before, after, now) => {
  const isSame = before !== null && after !== null && before.stage === after.stage && before.task === after.task && before.asksToStart === after.asksToStart;
  if (after === null || isSame) return;
  fs.mkdirSync(path.join(sdsRoot, WORK_ORDER_DIR), { recursive: true });
  writeJsonAtomic(stateFileOf(sdsRoot, sessionId), { ...after, updatedAt: now.toISOString() });
};

/** @param {WorkState} state */
const describeTask = (state) => (state.task === null ? 'The task' : `The task «${state.task}»`);

/** Why a question to the owner waits. @param {WorkState} state */
export const notTakenReason = (state) =>
  `${describeTask(state)} is presented but the owner has not taken it ("берём"). Your questions about it come only after that (sds:task-presentation): ask «Берём?» in plain text and wait. A review finding is the exception: put its presentation into the question itself.`;

/** Why code waits. @param {WorkState} state */
export const notStartedReason = (state) => {
  const step =
    state.stage === 'presented'
      ? 'it is presented and not taken yet'
      : state.stage === 'taken'
        ? 'it is taken, but not estimated and started yet'
        : 'it is estimated, and the owner has not said "начинай" yet';
  return `${describeTask(state)} waits for the owner: ${step}. Code is written only after the owner's "начинай", which follows the estimate (sds:task-presentation). Finish the step you are at; if the owner asked for this change in other words, ask «Начинать?» in plain text.`;
};
