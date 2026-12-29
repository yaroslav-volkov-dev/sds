import { loadRegistry } from './registry.mjs';

/**
 * The plugin's language, one per machine, kept as `language` in registry.json: the closing question of a presentation
 * poll («What do we do?»), the «Leave as is» button of a review finding, the section names of a presentation and the
 * label of a review finding's task line. The rules and every hint of the hooks take their words from here.
 */

export const DEFAULT_LANGUAGE = 'en';

/**
 * @typedef {object} Terms
 * @property {string} choiceQuestion the closing line of a task presentation and of a review finding
 * @property {string} leaveOption the button that leaves a review finding as it is
 * @property {string} leaveDescription
 * @property {string} task the label of a review finding's line about its task
 * @property {string} problem
 * @property {string} consequences the second section for a bug, a finding or a question
 * @property {string} gives the second section for a feature
 * @property {string} how
 * @property {string} keptPollsNotice the line the owner sees when polls the plugin could not read keep coming
 * @property {string} hiddenNotice the line the owner sees when the agent did not turn a presentation in text into a poll
 */

/** @type {Record<'en' | 'uk' | 'ru', Terms>} */
export const TERMS = {
  en: {
    choiceQuestion: 'What do we do?',
    leaveOption: 'Leave as is',
    leaveDescription: 'Nothing changes; the finding stays as it is.',
    task: 'Task',
    problem: 'The problem',
    consequences: 'Consequences',
    gives: 'What it gives',
    how: 'How to do it',
    keptPollsNotice: 'SDS: the agent asked several times in a row outside the SDS format; the plugin did not show those questions.',
    hiddenNotice: 'SDS: the agent did not turn a presentation in its text into a poll; that part of its answer is not shown.',
  },
  uk: {
    choiceQuestion: 'Що робимо?',
    leaveOption: 'Залишити як є',
    leaveDescription: 'Нічого не змінюємо, знахідка лишається як є.',
    task: 'Задача',
    problem: 'Проблема',
    consequences: 'Наслідки',
    gives: 'Що дає',
    how: 'Як зробити',
    keptPollsNotice: 'SDS: агент кілька разів поспіль поставив питання не у форматі SDS; плагін ці питання не показав.',
    hiddenNotice: 'SDS: агент не переніс презентацію з тексту в опитування; цю частину відповіді не показано.',
  },
  ru: {
    choiceQuestion: 'Что делаем?',
    leaveOption: 'Оставить как есть',
    leaveDescription: 'Ничего не меняем, находка остаётся как есть.',
    task: 'Задача',
    problem: 'Проблема',
    consequences: 'Последствия',
    gives: 'Что даёт',
    how: 'Как сделать',
    keptPollsNotice: 'SDS: агент несколько раз подряд задал вопрос не в формате SDS; плагин эти вопросы не показал.',
    hiddenNotice: 'SDS: агент не перенёс презентацию из текста в опрос; эта часть ответа не показана.',
  },
};

export const LANGUAGES = /** @type {('en' | 'uk' | 'ru')[]} */ (Object.keys(TERMS));

/** @param {unknown} value @returns {value is 'en' | 'uk' | 'ru'} */
export const isLanguage = (value) => typeof value === 'string' && Object.hasOwn(TERMS, value);

/**
 * The language chosen on this machine, or null when none is chosen (no field, or a value the plugin does not know).
 * @param {string} registryPath @returns {'en' | 'uk' | 'ru' | null}
 */
export const readChosenLanguage = (registryPath) => {
  const read = loadRegistry(registryPath);
  if (read.status !== 'ok') return null;
  const { language } = /** @type {{ language?: unknown }} */ (read.registry);
  return isLanguage(language) ? language : null;
};

/** The terms of the language in force: the chosen one, else English. @param {string} registryPath @returns {Terms} */
export const readTerms = (registryPath) => TERMS[readChosenLanguage(registryPath) ?? DEFAULT_LANGUAGE];

const PLACEHOLDER = /\{\{(\w+)\}\}/gu;

/** A template with `{{choiceQuestion}}`, `{{leaveOption}}` and the other keys of Terms filled in; an unknown key stays as it is. @param {string} template @param {Terms} terms */
export const fillTerms = (template, terms) =>
  template.replace(PLACEHOLDER, (whole, key) => (Object.hasOwn(terms, key) ? terms[/** @type {keyof Terms} */ (key)] : whole));
