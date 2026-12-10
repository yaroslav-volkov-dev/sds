import fs from 'node:fs';
import path from 'node:path';

/**
 * Finds the lines of a project's SDS that a message of the owner is about, so the agent answers about the project's
 * history from its records, not from memory. The owner writes in Russian or Ukrainian while logbooks are in English,
 * so words are widened with a small dictionary of common work words and with the rows of the project's domain.md.
 */

const MIN_TERM_LENGTH = 4;
const MIN_SYNONYM_WORD_LENGTH = 3;
const MIN_REVERSE_PREFIX_LENGTH = 5;
const MAX_TERMS = 30;
const MAX_DOMAIN_ROWS = 10;
const STEM_MIN_LENGTH = 5;
const STEM_CUT = 2;
const MAX_DOMAIN_WORDS_PER_ROW = 8;
const MAX_RESULT_LINES = 12;
const MAX_RESULT_CHARS = 1500;
const MAX_LINE_CHARS = 160;
const MAX_FILE_BYTES = 512 * 1024;
const MARKDOWN_FILE = /\.md$/iu;
const WORD = /[\p{L}\p{N}][\p{L}\p{N}_'’ʼ-]*/gu;
const TABLE_SEPARATOR = /^[\s|:-]+$/u;
const LOGBOOK_HEADING = /^##\s+\d{4}-\d{2}-\d{2}/u;
/** logbook.md and log.md, its older name in SDS folders made before the rename. */
const LOGBOOK_FILES = ['logbook.md', 'log.md'];
const OPEN_QUESTION = /OPEN-\d+/u;
const MAP_PATH = 'features/index.md';
const DOMAIN_PATH = 'domain.md';

const MAP_BONUS = 5;
const LOGBOOK_HEADING_BONUS = 4;
const OPEN_QUESTION_BONUS = 3;
const HEADING_BONUS = 2;
const TERM_WEIGHT = 10;

/** Lower case, "ё" as "е" and typographic apostrophes as "'", so spelling variants of one word meet. @param {string} text */
const normalize = (text) => text.toLowerCase().replace(/ё/gu, 'е').replace(/[’ʼ]/gu, "'");

const STOPWORDS = new Set(
  [
    'это этот эта эти этого того чтобы когда если тоже также только просто давай давайте можно нужно надо есть было были будет быть',
    'сейчас потом теперь какой какие какая какое почему зачем который которые которая очень вообще типа короче ладно хорошо',
    'сделай сделать скажи посмотри покажи через после перед между всех весь всего свой своих своей него нему ними меня тебя тебе себя',
    'наши нашего нашей ваши вашего тут там здесь вот нету ещё уже чего чем кого кому где куда откуда пока сразу',
    'цей така такий тільки також можна треба потрібно було були буде бути зараз потім тепер який яка які чому навіщо дуже',
    'взагалі добре зроби зробити подивись покажи після перед всіх усіх свій своїх мені мене тебе себе наші нашого нашої',
    'щоб коли якщо поки одразу тобто ось чого кого кому куди звідки',
    'this that with from have what when where which would could should there their about into then than them they your',
    'just make like also only please show tell does done',
    'долго долгий долгое багато',
  ]
    .join(' ')
    .split(' ')
    .map(normalize),
);

/** Work words the owner says in Russian or Ukrainian, and how SDS records (often in English) name the same thing. */
const SYNONYM_GROUPS = [
  ['бекенд', 'бэкенд', 'backend', 'сервер', 'server', 'api'],
  ['фронт', 'фронтенд', 'frontend'],
  ['деплой', 'задеплой', 'deploy', 'выкат', 'викат'],
  ['релиз', 'реліз', 'release'],
  ['мердж', 'смерж', 'змерж', 'merge'],
  ['коммит', 'коміт', 'комміт', 'commit'],
  ['ветк', 'гілк', 'branch'],
  ['пулреквест', 'реквест', 'request'],
  ['миграц', 'міграц', 'migration'],
  ['тест', 'test'],
  ['баг', 'ошибк', 'помилк', 'bug', 'error'],
  ['задач', 'task'],
  ['фич', 'фіч', 'feature'],
  ['решени', 'рішен', 'decision', 'decided'],
  ['план', 'plan', 'роадмап', 'roadmap'],
  ['ревью', 'рев’ю', 'ревʼю', 'review'],
  ['клиент', 'клієнт', 'client'],
  ['оплат', 'платеж', 'платіж', 'payment'],
  ['ордер', 'order'],
  ['баланс', 'balance'],
  ['доступ', 'access'],
  ['токен', 'token'],
  ['ключ', 'key'],
  ['база', 'бази', 'базы', 'database'],
  ['страниц', 'сторінк', 'экран', 'екран', 'page', 'screen'],
  ['кнопк', 'button'],
  ['форм', 'form'],
  ['пуш', 'push'],
  ['уведомлен', 'сповіщен', 'notification'],
  ['настройк', 'налаштуван', 'settings'],
  ['пользовател', 'користувач', 'user'],
  ['админк', 'адмінк', 'admin'],
  ['мобил', 'мобіл', 'mobile'],
  ['дизайн', 'макет', 'design', 'figma'],
  ['оценк', 'оцінк', 'estimate'],
  ['трекер', 'tracker', 'trello', 'jira'],
  ['долг', 'борг', 'debt'],
  ['вопрос', 'питан', 'question'],
].map((group) => group.map(normalize));

/**
 * @typedef {{ path: string, line: number, text: string, score: number }} Hit
 */

/** @param {string} text */
const wordsOf = (text) => normalize(text).match(WORD) ?? [];

/** A word without its ending, so "бекенду" and "бекенд" meet. @param {string} word */
const stemOf = (word) => (word.length <= STEM_MIN_LENGTH ? word : word.slice(0, Math.max(STEM_MIN_LENGTH, word.length - STEM_CUT)));

/** @param {string} text */
const escapeRegExp = (text) => text.replace(/[.*+?^${}()|[\]\\]/gu, '\\$&');

/** @param {string} term */
const termPattern = (term) => new RegExp(`(?<![\\p{L}\\p{N}])${escapeRegExp(term)}`, 'iu');

/**
 * Any of the terms at the start of a word, in one expression, the longest term first. Terms and the lines it runs on
 * are both normalized, so it goes without the "i" flag, which makes it several times slower.
 * @param {string[]} terms
 */
const termsPattern = (terms) =>
  new RegExp(`(?<![\\p{L}\\p{N}])(?:${[...terms].sort((left, right) => right.length - left.length).map(escapeRegExp).join('|')})`, 'gu');

/** A dictionary entry is the stem of a work word; a short word of the message is not taken as the start of one. @param {string} word @param {string} entry */
const meetsEntry = (word, entry) => word.startsWith(entry) || (word.length >= MIN_REVERSE_PREFIX_LENGTH && entry.startsWith(word));

/** @param {string[]} words */
const synonymsOf = (words) => {
  const candidates = [...new Set(words)].filter((word) => word.length >= MIN_SYNONYM_WORD_LENGTH && !STOPWORDS.has(word));
  return SYNONYM_GROUPS.filter((group) => candidates.some((word) => group.some((entry) => meetsEntry(word, entry)))).flat();
};

/** @param {string} filePath */
const readText = (filePath) => {
  try {
    return fs.readFileSync(filePath, 'utf8');
  } catch {
    return '';
  }
};

/** Words of the first domain.md table rows that name one of the terms: the same thing under its other names. @param {string} sdsDir @param {string[]} terms */
const domainWordsOf = (sdsDir, terms) => {
  const patterns = terms.map(termPattern);
  return readText(path.join(sdsDir, DOMAIN_PATH))
    .split(/\r?\n/u)
    .filter((line) => line.trim().startsWith('|') && !TABLE_SEPARATOR.test(line) && patterns.some((pattern) => pattern.test(normalize(line))))
    .slice(0, MAX_DOMAIN_ROWS)
    .flatMap((line) =>
      wordsOf(line)
        .filter((word) => word.length >= MIN_TERM_LENGTH && !STOPWORDS.has(word))
        .slice(0, MAX_DOMAIN_WORDS_PER_ROW),
    );
};

/**
 * What to look for: the message's dictionary synonyms, then its own words longest first, at most MAX_TERMS of them, and
 * their other names from domain.md. The limit keeps a long pasted log or code from holding up the owner's message.
 * @param {string} sdsDir @param {string} prompt
 * @returns {string[]}
 */
const collectTerms = (sdsDir, prompt) => {
  const words = wordsOf(prompt);
  const ownTerms = [...new Set(words.filter((word) => word.length >= MIN_TERM_LENGTH && !STOPWORDS.has(word)).map(stemOf))].sort(
    (left, right) => right.length - left.length,
  );
  const widened = [...new Set([...synonymsOf(words), ...ownTerms])].slice(0, MAX_TERMS);
  const fromDomain = widened.length === 0 ? [] : domainWordsOf(sdsDir, widened).map(stemOf);
  return [...new Set([...widened, ...fromDomain])];
};

/** Every Markdown file of the SDS, hidden folders and huge files left out. @param {string} dir @returns {string[]} */
const listMarkdownFiles = (dir) =>
  fs.readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    if (entry.name.startsWith('.')) return [];
    const entryPath = path.join(dir, entry.name);
    if (entry.isDirectory()) return listMarkdownFiles(entryPath);
    const isSmallMarkdown = entry.isFile() && MARKDOWN_FILE.test(entry.name) && fs.statSync(entryPath).size <= MAX_FILE_BYTES;
    return isSmallMarkdown ? [entryPath] : [];
  });

/** @param {string} rel @param {string} line */
const bonusOf = (rel, line) => {
  const isLogbook = LOGBOOK_FILES.includes(path.posix.basename(rel));
  if (rel === MAP_PATH) return MAP_BONUS;
  if (isLogbook && LOGBOOK_HEADING.test(line)) return LOGBOOK_HEADING_BONUS;
  if (OPEN_QUESTION.test(line)) return OPEN_QUESTION_BONUS;
  if (line.startsWith('#')) return HEADING_BONUS;
  return 0;
};

/** Lines with any of the terms, scored by how many different terms each has. @param {string} sdsDir @param {string} filePath @param {RegExp} pattern @returns {Hit[]} */
const hitsOfFile = (sdsDir, filePath, pattern) => {
  const rel = path.relative(sdsDir, filePath).replaceAll('\\', '/');
  return readText(filePath)
    .split(/\r?\n/u)
    .flatMap((rawLine, index) => {
      const line = rawLine.trim();
      if (line === '' || TABLE_SEPARATOR.test(line)) return [];
      const matchedTerms = new Set([...normalize(line).matchAll(pattern)].map((match) => match[0])).size;
      if (matchedTerms === 0) return [];
      return [{ path: rel, line: index + 1, text: line, score: matchedTerms * TERM_WEIGHT + bonusOf(rel, line) }];
    });
};

/** @param {string} text */
const shorten = (text) => (text.length <= MAX_LINE_CHARS ? text : `${text.slice(0, MAX_LINE_CHARS - 1)}…`);

/** The best hits that fit the limits, each as "path:line: text". @param {Hit[]} hits @returns {string[]} */
const fitToLimits = (hits) =>
  [...hits]
    .sort((left, right) => right.score - left.score || left.path.localeCompare(right.path) || left.line - right.line)
    .slice(0, MAX_RESULT_LINES)
    .map((hit) => `${hit.path}:${hit.line}: ${shorten(hit.text)}`)
    .reduce((/** @type {string[]} */ kept, line) => {
      const usedChars = kept.reduce((sum, keptLine) => sum + keptLine.length + 1, 0);
      return usedChars + line.length > MAX_RESULT_CHARS ? kept : [...kept, line];
    }, []);

/**
 * The SDS lines a message is about, best first and within the limits; an empty list when nothing matches.
 * @param {{ sdsDir: string, prompt: string }} input
 * @returns {string[]}
 */
export const searchSds = ({ sdsDir, prompt }) => {
  const terms = collectTerms(sdsDir, prompt);
  if (terms.length === 0) return [];
  const pattern = termsPattern(terms);
  return fitToLimits(listMarkdownFiles(sdsDir).flatMap((filePath) => hitsOfFile(sdsDir, filePath, pattern)));
};
