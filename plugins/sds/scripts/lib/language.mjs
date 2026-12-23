import { loadRegistry } from './registry.mjs';

/**
 * The plugin's language, one per machine, kept as `language` in registry.json: the words the owner uses for the order
 * of work («take it», «start»), the questions Claude asks («Take it?», «Start?») and the section names of a task
 * presentation. The rules and every hint and refusal of the hooks take their words from here. The owner's words are
 * recognised in all three languages whatever is chosen; only what Claude is told to write follows the choice.
 */

export const DEFAULT_LANGUAGE = 'en';

/**
 * @typedef {object} Terms
 * @property {string} take the owner's word that takes a presented task
 * @property {string} takeQuestion Claude's question after a presentation
 * @property {string} start the owner's word that starts the work
 * @property {string} startQuestion Claude's question before code
 * @property {string} problem
 * @property {string} consequences the second section for a bug or a finding
 * @property {string} gives the second section for a feature
 * @property {string} how
 * @property {string} chooseFirst choosing a task by its number
 * @property {string} chooseByName choosing a task by its name
 */

/** @type {Record<'en' | 'uk' | 'ru', Terms>} */
export const TERMS = {
  en: {
    take: 'take it',
    takeQuestion: 'Take it?',
    start: 'start',
    startQuestion: 'Start?',
    problem: 'The problem',
    consequences: 'Consequences',
    gives: 'What it gives',
    how: 'How to do it',
    chooseFirst: "let's start with the first",
    chooseByName: 'take Binance',
  },
  uk: {
    take: 'беремо',
    takeQuestion: 'Беремо?',
    start: 'починай',
    startQuestion: 'Починати?',
    problem: 'Проблема',
    consequences: 'Наслідки',
    gives: 'Що дає',
    how: 'Як зробити',
    chooseFirst: 'давай з першої',
    chooseByName: 'беремо Binance',
  },
  ru: {
    take: 'берём',
    takeQuestion: 'Берём?',
    start: 'начинай',
    startQuestion: 'Начинать?',
    problem: 'Проблема',
    consequences: 'Последствия',
    gives: 'Что даёт',
    how: 'Как сделать',
    chooseFirst: 'давай с первой',
    chooseByName: 'берём Binance',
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

/** A template with `{{take}}`, `{{start}}` and the other keys of Terms filled in; an unknown key stays as it is. @param {string} template @param {Terms} terms */
export const fillTerms = (template, terms) =>
  template.replace(PLACEHOLDER, (whole, key) => (Object.hasOwn(terms, key) ? terms[/** @type {keyof Terms} */ (key)] : whole));
