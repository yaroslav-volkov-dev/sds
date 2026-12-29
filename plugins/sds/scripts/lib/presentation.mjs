/**
 * The owner's presentation format (sds:task-presentation), the parts the polls and the display share: a title
 * «N/M — name», three sections (The problem / Consequences or What it gives / How to do it, in any of the plugin's
 * languages), each one paragraph of one or two sentences, one sentence per option. A presentation is shown only in a
 * poll (poll.mjs); a text answer that holds one is hidden from the owner (hidden-text.mjs). An answer that offers two
 * or more ways in text gets a note for the agent's next answer.
 */

import { TERMS } from './language.mjs';

const CODE_BLOCK = /```[\s\S]*?```/gu;
const TITLE = /^(?:\p{L}+\s+)?(?<number>\d{1,3})\s*\/\s*(?<total>\d{1,3})\s*[—–\-:·]\s*(?<name>\S.*?)\s*$/u;
const MARKDOWN_HEADING = /^\s*#{1,6}\s+/u;
const LIST_MARK = /^\s*(?:[-*•]|\d{1,2}[.)])\s+/u;
/** Splits a line into text and code spans: the code spans are the odd pieces, kept as they are. */
const CODE_SPAN = /`([^`\n]*)`/u;
const STRONG = /(\*\*|__)(?=\S)(.+?)(?<=\S)\1/gu;
const EMPHASIS_STAR = /(?<![\p{L}\p{N}*])\*(?=\S)([^*\n]+?)(?<=\S)\*(?![\p{L}\p{N}*])/gu;
const EMPHASIS_UNDERSCORE = /(?<![\p{L}\p{N}_])_(?=\S)([^_\n]+?)(?<=\S)_(?![\p{L}\p{N}_])/gu;
const STRIKE = /~~(?=\S)(.+?)(?<=\S)~~/gu;
const MARKDOWN_LINK = /\[([^\]\n]+)\]\([^)\s]+\)/gu;
const STRAY_STRONG = /\*\*/gu;

const LANGUAGE_TERMS = Object.values(TERMS);

/** A name as a pattern: any spaces between its words, «ё» or «е». @param {string} name */
const namePattern = (name) =>
  name
    .toLowerCase()
    .replace(/[.*+?^${}()|[\]\\]/gu, '\\$&')
    .replace(/\s+/gu, '\\s+')
    .replace(/[её]/gu, '[её]');

/** @param {string[]} names */
const namesPattern = (names) => [...new Set(names.map(namePattern))].join('|');

/** @typedef {'problem' | 'effect' | 'how'} SectionKey */
/** The names of every section in every language, with the short English forms. @type {Record<SectionKey, string>} */
const SECTION_NAMES = {
  problem: namesPattern([...LANGUAGE_TERMS.map((terms) => terms.problem), 'problem']),
  effect: namesPattern(LANGUAGE_TERMS.flatMap((terms) => [terms.consequences, terms.gives])),
  how: namesPattern([...LANGUAGE_TERMS.map((terms) => terms.how), 'how to do']),
};
const GIVES_NAME = new RegExp(`^(?:${namesPattern(LANGUAGE_TERMS.map((terms) => terms.gives))})$`, 'iu');
export const SECTION_KEYS = /** @type {SectionKey[]} */ (Object.keys(SECTION_NAMES));
const ALL_SECTION_NAMES = Object.values(SECTION_NAMES).join('|');
/** @type {Record<SectionKey, RegExp>} */
const SECTION_NAME_OF = {
  problem: new RegExp(`^(?:${SECTION_NAMES.problem})$`, 'iu'),
  effect: new RegExp(`^(?:${SECTION_NAMES.effect})$`, 'iu'),
  how: new RegExp(`^(?:${SECTION_NAMES.how})$`, 'iu'),
};
/** A heading on a line of plain text: the name alone, or the name and «:» or «.» with the text after it. */
const PLAIN_HEADING = new RegExp(`^(?<name>${ALL_SECTION_NAMES})\\s*(?:\\([^)]*\\))?\\s*(?:[.:]\\s*(?<rest>.*))?$`, 'iu');
/** A bold section name with its text after it on the line: «**Как сделать** проверка». */
const BOLD_HEADING_WITH_TEXT = new RegExp(`^\\s*(\\*\\*|__)\\s*(${ALL_SECTION_NAMES})\\s*[.:]?\\s*\\1\\s*(?=\\S)`, 'iu');
/** The line of a review finding about its task: «Task: …» in any language. */
const TASK_LINE = new RegExp(`^(?:${namesPattern(LANGUAGE_TERMS.map((terms) => terms.task))})\\s*:\\s*(?<text>\\S.*)$`, 'iu');

const LIST_ITEM = /^\s*(?:[-*•]|\d{1,2}[.)]|[АБВГабвгA-Da-d][.)])\s+\S/u;
const RECOMMENDS = /(?<!\p{L})(?:рекоменду\p{L}*|советую|раджу|предлагаю|пропоную|recommend\p{L}*|я\s+бы\s+(?:взял|выбрал|сделал)|I'd\s+go)/iu;
/** A label that opens an option ("Вариант А:", "Второй способ —"), not one named in passing ("вариант 1 из прошлого"). */
const OPTION_LABEL =
  /(?<!\p{L})(?:(?:вариант|варіант|option|approach|подход|підхід|способ|спосіб)\s*(?:№\s*)?(?<label>[АБВГДабвгдABCDabcd]|\d{1,2})(?![\p{L}\p{N}])(?=\s*\**\s*[:—–).])|(?<ordinal>перв|втор|трет|перш|друг|first|second|third)\p{L}*\s+(?:вариант|варіант|способ|спосіб|путь|шлях|подход|підхід|option|way|approach)\s*\**\s*[:—–])/giu;
/** A sentence that names an alternative only to set it aside: «Альтернатива — dayjs, но незачем». */
const SETS_ASIDE = /(?<!\p{L})(?:но|однако|незачем|не\s+нужн\p{L}*|не\s+подход\p{L}*|не\s+да[её]т|хуже|але|не\s+потрібн\p{L}*|but|lacks|no\s+need|worse)(?!\p{L})|(?<!\p{L})(?:если|якщо|if)\s+[^.!?]*(?:не\s+помож\p{L}*|не\s+допомож\p{L}*|не\s+сработа\p{L}*|doesn't\s+(?:help|work)|does\s+not\s+(?:help|work))/iu;
const COUNTED_WAYS = /(?<!\p{L})(?:два|две|двумя|три|тремя|дві|двома|two|three)\s+(?:пут\p{L}*|способ\p{L}*|вариант\p{L}*|подход\p{L}*|шлях\p{L}*|спос\p{L}*|варіант\p{L}*|options|ways|approaches)(?!\p{L})/iu;
const ALTERNATIVE = /(?<!\p{L})(?:(?<!(?:без|нет|немає|no)\s+)(?:альтернатив\p{L}*|alternative\p{L}*)(?!\s+(?:нет|немає|не\s|is\s+not))|другой\s+(?:вариант|способ|путь)|інший\s+(?:варіант|спосіб|шлях)|ещ[её]\s+(?:один\s+)?вариант|ще\s+(?:один\s+)?варіант|another\s+(?:option|way))(?!\p{L})/iu;

const ESTIMATE_IN_TEXT = /(?<![\p{L}\p{N}])(?:size|размер|розмір|risk|риск|ризик|оценк\p{L}*|оцінк\p{L}*|estimate)\s*[:—–]/iu;
/** A file or a line of code; a product name like Next.js or Node.js is not a file. */
const FILE_OR_LINE =
  /(?<![\w@./-])(?![A-Z][A-Za-z]*\.js(?![\p{L}\p{N}]))[\w@./-]+\.(?:tsx?|jsx?|mjs|cjs|py|go|rb|java|kt|swift|cs|php|vue|svelte|s?css|html|json|ya?ml|sql|md|prisma|dart)(?![\p{L}\p{N}])|(?<!\p{L})(?:строк[аеиу]|рядок|рядка|line)\s+\d+/iu;
const ABBREVIATION = /(?<!\p{L})(?:т\.\s?е|т\.\s?д|т\.\s?п|т\.\s?к|т\.\s?ч|e\.g|i\.e|etc|vs|напр|см|др|пр|стр|рис)\./giu;
const SENTENCE_BREAK = /(?<=[.!?…])\s+(?=[\p{Lu}\p{N}«"'(`*])/u;
const HAS_LETTER = /\p{L}/u;

const MAX_SENTENCES = { problem: 2, effect: 2, how: 3 };
/** Two ways named in text make a choice. */
const MIN_WAYS = 2;

/** @type {Record<SectionKey, (label: string) => string>} */
const TOO_LONG = {
  problem: (label) => `«${label}» has more than two sentences`,
  effect: (label) => `«${label}» has more than two sentences`,
  how: (label) => `«${label}» is longer than one sentence per option`,
};

/** @param {string} line */
const isBlank = (line) => line.trim() === '';

/** Text outside code spans without emphasis, strikes and link addresses. @param {string} text */
const withoutEmphasis = (text) =>
  text
    .replace(MARKDOWN_LINK, '$1')
    .replace(STRONG, '$2')
    .replace(STRIKE, '$1')
    .replace(EMPHASIS_STAR, '$1')
    .replace(EMPHASIS_UNDERSCORE, '$1')
    .replace(STRAY_STRONG, '');

/** A line without Markdown: no heading marks, bold, italics, strikes, link addresses or code quotes; code keeps its text. @param {string} line */
export const plainLine = (line) =>
  line
    .replace(MARKDOWN_HEADING, '')
    .replace(BOLD_HEADING_WITH_TEXT, '$2: ')
    .split(CODE_SPAN)
    .map((piece, index) => (index % 2 === 0 ? withoutEmphasis(piece) : piece))
    .join('')
    .trim();

/** @param {string} text */
export const countSentences = (text) =>
  text
    .replace(ABBREVIATION, '')
    .trim()
    .split(SENTENCE_BREAK)
    .filter((piece) => HAS_LETTER.test(piece)).length;

/** The title «N/M — name» of a plain line, or null. @param {string} line */
export const titleOf = (line) => {
  const groups = TITLE.exec(line)?.groups;
  return groups?.name === undefined ? null : { number: Number(groups.number), total: Number(groups.total), name: groups.name };
};

/**
 * The section a plain line opens, with the text after the heading on the same line, or null.
 * @param {string} line @returns {{ key: SectionKey, isGives: boolean, rest: string } | null}
 */
export const sectionHeadingOf = (line) => {
  const groups = PLAIN_HEADING.exec(line)?.groups;
  if (groups?.name === undefined) return null;
  const name = groups.name.trim();
  const key = SECTION_KEYS.find((sectionKey) => SECTION_NAME_OF[sectionKey].test(name));
  return key === undefined ? null : { key, isGives: GIVES_NAME.test(name), rest: (groups.rest ?? '').trim() };
};

/** The text of a review finding's «Task: …» line, or null. @param {string} line */
export const taskLineOf = (line) => TASK_LINE.exec(line)?.groups?.text ?? null;

/** @typedef {{ kind: 'title' } | { kind: 'task' } | { kind: 'section', key: SectionKey }} PresentationMark */

/**
 * What part of a presentation a line of Markdown text is: its title, a finding's task line or a section heading, the
 * same grammar a poll is read by; null for any other line.
 * @param {string} line @returns {PresentationMark | null}
 */
export const presentationMarkOf = (line) => {
  const plain = plainLine(line).replace(LIST_MARK, '');
  if (titleOf(plain) !== null) return { kind: 'title' };
  if (taskLineOf(plain) !== null) return { kind: 'task' };
  const heading = sectionHeadingOf(plain);
  return heading === null ? null : { kind: 'section', key: heading.key };
};

/**
 * What breaks the format in one section, one short phrase each.
 * @param {SectionKey} key @param {string[]} lines the section's lines, blank lines included @param {string} label
 * @returns {string[]}
 */
export const sectionProblemsOf = (key, lines, label) => {
  const paragraphs = lines.reduce((acc, line) => (isBlank(line) ? [...acc, []] : [...acc.slice(0, -1), [...(acc.at(-1) ?? []), line]]), /** @type {string[][]} */ ([[]]));
  const text = lines.filter((line) => !isBlank(line)).join(' ');
  const problems = [
    text === '' ? `«${label}» is empty` : null,
    paragraphs.filter((paragraph) => paragraph.length > 0).length > 1 ? `«${label}» has more than one paragraph` : null,
    lines.some((line) => LIST_ITEM.test(line)) ? `«${label}» has a list` : null,
    countSentences(text) > MAX_SENTENCES[key] ? TOO_LONG[key](label) : null,
    text.includes('?') ? `«${label}» has a question` : null,
    ESTIMATE_IN_TEXT.test(text) ? `«${label}» has an estimate` : null,
    FILE_OR_LINE.test(text) ? `«${label}» names files or lines` : null,
  ];
  return problems.filter((problem) => problem !== null);
};

/** Paragraphs and list items: a recommendation in one finding and an alternative in another are not one choice. @param {string} text */
const chunksOf = (text) =>
  text
    .split(/\r?\n/u)
    .reduce((acc, line) => (isBlank(line) || LIST_ITEM.test(line) ? [...acc, line] : [...acc.slice(0, -1), `${acc.at(-1) ?? ''}\n${line}`]), /** @type {string[]} */ ([]))
    .filter((chunk) => !isBlank(chunk));

/** @param {string} chunk */
const offersAlternative = (chunk) => chunk.replace(ABBREVIATION, '').split(SENTENCE_BREAK).some((sentence) => ALTERNATIVE.test(sentence) && !SETS_ASIDE.test(sentence));

/**
 * Whether the text offers two or more ways to solve something: two option labels ("Вариант А", "Option 2"), or a
 * recommendation next to an alternative.
 * @param {string} text
 */
export const offersOptions = (text) => {
  const plain = text.replace(CODE_BLOCK, '');
  const labels = new Set([...plain.matchAll(OPTION_LABEL)].map((match) => (match.groups?.label ?? match.groups?.ordinal ?? '').toLowerCase()));
  return labels.size >= MIN_WAYS || chunksOf(plain).some((chunk) => RECOMMENDS.test(chunk) && (offersAlternative(chunk) || COUNTED_WAYS.test(chunk)));
};

/**
 * What the answer broke, as a note the agent gets before its next answer; null when nothing. The answer itself is
 * never sent back for it: the owner has already seen it.
 * @param {string} answer @returns {string | null}
 */
export const answerProblemNote = (answer) =>
  offersOptions(answer)
    ? 'Your previous answer offered two or more ways to solve something in text. A choice for the owner is a poll in the SDS format (the order of work rule); one obvious way is said in one or two lines. Keep to this from this answer on; do not rewrite the old answer.'
    : null;
