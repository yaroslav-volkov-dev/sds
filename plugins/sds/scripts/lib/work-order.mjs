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
/** @typedef {{ number: number, name: string }} PresentedTask */
/**
 * `task` is the task being worked on, null while several are on the table and none is chosen; `tasks` are all the
 * tasks of the last answer that presented any.
 * @typedef {{ stage: Stage, task: string | null, tasks: PresentedTask[], asksToStart?: boolean }} WorkState
 */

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

/** Words that choose a task among those presented: «давай начнём с первой», «берём вторую», «go with 2». */
const CHOOSE_WORDS = new RegExp(
  `${NOT_NEGATED}(?:бер[её]м|беремо|бери(?:те)?|берімо|начн[её]м|начина\\p{L}*|почн[еі]мо|почина\\p{L}*|давай(?:те)?|делаем|робимо|возьм[её]м|візьмемо|take|start\\s+with|go\\s+with|let's)(?!\\p{L})`,
  'iu',
);
/** @type {Array<[number, RegExp]>} */
const ORDINALS = [
  [1, /(?<!\p{L})(?:перв\p{L}*|перш\p{L}*|first)(?!\p{L})/iu],
  [2, /(?<!\p{L})(?:втор\p{L}*|другу|другою|другої|second)(?!\p{L})/iu],
  [3, /(?<!\p{L})(?:трет\p{L}*|third)(?!\p{L})/iu],
  [4, /(?<!\p{L})(?:четв[её]рт\p{L}*|четверт\p{L}*|fourth)(?!\p{L})/iu],
  [5, /(?<!\p{L})(?:пят\p{L}*|п['’]ят\p{L}*|fifth)(?!\p{L})/iu],
];
const TASK_NUMBER = /(?<![\p{L}\p{N}.,:])(?:№\s*|#\s*)?(?<number>\d{1,2})(?:\s*\/\s*\d{1,2})?(?![\p{N}.,:]?\p{N})(?!\s*(?:час|год|дн|мин|хв|h\b|%))/iu;
const WORD = /[\p{L}\p{N}]+/gu;
const STEM_LENGTH = 5;
const MIN_WORD_LENGTH = 4;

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

/** @param {string} text */
const stemsOf = (text) =>
  new Set([...text.toLowerCase().matchAll(WORD)].map(([word]) => word).filter((word) => word.length >= MIN_WORD_LENGTH).map((word) => word.slice(0, STEM_LENGTH)));

/**
 * The presented task the owner names: by its number («первую», «2», «1/3») or by words of its name («начнём с Binance»).
 * Null when the message names none, or names words shared by several tasks equally.
 * @param {string} orders the owner's message without its questions @param {PresentedTask[]} tasks
 * @returns {PresentedTask | null}
 */
export const namedTaskOf = (orders, tasks) => {
  const ordinal = ORDINALS.find(([, pattern]) => pattern.test(orders))?.[0];
  const digits = TASK_NUMBER.exec(orders)?.groups?.number;
  const number = ordinal ?? (digits === undefined ? undefined : Number(digits));
  const byNumber = number === undefined ? undefined : tasks.find((task) => task.number === number);
  if (byNumber !== undefined) return byNumber;
  const said = stemsOf(orders);
  const scored = tasks.map((task) => ({ task, score: [...stemsOf(task.name)].filter((stem) => said.has(stem)).length }));
  const best = Math.max(0, ...scored.map(({ score }) => score));
  const winners = scored.filter(({ score }) => score === best);
  return best > 0 && winners.length === 1 ? (winners[0]?.task ?? null) : null;
};

/**
 * The stage after a message of the owner:
 * - while tasks are presented, a message that chooses one of them («давай начнём с первой», «берём Binance») takes it,
 *   even with a start word in it: choosing a task is taking it, «начинай» comes after the estimate;
 * - "начинай" starts the work (also before any task is on the table, so an estimate later in the same turn does not
 *   hold the code back);
 * - "берём" takes the presented task (all of them when several were presented and none is named);
 * - a bare "да" moves one step on (presented → taken, estimated → started) and starts the work when the agent has
 *   just asked «Начинать?».
 * @param {WorkState | null} state @param {string} prompt
 * @returns {WorkState | null}
 */
export const stateAfterOwner = (state, prompt) => {
  if (state?.stage === 'started') return state;
  const orders = withoutQuestions(prompt);
  const tasks = state?.tasks ?? [];
  if (state?.stage === 'presented') {
    const named = CHOOSE_WORDS.test(orders) ? namedTaskOf(orders, tasks) : null;
    if (named !== null) return { stage: 'taken', task: named.name, tasks };
  }
  if (START_WORDS.test(orders)) return { stage: 'started', task: state?.task ?? null, tasks };
  if (state === null) return null;
  const saysYes = BARE_YES.test(prompt);
  if (saysYes && (state.asksToStart === true || state.stage === 'estimated')) return { stage: 'started', task: state.task, tasks };
  if (state.stage === 'presented' && (TAKE_WORDS.test(orders) || saysYes)) return { stage: 'taken', task: state.task, tasks };
  return { stage: state.stage, task: state.task, tasks };
};

/**
 * The stage after an answer of the agent: presentations put their tasks on the table (all of them: the owner chooses
 * one by its number or name), an estimate waits for "начинай". Once started, only an estimate the owner asked for (a
 * new task) holds the code back again; a report that repeats the estimate does not. A closing «Начинать?» is
 * remembered, so a bare "да" starts the work.
 * @param {WorkState | null} state
 * @param {{ presentedTasks: PresentedTask[], estimated: boolean, asksToStart: boolean, isNewEstimate: boolean }} turn
 * @returns {WorkState | null}
 */
export const stateAfterAgent = (state, { presentedTasks, estimated, asksToStart: asks, isNewEstimate }) => {
  const next = (() => {
    if (presentedTasks.length > 0) {
      const task = presentedTasks.length === 1 ? (presentedTasks[0]?.name ?? null) : null;
      return { stage: /** @type {Stage} */ ('presented'), task, tasks: presentedTasks };
    }
    const holdsBack = estimated && (state?.stage !== 'started' || isNewEstimate);
    if (holdsBack) return { stage: /** @type {Stage} */ ('estimated'), task: state?.task ?? null, tasks: state?.tasks ?? [] };
    return state === null ? null : { stage: state.stage, task: state.task, tasks: state.tasks };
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
  const { stage, task, tasks, asksToStart: asks } = /** @type {Record<string, unknown>} */ (read.data);
  if (typeof stage !== 'string' || !STAGES.has(stage)) return null;
  const presented = (Array.isArray(tasks) ? tasks : []).filter(
    (item) => item !== null && typeof item === 'object' && typeof item.number === 'number' && typeof item.name === 'string',
  );
  return {
    stage: /** @type {Stage} */ (stage),
    task: typeof task === 'string' ? task : null,
    tasks: presented.map(({ number, name }) => ({ number, name })),
    ...(asks === true ? { asksToStart: true } : {}),
  };
};

/** @param {string} sdsRoot @param {string} sessionId */
const feedbackFileOf = (sdsRoot, sessionId) => path.join(sdsRoot, WORK_ORDER_DIR, `${sessionId.replace(/[^\w.-]/g, '_')}.feedback.json`);

/**
 * What the agent's last answer broke (presentation format, a text poll), kept for its next answer: the owner never
 * sees an answer sent back, the agent gets the note with the owner's next message instead.
 * @param {string} sdsRoot @param {string} sessionId @param {string | null} note @param {Date} now
 */
export const saveAnswerNote = (sdsRoot, sessionId, note, now) => {
  if (note === null) return;
  fs.mkdirSync(path.join(sdsRoot, WORK_ORDER_DIR), { recursive: true });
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

/** Writes the state when it changed. @param {string} sdsRoot @param {string} sessionId @param {WorkState | null} before @param {WorkState | null} after @param {Date} now */
export const saveWorkState = (sdsRoot, sessionId, before, after, now) => {
  if (after === null || JSON.stringify(before) === JSON.stringify(after)) return;
  fs.mkdirSync(path.join(sdsRoot, WORK_ORDER_DIR), { recursive: true });
  writeJsonAtomic(stateFileOf(sdsRoot, sessionId), { ...after, updatedAt: now.toISOString() });
};

/** @param {WorkState} state */
const describeTask = (state) => (state.task === null ? 'The task' : `The task «${state.task}»`);

/** @param {PresentedTask[]} tasks */
const listTasks = (tasks) => tasks.map(({ number, name }) => `${number}. «${name}»`).join(', ');

/**
 * Where the work stands, for the agent before it answers: what is on the table and what the next step is, in the
 * words of the plugin's language.
 * @param {WorkState | null} state @param {import('./language.mjs').Terms} terms @returns {string | null}
 */
export const describeWorkState = (state, terms) => {
  if (state === null || state.stage === 'started') return null;
  if (state.stage === 'presented') {
    const onTable = state.tasks.length > 1 ? `Presented and not taken yet: ${listTasks(state.tasks)}.` : `${describeTask(state)} is presented and not taken yet.`;
    return `Work order now: ${onTable} Your questions about a task come only after the owner takes it («${terms.take}» or names it); until then the only question is «${terms.takeQuestion}», in plain text. A review finding is the exception: its presentation goes into the poll itself.`;
  }
  if (state.stage === 'taken') {
    return `Work order now: ${describeTask(state)} is taken. Next: your questions, one per AskUserQuestion call, then the estimate (size and risk); code waits for the owner's «${terms.start}».`;
  }
  return `Work order now: ${describeTask(state)} is estimated. Code waits for the owner's «${terms.start}».`;
};

/** A note on a poll that breaks the order of work; it does not stop the poll. @param {WorkState} state @param {import('./language.mjs').Terms} terms */
export const notTakenNote = (state, terms) =>
  `${describeTask(state)} is presented but the owner has not taken it («${terms.take}»). Questions about it come only after that (sds:task-presentation): next time ask «${terms.takeQuestion}» in plain text first.`;

/** Why code waits. @param {WorkState} state @param {import('./language.mjs').Terms} terms */
export const notStartedReason = (state, terms) => {
  const step =
    state.stage === 'presented'
      ? 'it is presented and not taken yet'
      : state.stage === 'taken'
        ? 'it is taken, but not estimated and started yet'
        : `it is estimated, and the owner has not said «${terms.start}» yet`;
  return `${describeTask(state)} waits for the owner: ${step}. Code is written only after the owner's «${terms.start}», which follows the estimate (sds:task-presentation). Finish the step you are at; if the owner asked for this change in other words, ask «${terms.startQuestion}» in plain text.`;
};
