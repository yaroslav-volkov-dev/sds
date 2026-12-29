import { TERMS } from './language.mjs';
import { plainLine, SECTION_KEYS, sectionHeadingOf, sectionProblemsOf, taskLineOf, titleOf } from './presentation.mjs';

/**
 * Every question to the owner is a poll, and the owner sees only the plugin's own version of it: the hook before
 * AskUserQuestion reads the agent's poll, and either rebuilds it in the SDS format (plain text, headings on their own
 * lines, the plugin's own buttons) or, when it cannot, keeps it from the owner and tells the agent why. Kinds:
 * - a task presentation: a title «N/M — name», the three sections and «Take it?»; buttons «Take it» / «Skip it»;
 * - a review finding: the same with a «Task:» line under the title and «What do we do?»; the agent's solutions and the
 *   «Leave as is», which the plugin keeps last in its own words;
 * - any other question: the three sections without a title and the question itself as the last line;
 * - the start: the one line «Start?», or ««task» — Start?»; buttons «Start» / «Don't start».
 */

/** @typedef {'task' | 'finding' | 'question' | 'start'} PollKind */
/** @typedef {{ label: string, description: string }} PollOption */
/** @typedef {{ question: string, header: string, multiSelect: boolean, options: PollOption[] }} PollQuestion */
/**
 * @typedef {{ shown: true, kind: PollKind, question: PollQuestion, task: string | null }
 *   | { shown: false, problems: string[] }} PollCheck
 */

const LANGUAGE_TERMS = Object.values(TERMS);
const MAX_HEADER = 12;
const MAX_OPTIONS = 4;
const MIN_OPTIONS = 2;
const MAX_FIX_OPTIONS = MAX_OPTIONS - 1;

/** The task in front of a start question: «Задача» — Начинать? */
const TASK_PREFIX = /^«[^»\n]*»\s*[—–-]\s*/u;
/** A label that leaves a finding as it is, in the agent's own words. */
const LEAVE_WORDS =
  /^(?:оставить|оставляем|оставим|не\s+трогать|не\s+менять|ничего\s+не|залишити|залишаємо|не\s+чіпати|не\s+змінювати|нічого\s+не|leave|keep\s+(?:it\s+)?as\s+is|do\s+nothing|don't\s+change)(?!\p{L})/iu;

/** Words compared as the owner reads them: case, spaces and «ё» do not matter. @param {string} text */
const wordsOf = (text) => text.trim().toLowerCase().replace(/ё/gu, 'е').replace(/\s+/gu, ' ');

/** @param {string} left @param {string} right */
const sameWords = (left, right) => wordsOf(left) === wordsOf(right);

/** @param {unknown} value */
const stringOf = (value) => (typeof value === 'string' ? value : '');

/** @param {unknown} value @returns {Record<string, unknown>} */
const fieldsOf = (value) => (value !== null && typeof value === 'object' ? /** @type {Record<string, unknown>} */ (value) : {});

/** @param {unknown} toolInput @returns {unknown[]} */
export const questionsOf = (toolInput) =>
  toolInput !== null && typeof toolInput === 'object' && 'questions' in toolInput && Array.isArray(toolInput.questions) ? toolInput.questions : [];

/** The agent's options without Markdown; options with no label are dropped. @param {unknown} question @returns {PollOption[]} */
const optionsOf = (question) => {
  const { options } = fieldsOf(question);
  return (Array.isArray(options) ? options : [])
    .map((option) => ({ label: plainLine(stringOf(fieldsOf(option).label)), description: plainLine(stringOf(fieldsOf(option).description)) }))
    .filter((option) => option.label !== '');
};

/**
 * @typedef {object} ParsedText
 * @property {{ number: number, total: number, name: string } | null} title
 * @property {string | null} taskLine
 * @property {Partial<Record<import('./presentation.mjs').SectionKey, string[]>>} sections
 * @property {boolean} isGives the second section is «What it gives»
 * @property {string | null} closing the last line, when it is a question
 * @property {string[]} problems
 */

/** @param {string[]} lines @returns {string | null} */
const closingOf = (lines) => {
  const last = lines.findLast((line) => line !== '');
  return last !== undefined && last.endsWith('?') && sectionHeadingOf(last) === null ? last : null;
};

/** @typedef {import('./presentation.mjs').SectionKey} SectionKey */
/**
 * @typedef {object} ReadLines
 * @property {ParsedText['title']} title
 * @property {string | null} taskLine
 * @property {SectionKey | null} current
 * @property {SectionKey[]} order
 * @property {boolean} isGives
 * @property {ParsedText['sections']} sections
 * @property {string[]} outside
 * @property {string[]} repeated
 */

/** @type {ReadLines} */
const NOTHING_READ = { title: null, taskLine: null, current: null, order: [], isGives: false, sections: {}, outside: [], repeated: [] };

/** @param {ReadLines} acc @param {string} line @returns {ReadLines} */
const addToSection = (acc, line) =>
  acc.current === null ? acc : { ...acc, sections: { ...acc.sections, [acc.current]: [...(acc.sections[acc.current] ?? []), line] } };

/** One line of the poll text: the title and the task line open it, a heading opens a section. @param {ReadLines} acc @param {string} line @returns {ReadLines} */
const readLine = (acc, line) => {
  if (line === '') return addToSection(acc, '');
  const isOpening = acc.current === null && acc.outside.length === 0;
  const title = isOpening && acc.title === null && acc.taskLine === null ? titleOf(line) : null;
  if (title !== null) return { ...acc, title };
  const taskLine = isOpening && acc.taskLine === null ? taskLineOf(line) : null;
  if (taskLine !== null) return { ...acc, taskLine };
  const heading = sectionHeadingOf(line);
  if (heading === null) return acc.current === null ? { ...acc, outside: [...acc.outside, line] } : addToSection(acc, line);
  return {
    ...acc,
    current: heading.key,
    order: [...acc.order, heading.key],
    isGives: heading.key === 'effect' ? heading.isGives : acc.isGives,
    sections: { ...acc.sections, [heading.key]: heading.rest === '' ? [] : [heading.rest] },
    repeated: acc.order.includes(heading.key) ? [...acc.repeated, heading.key] : acc.repeated,
  };
};

/** What breaks the format in what was read. @param {ReadLines} read @param {string | null} closing @param {import('./language.mjs').Terms} terms */
const formatProblemsOf = (read, closing, terms) => {
  const labels = { problem: terms.problem, effect: read.isGives ? terms.gives : terms.consequences, how: terms.how };
  const isInOrder = read.order.join(',') === SECTION_KEYS.join(',');
  return [
    ...read.repeated.map((key) => `«${labels[key]}» comes twice`),
    ...(read.outside.length > 0 ? [`text outside the sections: «${read.outside.join(' ')}»`] : []),
    ...(isInOrder ? [] : [`the sections must be «${terms.problem}», «${terms.consequences}» (or «${terms.gives}»), «${terms.how}», each once and in this order`]),
    ...(closing === null ? ['no question as the last line'] : []),
    ...SECTION_KEYS.flatMap((key) => {
      const lines = read.sections[key];
      return lines === undefined ? [] : sectionProblemsOf(key, lines, labels[key]);
    }),
  ];
};

/**
 * The poll text read as a presentation: an optional title, an optional «Task:» line, the three sections in order and a
 * closing question; anything else is a problem.
 * @param {string} text @param {import('./language.mjs').Terms} terms @returns {ParsedText}
 */
const parseText = (text, terms) => {
  const allLines = text.split(/\r?\n/u).map(plainLine);
  const closing = closingOf(allLines);
  const lines = closing === null ? allLines : allLines.slice(0, allLines.lastIndexOf(closing));
  const read = lines.reduce(readLine, NOTHING_READ);
  return { title: read.title, taskLine: read.taskLine, sections: read.sections, isGives: read.isGives, closing, problems: formatProblemsOf(read, closing, terms) };
};

/** @param {{ number: number, total: number }} title */
const headerOf = (title) => `${title.number}/${title.total}`;

/** @param {string[] | undefined} lines */
const paragraphOf = (lines) => (lines ?? []).filter((line) => line !== '').join(' ');

/** The poll text in the SDS format. @param {ParsedText} parsed @param {string} closing @param {import('./language.mjs').Terms} terms */
const renderText = (parsed, closing, terms) =>
  [
    ...(parsed.title === null ? [] : [`${headerOf(parsed.title)} — ${parsed.title.name}`, '']),
    ...(parsed.taskLine === null ? [] : [`${terms.task}: ${parsed.taskLine}`, '']),
    terms.problem,
    paragraphOf(parsed.sections.problem),
    '',
    parsed.isGives ? terms.gives : terms.consequences,
    paragraphOf(parsed.sections.effect),
    '',
    terms.how,
    paragraphOf(parsed.sections.how),
    '',
    closing,
  ].join('\n');

/** @param {string} line */
const isTakeQuestion = (line) => LANGUAGE_TERMS.some((terms) => sameWords(line, terms.takeQuestion));
/** @param {string} line */
const isFindingQuestion = (line) => LANGUAGE_TERMS.some((terms) => sameWords(line, terms.findingQuestion));
/** @param {string} label */
const isLeaveOption = (label) => LANGUAGE_TERMS.some((terms) => sameWords(label, terms.leaveOption)) || LEAVE_WORDS.test(label);

/** @param {string} text */
const isStartQuestion = (text) => {
  const question = plainLine(text).replace(TASK_PREFIX, '');
  return LANGUAGE_TERMS.some((terms) => sameWords(question, terms.startQuestion));
};

/** @param {import('./language.mjs').Terms} terms @param {string | null} task @returns {PollCheck} */
const startPoll = (terms, task) => ({
  shown: true,
  kind: 'start',
  task,
  question: {
    question: task === null ? terms.startQuestion : `«${task}» — ${terms.startQuestion}`,
    header: terms.startOption.slice(0, MAX_HEADER),
    multiSelect: false,
    options: [
      { label: terms.startOption, description: terms.startDescription },
      { label: terms.stopOption, description: terms.stopDescription },
    ],
  },
});

/**
 * @param {ParsedText & { title: NonNullable<ParsedText['title']> }} parsed @param {PollOption[]} options
 * @param {import('./language.mjs').Terms} terms @returns {PollCheck}
 */
const findingPoll = (parsed, options, terms) => {
  const fixes = options.filter((option) => !isLeaveOption(option.label));
  const problems = [
    ...(parsed.taskLine === null ? [`no «${terms.task}:» line under the title: what the task is and what the review checked`] : []),
    ...(fixes.length === 0 ? ['no option that fixes the finding'] : []),
    ...(fixes.length > MAX_FIX_OPTIONS ? [`more than ${MAX_FIX_OPTIONS} solutions: «${terms.leaveOption}» takes the last place`] : []),
    ...(fixes.some((option) => option.description === '') ? ['an option without a description of what exactly changes'] : []),
  ];
  if (problems.length > 0) return { shown: false, problems };
  return {
    shown: true,
    kind: 'finding',
    task: parsed.title.name,
    question: {
      question: renderText(parsed, terms.findingQuestion, terms),
      header: headerOf(parsed.title),
      multiSelect: false,
      options: [...fixes, { label: terms.leaveOption, description: terms.leaveDescription }],
    },
  };
};

/** @param {ParsedText & { title: NonNullable<ParsedText['title']> }} parsed @param {import('./language.mjs').Terms} terms @returns {PollCheck} */
const taskPoll = (parsed, terms) => ({
  shown: true,
  kind: 'task',
  task: parsed.title.name,
  question: {
    question: renderText(parsed, terms.takeQuestion, terms),
    header: headerOf(parsed.title),
    multiSelect: false,
    options: [
      { label: terms.takeOption, description: terms.takeDescription },
      { label: terms.skipOption, description: terms.skipDescription },
    ],
  },
});

/**
 * @param {ParsedText} parsed @param {string} closing @param {PollOption[]} options @param {unknown} question
 * @param {import('./language.mjs').Terms} terms @returns {PollCheck}
 */
const questionPoll = (parsed, closing, options, question, terms) => {
  const problems = [
    ...(parsed.taskLine === null ? [] : [`a «${terms.task}:» line belongs only to a review finding`]),
    ...(options.length < MIN_OPTIONS ? [`fewer than ${MIN_OPTIONS} options`] : []),
    ...(options.some((option) => option.description === '') ? ['an option without a description'] : []),
  ];
  if (problems.length > 0) return { shown: false, problems };
  const fields = fieldsOf(question);
  const header = plainLine(stringOf(fields.header)).slice(0, MAX_HEADER);
  const multiSelect = fields.multiSelect === true;
  return { shown: true, kind: 'question', task: null, question: { question: renderText(parsed, closing, terms), header, multiSelect, options } };
};

/**
 * The poll the owner is to see, or why it cannot be shown.
 * @param {unknown} toolInput @param {import('./language.mjs').Terms} terms @param {string | null} task the task the work is on
 * @returns {PollCheck}
 */
export const checkPoll = (toolInput, terms, task) => {
  const questions = questionsOf(toolInput);
  if (questions.length !== 1) return { shown: false, problems: ['one question per AskUserQuestion call, the next after the answer'] };
  const [question] = questions;
  const text = stringOf(fieldsOf(question).question).trim();
  if (isStartQuestion(text)) return startPoll(terms, task);
  const parsed = parseText(text, terms);
  if (parsed.problems.length > 0 || parsed.closing === null) return { shown: false, problems: parsed.problems };
  const options = optionsOf(question);
  const { title } = parsed;
  if (title === null) return questionPoll(parsed, parsed.closing, options, question, terms);
  const titled = { ...parsed, title };
  if (isTakeQuestion(parsed.closing)) return parsed.taskLine === null ? taskPoll(titled, terms) : { shown: false, problems: [`a «${terms.task}:» line belongs only to a review finding`] };
  if (isFindingQuestion(parsed.closing)) return findingPoll(titled, options, terms);
  return { shown: false, problems: [`the last line of a presentation is «${terms.takeQuestion}» for a task or «${terms.findingQuestion}» for a review finding`] };
};
