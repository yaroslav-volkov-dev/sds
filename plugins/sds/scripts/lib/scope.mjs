import fs from 'node:fs';

/**
 * Task scope: when the owner asks to analyse, present or estimate a task, the agent checks the whole work itself and
 * records it in the task's task.md, and the chat gets only the conclusion. A forgotten part makes the estimate wrong
 * (two hours that turn into ten); a long list in the chat changes nothing, nobody reads it.
 */

const TASK_ANALYSIS_WORDS =
  /оцени(?:те)?(?!\p{L})|оціни(?:ть)?(?!\p{L})|оцінь(?!\p{L})|(?:дай|дайте|сделай|сделайте|нужна|нужен|нужно|зроби|зробіть|потрібна|потрібен|треба)\s+(?:\p{L}+\s+)?(?:оценк|оцінк|эстимейт|естімейт|estimate)|estimate\s+(?:it|this|the)(?!\p{L})|give\s+(?:me\s+)?an\s+estimate|скільки\s+(?:часу|годин|займ|буде|потягне)|сколько\s+(?:времени|часов|займ|будет|потянет)|за\s+скільки|за\s+сколько|потягне|потянет|how\s+long|аналіз|анализ|проаналіз|проанализ|розбери|разбери|презентуй|презентац|берем\s+в\s+работу|беремо\s+в\s+роботу|що\s+треба\s+зробити|что\s+надо\s+сделать|что\s+нужно\s+сделать|trello\.com\/c\/|atlassian\.net\/browse\//iu;
const DETAIL_WORDS = /подробн|детальн|детально|повн\p{L}*\s+звіт|полн\p{L}*\s+отч[её]т|in\s+detail|full\s+report/iu;
const DURATION = /\d+(?:[.,]\d+)?(?:\s*[-–]\s*\d+(?:[.,]\d+)?)?\s*(?:год\p{L}*|час\p{L}*|hours?|hrs?|h|дн\p{L}*|день|days?)(?![\p{L}\p{N}])/iu;
const TASK_FILE_WRITE = /sds\.mjs["']?\s+(?:write|append|edit)\b[^\n]*task\.md/u;
const MAX_ANSWER_CHARS = 900;

export const SCOPE_RULE = [
  'Analysing, presenting or estimating a task (sds:rules): before any estimate, check its whole scope yourself: every item of the card and the design (screens, states, texts); where each piece of data comes from and what is missing (API, backend, admin); what must change with it (other repositories and copies of screens, translations, docs, tests the project writes, migrations, settings); what is needed from others (product answers, backend work, access); what you could not check.',
  "Record it in the task's task.md in SDS (what it covers and what not) and its open questions in open-questions.md, with the plugin's commands. A part found later that the estimate missed is the failure to avoid.",
  `The chat gets only the conclusion, within ${MAX_ANSWER_CHARS} characters unless the owner asks for details: the estimate, one or two sentences on what the work is made of, anything beyond the obvious code change in one line; what needs the owner's decision is asked afterwards, one poll each. No list of what you checked: it is in SDS.`,
  'Write task.md before you give the estimate: the answer the owner sees is final: it is not sent back for its scope.',
].join(' ');

/** @param {string} prompt */
export const isTaskAnalysis = (prompt) => TASK_ANALYSIS_WORDS.test(prompt);

/** @param {unknown} content */
const textOf = (content) => {
  if (typeof content === 'string') return content;
  if (!Array.isArray(content)) return '';
  return content.filter((block) => block?.type === 'text').map((block) => block.text).join('\n');
};

/** @param {unknown} content */
const commandsOf = (content) =>
  Array.isArray(content)
    ? content.filter((block) => block?.type === 'tool_use' && typeof block.input?.command === 'string').map((block) => block.input.command)
    : [];

/** @param {any} entry */
const isRealUserPrompt = (entry) => {
  if (entry?.type !== 'user' || entry.isMeta) return false;
  const content = entry.message?.content;
  const hasToolResult = Array.isArray(content) && content.some((block) => block?.type === 'tool_result');
  const text = textOf(content).trim();
  return !hasToolResult && text.length > 0 && !text.startsWith('<');
};

/**
 * The owner's last message, the agent's text after it, and the shell commands it ran.
 * @param {string} transcriptPath
 */
export const readLastTurn = (transcriptPath) =>
  fs
    .readFileSync(transcriptPath, 'utf8')
    .split('\n')
    .reduce(
      (turn, line) => {
        if (line.trim() === '') return turn;
        let entry;
        try {
          entry = JSON.parse(line);
        } catch {
          return turn;
        }
        if (isRealUserPrompt(entry)) return { prompt: textOf(entry.message.content), texts: [], commands: [] };
        if (entry?.type !== 'assistant') return turn;
        const text = textOf(entry.message?.content);
        return {
          ...turn,
          texts: text === '' ? turn.texts : [...turn.texts, text],
          commands: [...turn.commands, ...commandsOf(entry.message?.content)],
        };
      },
      /** @type {{ prompt: string, texts: string[], commands: string[] }} */ ({ prompt: '', texts: [], commands: [] }),
    );

/**
 * What an answer to a task analysis broke, for the log: an estimate with no task.md written in this turn, or an answer
 * too long for the owner to read. Null when nothing. Never a reason to send the answer back: the owner has already seen
 * it, and a rewrite only shows them the same answer twice.
 * @param {{ prompt: string, answer: string, commands: string[] }} turn
 * @returns {'estimate-without-task-md' | 'too-long' | null}
 */
export const findScopeProblem = ({ prompt, answer, commands }) => {
  if (!isTaskAnalysis(prompt)) return null;
  const givesEstimate = DURATION.test(answer);
  const recordedScope = commands.some((command) => TASK_FILE_WRITE.test(command));
  if (givesEstimate && !recordedScope) return 'estimate-without-task-md';
  const isTooLong = answer.length > MAX_ANSWER_CHARS && !DETAIL_WORDS.test(prompt);
  return isTooLong ? 'too-long' : null;
};
