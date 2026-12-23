/**
 * The owner's presentation format (sds:task-presentation), read from an answer of the agent: a title «N/M — name» and
 * three sections (The problem / Consequences or What it gives / How to do it, in any of the plugin's languages), each one paragraph of one or two sentences, one
 * sentence per option. An answer that offers two or more ways without it, a presentation that breaks it, and a
 * question with options left in text instead of a poll are sent back by the Stop hook. Every check here is built to
 * miss rather than to send back a good answer: a plain explanation or report must pass.
 */

const CODE_BLOCK = /```[\s\S]*?```/gu;
const TITLE = /^\s*(?:#{1,6}\s+)?(?:\*\*|__)?\s*(?:\p{L}+\s+)?(?<number>\d{1,3})\s*\/\s*\d{1,3}\s*[—–\-:·]\s*(?<name>.+?)\s*(?:\*\*|__)?\s*$/u;

/** @typedef {'problem' | 'effect' | 'how'} SectionKey */
/** @type {Record<SectionKey, string>} */
const SECTION_NAMES = {
  problem: 'проблема|the\\s+problem|problem',
  effect: 'последствия|что\\s+да[её]т|наслідки|що\\s+дає|consequences|what\\s+it\\s+gives',
  how: 'как\\s+сделать|як\\s+зробити|how\\s+to\\s+do\\s+it|how\\s+to\\s+do',
};
const SECTION_KEYS = /** @type {SectionKey[]} */ (Object.keys(SECTION_NAMES));
const ALL_SECTION_NAMES = Object.values(SECTION_NAMES).join('|');
/** A section heading: a Markdown heading, a bold name with the text after it, or the name alone on its line. */
const SECTION_HEADING = new RegExp(
  `^\\s*(?:#{1,6}\\s+(?<h>${ALL_SECTION_NAMES})\\s*:?\\s*$|(?<b>\\*\\*|__)\\s*(?<bold>${ALL_SECTION_NAMES})\\s*[.:]?\\s*\\k<b>(?:\\s*\\([^)]*\\))?\\s*[.:]?\\s*(?<rest>.*)$|(?<plain>${ALL_SECTION_NAMES})\\s*(?::\\s*(?<plainRest>.*))?$)`,
  'iu',
);

const LIST_ITEM = /^\s*(?:[-*•]|\d{1,2}[.)]|[АБВГабвгA-Da-d][.)])\s+\S/u;
const LABELED_OPTION = /^\s*(?:[-*•]\s*)?(?:\*\*|__)?\s*(?:(?:вариант|варіант|option)\s*[^\s:.)]{1,3}|[АБВГабвгA-Da-d][.)]|\d{1,2}\))/iu;
/** A label that opens an option ("Вариант А:", "Второй способ —"), not one named in passing ("вариант 1 из прошлого"). */
const OPTION_LABEL =
  /(?<!\p{L})(?:(?:вариант|варіант|option|approach|подход|підхід|способ|спосіб)\s*(?:№\s*)?(?<label>[АБВГДабвгдABCDabcd]|\d{1,2})(?![\p{L}\p{N}])(?=\s*\**\s*[:—–).])|(?<ordinal>перв|втор|трет|перш|друг|first|second|third)\p{L}*\s+(?:вариант|варіант|способ|спосіб|путь|шлях|подход|підхід|option|way|approach)\s*\**\s*[:—–])/giu;
const RECOMMENDS = /(?<!\p{L})(?:рекоменду\p{L}*|советую|раджу|предлагаю|пропоную|recommend\p{L}*|я\s+бы\s+(?:взял|выбрал|сделал)|I'd\s+go)/iu;
/** A sentence that names an alternative only to set it aside: «Альтернатива — dayjs, но незачем». */
const SETS_ASIDE = /(?<!\p{L})(?:но|однако|незачем|не\s+нужн\p{L}*|не\s+подход\p{L}*|не\s+да[её]т|хуже|але|не\s+потрібн\p{L}*|but|lacks|no\s+need|worse)(?!\p{L})|(?<!\p{L})(?:если|якщо|if)\s+[^.!?]*(?:не\s+помож\p{L}*|не\s+допомож\p{L}*|не\s+сработа\p{L}*|doesn't\s+(?:help|work)|does\s+not\s+(?:help|work))/iu;
const COUNTED_WAYS = /(?<!\p{L})(?:два|две|двумя|три|тремя|дві|двома|two|three)\s+(?:пут\p{L}*|способ\p{L}*|вариант\p{L}*|подход\p{L}*|шлях\p{L}*|спос\p{L}*|варіант\p{L}*|options|ways|approaches)(?!\p{L})/iu;
const ALTERNATIVE = /(?<!\p{L})(?:(?<!(?:без|нет|немає|no)\s+)(?:альтернатив\p{L}*|alternative\p{L}*)(?!\s+(?:нет|немає|не\s|is\s+not))|другой\s+(?:вариант|способ|путь)|інший\s+(?:варіант|спосіб|шлях)|ещ[её]\s+(?:один\s+)?вариант|ще\s+(?:один\s+)?варіант|another\s+(?:option|way))(?!\p{L})/iu;
const WHICH_QUESTION = /(?<!\p{L})(?:как(?:ой|ую|ие|им|ое)|котор(?:ый|ую|ое|ые)|як(?:ий|у|е|і|им)|котр(?:ий|у|е|і)|which|что\s+выбира\p{L}*|как\s+лучше|что\s+лучше|що\s+обира\p{L}*|як\s+краще|що\s+краще)(?!\p{L})[^?\n]*\?/iu;
const OR_QUESTION = /(?<!\p{L})(?:или|чи|or)(?!\p{L})[^?\n]*\?/iu;
/** A short question closing the options, like «Берём?»: outside the presentation. */
const CLOSING_QUESTION = /^\s*\S+(?:\s+\S+){0,3}\?\s*$/u;
const WHICH_OPTION = /(?<!\p{L})(?:как(?:ой|ую)|котор(?:ый|ую)|як(?:ий|у)|котр(?:ий|у)|which)\s+(?:из\s+|з\s+)?(?:вариант|варіант|option|подход|підхід|способ|спосіб)/iu;

const ESTIMATE_IN_TEXT = /(?<![\p{L}\p{N}])(?:size|размер|розмір|risk|риск|ризик|оценк\p{L}*|оцінк\p{L}*|estimate)\s*[:—–]/iu;
/** A file or a line of code; a product name like Next.js or Node.js is not a file. */
const FILE_OR_LINE =
  /(?<![\w@./-])(?![A-Z][A-Za-z]*\.js(?![\p{L}\p{N}]))[\w@./-]+\.(?:tsx?|jsx?|mjs|cjs|py|go|rb|java|kt|swift|cs|php|vue|svelte|s?css|html|json|ya?ml|sql|md|prisma|dart)(?![\p{L}\p{N}])|(?<!\p{L})(?:строк[аеиу]|рядок|рядка|line)\s+\d+/iu;
const ABBREVIATION = /(?<!\p{L})(?:т\.\s?е|т\.\s?д|т\.\s?п|т\.\s?к|т\.\s?ч|e\.g|i\.e|etc|vs|напр|см|др|пр|стр|рис)\./giu;
const SENTENCE_BREAK = /(?<=[.!?…])\s+(?=[\p{Lu}\p{N}«"'(`*])/u;
const HAS_LETTER = /\p{L}/u;

const MAX_SENTENCES = { problem: 2, effect: 2, how: 3 };
const TAIL_LINES = 10;
const MIN_OPTIONS = 2;

/** @param {string} text */
const withoutCode = (text) => text.replace(CODE_BLOCK, '');

/** @param {string} line */
const isBlank = (line) => line.trim() === '';

/** @param {string} text */
export const countSentences = (text) =>
  text
    .replace(ABBREVIATION, '')
    .trim()
    .split(SENTENCE_BREAK)
    .filter((piece) => HAS_LETTER.test(piece)).length;

/** @param {string} line @returns {SectionKey | null} */
const sectionOf = (line) => {
  const groups = SECTION_HEADING.exec(line)?.groups;
  if (groups === undefined) return null;
  const name = groups.h ?? groups.bold ?? groups.plain ?? '';
  return SECTION_KEYS.find((key) => new RegExp(`^(?:${SECTION_NAMES[key]})$`, 'iu').test(name.trim())) ?? null;
};

/** @param {string} line */
const restOfHeading = (line) => {
  const groups = SECTION_HEADING.exec(line)?.groups;
  return groups?.rest ?? groups?.plainRest ?? '';
};

/** @param {string[]} lines */
const paragraphsOf = (lines) =>
  lines
    .reduce((acc, line) => (isBlank(line) ? [...acc, []] : [...acc.slice(0, -1), [...(acc.at(-1) ?? []), line]]), /** @type {string[][]} */ ([[]]))
    .filter((paragraph) => paragraph.length > 0);

/**
 * @typedef {{ task: string, number: number, sections: Partial<Record<SectionKey, string[]>> }} Presentation
 */

/**
 * Every presentation in the text: a title line and the sections after it, each section's lines up to the next heading.
 * @param {string} text @returns {Presentation[]}
 */
export const readPresentations = (text) =>
  withoutCode(text)
    .split(/\r?\n/u)
    .reduce(
      (acc, line) => {
        const title = TITLE.exec(line)?.groups;
        if (title?.name !== undefined) {
          const presentation = { task: title.name.replace(/[*_]/gu, '').trim(), number: Number(title.number), sections: {} };
          return { list: [...acc.list, presentation], current: null };
        }
        const presentation = acc.list.at(-1);
        if (presentation === undefined) return acc;
        const key = sectionOf(line);
        if (key !== null) {
          const rest = restOfHeading(line);
          presentation.sections[key] = rest.trim() === '' ? [] : [rest];
          return { ...acc, current: key };
        }
        if (acc.current !== null) presentation.sections[acc.current]?.push(line);
        return acc;
      },
      /** @type {{ list: Presentation[], current: SectionKey | null }} */ ({ list: [], current: null }),
    ).list;

/** @param {Presentation} presentation */
const isFull = (presentation) => SECTION_KEYS.every((key) => presentation.sections[key] !== undefined);

/** A full presentation in the text, or null. @param {string} text */
export const fullPresentationOf = (text) => readPresentations(text).filter(isFull).at(-1) ?? null;

/** Every task fully presented in the text, in order: «1/3», «2/3», «3/3» of one answer. @param {string} text */
export const presentedTasksOf = (text) => readPresentations(text).filter(isFull).map(({ task, number }) => ({ number, name: task }));

/**
 * The lines of a section. "Как сделать" ends with its first paragraph: what follows a blank line (the question «Берём?»)
 * is outside the presentation, unless it is a list, which belongs to the options.
 * @param {Presentation} presentation @param {SectionKey} key
 */
const sectionText = (presentation, key) => {
  const lines = presentation.sections[key] ?? [];
  if (key !== 'how') return lines;
  const paragraphs = paragraphsOf(lines);
  const [paragraph = [], second = []] = paragraphs;
  const first = paragraph.length > 1 && CLOSING_QUESTION.test(paragraph.at(-1) ?? '') ? paragraph.slice(0, -1) : paragraph;
  return LIST_ITEM.test(second[0] ?? '') ? [...first, '', ...second] : first;
};

/**
 * What breaks the format in one presentation, one short phrase each, with the section names of the plugin's language.
 * @param {Presentation} presentation @param {import('./language.mjs').Terms} terms @returns {string[]}
 */
export const formatProblemsOf = (presentation, terms) =>
  SECTION_KEYS.flatMap((key) => {
    const lines = sectionText(presentation, key);
    const label = { problem: terms.problem, effect: terms.consequences, how: terms.how }[key];
    const text = lines.filter((line) => !isBlank(line)).join(' ');
    const problems = [
      paragraphsOf(lines).length > 1 ? `«${label}» has more than one paragraph` : null,
      lines.some((line) => LIST_ITEM.test(line)) ? `«${label}» has a list` : null,
      countSentences(text) > MAX_SENTENCES[key]
        ? key === 'how'
          ? `«${label}» is longer than one sentence per option`
          : `«${label}» has more than two sentences`
        : null,
      text.includes('?') ? `«${label}» has a question` : null,
      ESTIMATE_IN_TEXT.test(text) ? `«${label}» has an estimate` : null,
      FILE_OR_LINE.test(text) ? `«${label}» names files or lines` : null,
    ];
    return problems.filter((problem) => problem !== null);
  });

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
  const plain = withoutCode(text);
  const labels = new Set([...plain.matchAll(OPTION_LABEL)].map((match) => (match.groups?.label ?? match.groups?.ordinal ?? '').toLowerCase()));
  return labels.size >= MIN_OPTIONS || chunksOf(plain).some((chunk) => RECOMMENDS.test(chunk) && (offersAlternative(chunk) || COUNTED_WAYS.test(chunk)));
};

/**
 * Whether the text ends with a question whose options are written out in it, which should have been a poll: a
 * choice question ("какой", "или") followed by a list of two or more items, "какой" after such a list, two labelled
 * options ("Вариант А", "Б)") next to any question, or "какой вариант". A yes-or-no question after a list
 * ("Исправить?") and "A или B?" after a report pass.
 * @param {string} text
 */
export const endsWithTextPoll = (text) => {
  const lines = withoutCode(text)
    .split(/\r?\n/u)
    .filter((line) => !isBlank(line))
    .slice(-TAIL_LINES);
  const questionIndex = lines.findLastIndex((line) => line.includes('?'));
  if (questionIndex === -1) return false;
  const after = lines.slice(questionIndex + 1);
  if (!after.every((line) => LIST_ITEM.test(line) || LABELED_OPTION.test(line))) return false;
  const question = lines[questionIndex] ?? '';
  if (WHICH_OPTION.test(question)) return true;
  const before = lines.slice(0, questionIndex).reverse();
  const firstProse = before.findIndex((line) => !LIST_ITEM.test(line) && !LABELED_OPTION.test(line));
  const listBefore = firstProse === -1 ? before : before.slice(0, firstProse);
  const labelled = [...after, ...listBefore].filter((line) => LABELED_OPTION.test(line)).length;
  const isChoice = WHICH_QUESTION.test(question) || OR_QUESTION.test(question);
  return (after.length >= MIN_OPTIONS && isChoice) || (listBefore.length >= MIN_OPTIONS && WHICH_QUESTION.test(question)) || labelled >= MIN_OPTIONS;
};

/** The format, in the words of the plugin's language. @param {import('./language.mjs').Terms} terms */
const formatOf = (terms) =>
  `the format of sds:task-presentation: a title «N/M — name», then the sections ${terms.problem} / ${terms.consequences} (${terms.gives} for a feature) / ${terms.how}, each one paragraph of one or two sentences; in «${terms.how}» one sentence per option, the recommended one first; no lists, questions, estimate, files or lines inside`;

/**
 * What the answer broke, as a note the agent gets before its next answer; null when it keeps to the format. The answer
 * itself is never sent back: the owner has already seen it.
 * @param {string} answer @param {import('./language.mjs').Terms} terms @returns {string | null}
 */
export const answerProblemNote = (answer, terms) => {
  const presentations = readPresentations(answer).filter(isFull);
  const formatProblems = presentations.flatMap((presentation) => formatProblemsOf(presentation, terms));
  const notes = [
    presentations.length === 0 && offersOptions(answer)
      ? `offered two or more ways to solve something without the full presentation; such an answer uses ${formatOf(terms)}, and one obvious way is said in one or two lines`
      : null,
    formatProblems.length > 0 ? `broke the presentation format (${[...new Set(formatProblems)].join('; ')}); keep to ${formatOf(terms)}` : null,
    endsWithTextPoll(answer)
      ? `ended with a question whose options were written in the text; such a question is a poll (AskUserQuestion, one question per call), a yes-or-no question stays in plain text, and right after a presentation the only question is «${terms.takeQuestion}»`
      : null,
  ].filter((note) => note !== null);
  return notes.length === 0 ? null : `Your previous answer ${notes.join('; it also ')}. Keep to this from this answer on; do not rewrite the old answer.`;
};
