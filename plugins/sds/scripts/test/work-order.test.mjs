import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { afterEach, beforeEach, describe, test } from 'node:test';
import { spawn } from 'node:child_process';
import { text } from 'node:stream/consumers';
import { fileURLToPath } from 'node:url';
import { writesCode } from '../lib/code-write-check.mjs';
import { runDisplay } from '../lib/display-hook.mjs';
import { hiddenPartsOf, newDisplayState, readBatch } from '../lib/hidden-text.mjs';
import { TERMS } from '../lib/language.mjs';
import { checkPoll } from '../lib/poll.mjs';
import { answerProblemNote, countSentences, offersOptions } from '../lib/presentation.mjs';
import { canAskStart, estimateOf, stateAfterAgent, stateAfterAnswer, stateAfterPresentation } from '../lib/work-order.mjs';
import { createRepo, createSandbox, firstCommitsOf, projectEntry, runSds, sdsDirFor, writeRegistry } from './helpers.mjs';

const DISPLAY_SCRIPT = fileURLToPath(new URL('../display.mjs', import.meta.url));

const PRESENTATION = `**2/5 — Копирование только своего брокера**

**Проблема**
Кнопка «Копировать» на странице «Брокеры» копирует чужие сделки, потому что сервер не сверяет владельца. Проверки нет ни в приложении, ни в API.

**Последствия**
Любой пользователь может скопировать сделки чужого брокера и увидеть его закрытые позиции.

**Как сделать**
Рекомендую сверять владельца на сервере перед копированием. Проще спрятать кнопку в приложении, но запрос через API всё равно пройдёт. Узкий вариант — запретить копирование только закрытым брокерам.

Берём?`;

const FINDING = `3/4 — Человеку с полом «Інше» пишем, что он женщина

Задача: в окне «Базовий обмін речовин» теперь виден расчёт самого человека; ревью проверяло эту доработку.

Проблема
Это внесли мы: для пола «Інше» сервер считает по женской формуле и пишет «Стать: жінка».

Последствия
Человек, который выбрал в профиле «Інше», при каждом открытии окна видит, что приложение назвало его женщиной.

Как сделать
Советую писать таким людям «Стать: інше (розрахунок за формулою для жінок)», остальным ничего не меняется.

Что делаем?`;

const QUESTION = `Проблема
Сверять владельца можно для всех пользователей или только для обычных, без администраторов.

Последствия
Если не сверять у администраторов, они по-прежнему смогут копировать любых брокеров.

Как сделать
Рекомендую сверять у всех.

Сверять и у администраторов?`;

/** The fish-can-fly answer of 2026-12-21: options in free form, several sentences each. */
const FREE_FORM = `По задаче с копированием есть два пути. Вариант А: сверять владельца на сервере перед копированием; это надёжно, закрывает и приложение, и API, но нужна правка в бэкенде. Вариант Б: спрятать кнопку в приложении; это быстро, но запрос через API всё равно пройдёт.`;

/** @param {string} question @param {string[]} labels */
const ask = (question, labels) => ({ question, header: 'Q', multiSelect: false, options: labels.map((label) => ({ label, description: `${label}: что меняется` })) });

/** @param {string} question @param {string[]} [labels] */
const pollOf = (question, labels = ['Сервер', 'Кнопка']) => checkPoll({ questions: [ask(question, labels)] }, TERMS.ru, null);

/** @param {ReturnType<typeof checkPoll>} check */
const problemsOf = (check) => (check.shown ? [] : check.problems).join('; ');

/** @param {ReturnType<typeof checkPoll>} check */
const labelsOf = (check) => (check.shown ? check.question.options.map((option) => option.label) : []);

describe('the poll the owner sees', () => {
  test('a task presentation is rebuilt in plain text, headings on their own lines, with the plugin\'s buttons', () => {
    const check = pollOf(PRESENTATION, ['Да', 'Нет']);
    assert.ok(check.shown);
    assert.equal(check.kind, 'task');
    assert.equal(check.task, 'Копирование только своего брокера');
    assert.equal(check.question.header, '2/5');
    assert.doesNotMatch(check.question.question, /\*\*/u);
    assert.match(check.question.question, /^2\/5 — Копирование только своего брокера\n\nПроблема\nКнопка/u);
    assert.match(check.question.question, /\n\nБерём\?$/u);
    assert.deepEqual(labelsOf(check), ['Берём', 'Не берём']);
    assert.equal(pollOf(PRESENTATION.replace('Берём?', 'Берем?')).shown, true);
  });

  test('a heading on one line with its text, a Markdown heading and the other languages are read', () => {
    const variants = [
      PRESENTATION.replace('**Проблема**\nКнопка', '**Проблема.** Кнопка'),
      PRESENTATION.replace('**Последствия**\n', '### Последствия\n'),
      PRESENTATION.replace('**Проблема**', 'Проблема:').replace('**Последствия**', '**Що дає**').replace('**Как сделать**', '**Як зробити**'),
      PRESENTATION.replace('**Проблема**', 'The problem').replace('**Последствия**', 'Consequences').replace('**Как сделать**', 'How to do it').replace('Берём?', 'Take it?'),
      PRESENTATION.replace('**Последствия**', 'Что дает'),
    ];
    assert.deepEqual(variants.map((text) => problemsOf(pollOf(text))), variants.map(() => ''));
    const inline = pollOf(variants[0] ?? '');
    assert.ok(inline.shown);
    assert.match(inline.question.question, /\nПроблема\nКнопка «Копировать»/u);
  });

  test('Markdown is taken out of the text, code keeps its own', () => {
    const marked = PRESENTATION.replace('потому что сервер не сверяет владельца.', 'потому что *сервер* не _сверяет_ ~~никого~~ [владельца](https://x.dev) и `__init__`.');
    const check = pollOf(marked);
    assert.ok(check.shown);
    assert.match(check.question.question, /потому что сервер не сверяет никого владельца и __init__\./u);
  });

  test('a poll that breaks the format is kept from the owner, with the reason', () => {
    /** @param {string} from @param {string} to */
    const changed = (from, to) => PRESENTATION.replace(from, to);
    const cases = [
      [changed('ни в приложении, ни в API.', 'ни в приложении, ни в API. Это давняя история. И ещё одна фраза.'), /«Проблема» has more than two sentences/u],
      [changed('Узкий вариант — запретить копирование только закрытым брокерам.', 'Узкий вариант — запретить копирование только закрытым брокерам. Это займёт меньше. Или вообще ничего не делать.'), /one sentence per option/u],
      [changed('Рекомендую сверять', '- Рекомендую сверять'), /has a list/u],
      [changed('закрытые позиции.', 'закрытые позиции, верно?'), /«Последствия» has a question/u],
      [changed('закрытые позиции.', 'закрытые позиции. Оценка: 3 часа.'), /«Последствия» has an estimate/u],
      [changed('не сверяет владельца.', 'не сверяет владельца в `src/copy.ts`.'), /names files or lines/u],
      [changed('**Последствия**\nЛюбой', '**Последствия**\nПервый абзац.\n\nЛюбой'), /more than one paragraph/u],
      [changed('**Проблема**\n', 'Где это: страница «Брокеры».\n\n**Проблема**\n'), /text outside the sections/u],
      [changed('**Последствия**\nЛюбой пользователь может скопировать сделки чужого брокера и увидеть его закрытые позиции.\n\n', ''), /the sections must be/u],
      [changed('\n\nБерём?', ''), /no question as the last line/u],
      [changed('Берём?', 'Ну что?'), /the last line of a presentation is «Берём\?»/u],
      [changed('**Как сделать**', '**Проблема**'), /«Проблема» comes twice/u],
    ];
    assert.deepEqual(
      cases.filter(([text, reason]) => !(/** @type {RegExp} */ (reason).test(problemsOf(pollOf(String(text)))))).map(([, reason]) => String(reason)),
      [],
    );
    assert.match(problemsOf(checkPoll({ questions: [ask(QUESTION, ['А', 'Б']), ask(QUESTION, ['А', 'Б'])] }, TERMS.ru, null)), /one question per AskUserQuestion/u);
    assert.equal(countSentences('Это т. е. одна фраза, см. выше, и т.д. до конца.'), 1);
  });

  test('a review finding needs its task line and a fix; «Оставить как есть» stays last in the plugin\'s words', () => {
    const check = pollOf(FINDING, ['Исправить подпись', 'Оставить как есть']);
    assert.ok(check.shown);
    assert.equal(check.kind, 'finding');
    assert.match(check.question.question, /^3\/4 — .*\n\nЗадача: в окне/u);
    assert.deepEqual(labelsOf(check), ['Исправить подпись', 'Оставить как есть']);
    assert.equal(check.question.options.at(-1)?.description, TERMS.ru.leaveDescription);
    assert.match(problemsOf(pollOf(FINDING.replace(/Задача: .*\n\n/u, ''), ['Исправить', 'Оставить как есть'])), /no «Задача:» line/u);
    assert.match(problemsOf(pollOf(FINDING, ['Оставить как есть', 'Не трогать'])), /no option that fixes the finding/u);
    assert.match(problemsOf(pollOf(FINDING, ['А', 'Б', 'В', 'Г'])), /more than 3 solutions/u);
    assert.deepEqual(labelsOf(pollOf(FINDING, ['Исправить', 'Не трогать'])), ['Исправить', 'Оставить как есть']);
    assert.deepEqual(labelsOf(pollOf(FINDING, ['А', 'Б', 'В', 'Оставляем как есть'])), ['А', 'Б', 'В', 'Оставить как есть']);
  });

  test('any other question needs the three sections and the question as its last line', () => {
    const check = pollOf(QUESTION, ['У всех', 'Только у пользователей']);
    assert.ok(check.shown);
    assert.equal(check.kind, 'question');
    assert.match(check.question.question, /\n\nСверять и у администраторов\?$/u);
    assert.match(problemsOf(pollOf('Добавляем эту строку?', ['Да', 'Нет'])), /the sections must be/u);
    assert.match(problemsOf(pollOf('Какой порт?', ['3000', '5173'])), /the sections must be/u);
    assert.match(problemsOf(pollOf(QUESTION, ['Одна'])), /fewer than 2 options/u);
  });

  test('the start poll is the one line «Начинать?», in any language, with the plugin\'s buttons; other questions are not the start', () => {
    const starts = ['Начинать?', '**Начинать?**', 'Start?', 'Починати?', '«Копирование» — Начинать?'];
    assert.deepEqual(starts.map((question) => pollOf(question, ['Да', 'Нет'])).map((check) => (check.shown ? check.kind : problemsOf(check))), starts.map(() => 'start'));
    const start = pollOf('Start?');
    assert.ok(start.shown);
    assert.equal(start.question.question, 'Начинать?');
    assert.deepEqual(labelsOf(start), ['Начинать', 'Не начинать']);
    const named = checkPoll({ questions: [ask('Начинать?', ['Да', 'Нет'])] }, TERMS.ru, 'Копирование');
    assert.ok(named.shown);
    assert.equal(named.question.question, '«Копирование» — Начинать?');
    const others = ['Сделать коммит?', 'Делаем эту правку в README?', 'Start with the tests?', 'Начинать фазу 2?', 'Начинать с тестов или с кода?'];
    assert.deepEqual(others.map((question) => pollOf(question).shown), others.map(() => false));
  });
});

/** @param {string} text @param {number} [batchLines] the message shown in batches of this many lines */
const shownOf = (text, batchLines = 1) => {
  const lines = text.match(/[^\n]*\n|[^\n]+$/gu) ?? [];
  const batches = lines.reduce((acc, line, index) => (index % batchLines === 0 ? [...acc, line] : [...acc.slice(0, -1), `${acc.at(-1) ?? ''}${line}`]), /** @type {string[]} */ ([]));
  return batches.reduce(
    (acc, delta, index) => {
      const read = readBatch(acc.state, delta, index === batches.length - 1);
      return { state: read.state, shown: acc.shown + read.shown };
    },
    { state: newDisplayState('m1'), shown: '' },
  ).shown;
};

describe('text the owner does not see', () => {
  test('a paragraph with a question is hidden whole, the rest is shown in its place', () => {
    const text = 'Проверил: тесты проходят.\n\nНашёл причину. Добавляем эту строку?\nЭто одна правка.\n\nДальше смотрю логи.';
    assert.deepEqual([1, 2, 5].map((size) => shownOf(text, size)), [1, 2, 5].map(() => 'Проверил: тесты проходят.\n\nДальше смотрю логи.'));
    assert.deepEqual(hiddenPartsOf(text), { question: true, presentation: false });
  });

  test('a presentation is hidden from its title, its task line or its first section to the end of the message', () => {
    const text = `Вот задача.\n\n${PRESENTATION}`;
    assert.equal(shownOf(text), 'Вот задача.\n\n');
    assert.deepEqual(hiddenPartsOf(text), { question: false, presentation: true });
    assert.equal(shownOf('Разобрал.\n\n**Проблема.** Сервер не сверяет владельца.\n\n**Как сделать** проверка.'), 'Разобрал.\n\n');
    const plain = 'Находка.\n\nПроблема: сервер не сверяет владельца.\n\nПоследствия: чужой видит сделки.';
    assert.equal(shownOf(plain), 'Находка.\n\n');
    assert.deepEqual(hiddenPartsOf('Нашёл.\n\n1. Проблема: сервер.\n2. Как сделать: проверка.'), { question: false, presentation: true });
    assert.equal(shownOf(`Итог.\n\n${FINDING.replace('\n\nЧто делаем?', '')}`, 3), 'Итог.\n\n');
  });

  test('a line that only looks like a title or one heading is shown at the end of the message', () => {
    const report = 'Прогнал тесты.\n\nТесты 12/12 — прошли.\n\nФаза 2/4 — готова.';
    assert.equal(shownOf(report), report);
    const heading = '## Проблема\n\nТесты падали из-за часового пояса.\n\nПочинил.';
    assert.equal(shownOf(heading, 2), heading);
    assert.deepEqual(hiddenPartsOf(heading), { question: false, presentation: false });
  });

  test('code, inline code and links do not count, and a plain answer is shown as it is', () => {
    const text = 'Готово.\n\n```\nconst a = b ? c : d;\n\nwhat?\n```\nСсылка https://x.dev/a?b=1 и `a?.b` работают.';
    assert.equal(shownOf(text), text);
    assert.deepEqual(hiddenPartsOf(text), { question: false, presentation: false });
    assert.equal(shownOf('Проблема в том, что сервер не сверяет владельца.'), 'Проблема в том, что сервер не сверяет владельца.');
  });

  test('a fence is closed only by its own kind: what follows the code is read again', () => {
    const nested = 'Пример:\n\n````md\n```\nвнутри?\n```\n````\n\nДеплоить?';
    assert.equal(shownOf(nested), 'Пример:\n\n````md\n```\nвнутри?\n```\n````\n\n');
    const tilde = '~~~\n```\nа?\n~~~\n\nИтог?';
    assert.equal(shownOf(tilde), '~~~\n```\nа?\n~~~\n\n');
  });
});

describe('options offered in text', () => {
  test('two or more ways in text get a note for the next answer', () => {
    assert.equal(offersOptions(FREE_FORM), true);
    assert.match(answerProblemNote(FREE_FORM) ?? '', /offered two or more ways/u);
    assert.equal(offersOptions('Рекомендую сверять на сервере. Альтернатива — спрятать кнопку.'), true);
    assert.equal(offersOptions('Option 1: the server check.\nOption 2: hide the button.'), true);
    assert.equal(offersOptions('Есть два пути. Я бы взял проверку на сервере.'), true);
  });

  test('alternatives set aside, labels named in passing, plain answers and code pass', () => {
    const plain = [
      'Рекомендую date-fns: она легче. Альтернатива — dayjs, но незачем тащить вторую библиотеку.',
      'I recommend React Query; an alternative would be SWR, but it lacks mutations.',
      'Вариант 1 из прошлого обсуждения уже реализован, вариант 2 не понадобился.',
      'Функция принимает option A и option B, обе проверены.',
      'Готово, тесты проходят.',
      'Рекомендую потом обновить README, альтернатив нет.',
      '```\nВариант А\nВариант Б\n```\nЭто пример из логов.',
    ];
    assert.deepEqual(plain.map(answerProblemNote), plain.map(() => null));
  });
});

describe('the stage of work', () => {
  const taskPoll = /** @type {const} */ ({ kind: 'task', question: 'q', task: 'X' });
  const startPoll = /** @type {const} */ ({ kind: 'start', question: 'q', task: null });

  test('only the plugin\'s buttons move it: «Берём» takes, «Не берём» brings back what was put aside, «Начинать» starts', () => {
    const taken = /** @type {const} */ ({ stage: 'taken', task: 'W', previous: null });
    const presented = stateAfterPresentation(taken, 'X');
    assert.deepEqual(presented, { stage: 'presented', task: 'X', previous: taken });
    assert.deepEqual(stateAfterPresentation(presented, 'Y').previous, taken);
    assert.deepEqual(stateAfterAnswer(presented, taskPoll, 'Берём'), { stage: 'taken', task: 'X', previous: null });
    assert.deepEqual(stateAfterAnswer(presented, taskPoll, 'Не берём'), taken);
    assert.deepEqual(stateAfterAnswer(stateAfterPresentation(null, 'X'), taskPoll, 'Skip it'), null);
    assert.deepEqual(stateAfterAnswer(presented, taskPoll, 'Да'), presented);
  });

  test('«Начинать» starts only an estimated task, or work with no task on the table', () => {
    const estimated = /** @type {const} */ ({ stage: 'estimated', task: 'X', previous: null });
    assert.deepEqual(stateAfterAnswer(estimated, startPoll, 'Начинать'), { stage: 'started', task: 'X', previous: null });
    assert.deepEqual(stateAfterAnswer(null, startPoll, 'Start'), { stage: 'started', task: null, previous: null });
    const taken = /** @type {const} */ ({ stage: 'taken', task: 'X', previous: null });
    assert.deepEqual(stateAfterAnswer(taken, startPoll, 'Начинать'), taken);
    assert.equal(canAskStart(taken), false);
    assert.equal(canAskStart(estimated), true);
  });

  test('an estimate waits for «Начинать», Small · Safe goes on at once, a report after the start does not hold it back', () => {
    const medium = estimateOf('Size: Medium · Risk: Sensitive');
    const small = estimateOf('**Размер:** Small · **Риск:** Safe');
    const taken = /** @type {const} */ ({ stage: 'taken', task: 'Y', previous: null });
    const started = /** @type {const} */ ({ stage: 'started', task: 'Y', previous: null });
    assert.deepEqual(stateAfterAgent(taken, { estimate: medium, isNewEstimate: false }), { stage: 'estimated', task: 'Y', previous: null });
    assert.deepEqual(stateAfterAgent(null, { estimate: medium, isNewEstimate: false }), { stage: 'estimated', task: null, previous: null });
    assert.deepEqual(stateAfterAgent(started, { estimate: medium, isNewEstimate: false }), started);
    assert.deepEqual(stateAfterAgent(started, { estimate: medium, isNewEstimate: true }), { stage: 'estimated', task: 'Y', previous: null });
    assert.deepEqual(stateAfterAgent(taken, { estimate: small, isNewEstimate: false }), { stage: 'started', task: 'Y', previous: null });
    assert.equal(stateAfterAgent(null, { estimate: small, isNewEstimate: false }), null);
    assert.equal(stateAfterAgent(null, { estimate: null, isNewEstimate: false }), null);
  });

  test('an estimate is a size and a risk together, in any of the owner languages', () => {
    assert.deepEqual(estimateOf('**Size:** Medium · **Risk:** Safe — one screen'), { size: 'medium', risk: 'safe' });
    assert.deepEqual(estimateOf('Размер: Large · Риск: Sensitive'), { size: 'large', risk: 'sensitive' });
    assert.deepEqual(estimateOf('Size — Medium, Risk — Safe'), { size: 'medium', risk: 'safe' });
    assert.equal(estimateOf('Size: Medium'), null);
  });
});

/** @type {import('./helpers.mjs').Sandbox} */
let sandbox;
/** @type {string} */
let repo;

const SESSION = 'session-1';

beforeEach(() => {
  sandbox = createSandbox();
  repo = createRepo(path.join(sandbox.workRoot, 'app'));
  writeRegistry(sandbox, { projects: { demo: projectEntry({ firstCommits: firstCommitsOf(repo) }) } });
  fs.mkdirSync(sdsDirFor(sandbox, 'demo'), { recursive: true });
});

afterEach(() => {
  sandbox.dispose();
});

/** @param {Array<{ role: 'user' | 'assistant', text: string }>} entries */
const writeTranscript = (entries) => {
  const transcriptPath = path.join(sandbox.root, 'main.jsonl');
  const lines = entries.map(({ role, text }) =>
    role === 'user' ? { type: 'user', message: { role, content: text } } : { type: 'assistant', message: { role, content: [{ type: 'text', text }] } },
  );
  fs.writeFileSync(transcriptPath, lines.map((line) => JSON.stringify(line)).join('\n'));
  return transcriptPath;
};

/**
 * The agent stops after its messages of the turn; the last one is its answer.
 * @param {string} prompt @param {string | string[]} answers @param {Record<string, unknown>} [extra] @param {string} [cwd]
 */
const stop = (prompt, answers, extra = {}, cwd = repo) => {
  const texts = Array.isArray(answers) ? answers : [answers];
  const transcript = writeTranscript([{ role: 'user', text: prompt }, ...texts.map((text) => ({ role: /** @type {const} */ ('assistant'), text }))]);
  const output = runSds({
    sandbox,
    args: ['stop'],
    stdin: JSON.stringify({ session_id: SESSION, cwd, transcript_path: transcript, last_assistant_message: texts.at(-1), ...extra }),
  }).stdout.trim();
  return output === '' ? null : JSON.parse(output);
};

/** @param {string} prompt @param {string} [cwd] */
const ownerSays = (prompt, cwd = repo) =>
  runSds({ sandbox, args: ['prompt-context'], stdin: JSON.stringify({ session_id: SESSION, cwd, prompt, hook_event_name: 'UserPromptSubmit' }) }).stdout.trim();

/** @param {string} toolName @param {Record<string, unknown>} toolInput @param {string} [cwd] */
const preToolUseOutput = (toolName, toolInput, cwd = repo) => {
  const output = runSds({ sandbox, args: ['pre-tool-use'], stdin: JSON.stringify({ session_id: SESSION, cwd, tool_name: toolName, tool_input: toolInput }) }).stdout.trim();
  return output === '' ? null : JSON.parse(output);
};

/** @param {string} toolName @param {Record<string, unknown>} toolInput @param {string} [cwd] */
const preToolUse = (toolName, toolInput, cwd = repo) => preToolUseOutput(toolName, toolInput, cwd)?.hookSpecificOutput ?? null;

/** The owner answers a poll as it was shown. @param {Record<string, unknown> | undefined} shownInput @param {string} label @param {string} [cwd] */
const ownerPresses = (shownInput, label, cwd = repo) => {
  const [question] = /** @type {Array<{ question: string }>} */ (shownInput?.questions ?? []);
  const response = { questions: shownInput?.questions, answers: { [question?.question ?? '']: label } };
  runSds({ sandbox, args: ['post-tool-use'], stdin: JSON.stringify({ session_id: SESSION, cwd, tool_name: 'AskUserQuestion', tool_input: response, tool_response: response }) });
};

/** @param {string} question @param {string[]} labels @param {string} [cwd] */
const poll = (question, labels, cwd = repo) => preToolUse('AskUserQuestion', { questions: [ask(question, labels)] }, cwd);

const stateFile = () => path.join(sandbox.configRoot, 'sds', '.work-order', `${SESSION}.json`);
const readState = () => (fs.existsSync(stateFile()) ? JSON.parse(fs.readFileSync(stateFile(), 'utf8')) : null);
const readStage = () => readState()?.stage ?? null;
const codeFile = () => path.join(repo, 'src', 'copy.ts');
const editCode = () => preToolUse('Edit', { file_path: codeFile(), old_string: 'a', new_string: 'b' });

describe('the order of work in hooks', () => {
  test('every message of the owner gets the order of work and the poll format', () => {
    const context = JSON.parse(ownerSays('давай планируй работу, с чего начинаем')).hookSpecificOutput.additionalContext;
    assert.match(context, /Order of work on a task/u);
    assert.match(context, /Every question to the owner is a poll/u);
  });

  test('presentation poll → «Take it» → estimate → start poll → «Start»; code waits for the button, not for words', () => {
    const shown = poll(PRESENTATION, ['Да', 'Нет']);
    assert.equal(shown?.permissionDecision, 'ask');
    assert.deepEqual(Object.keys(shown?.updatedInput ?? {}), ['questions']);
    assert.equal(readStage(), 'presented');
    assert.match(editCode()?.permissionDecisionReason ?? '', /«Копирование только своего брокера».*not taken/u);

    ownerSays('берём, начинай, делай');
    assert.equal(readStage(), 'presented');
    ownerPresses(shown?.updatedInput, 'Take it');
    assert.equal(readStage(), 'taken');
    assert.match(poll('Начинать?', ['Да', 'Нет'])?.additionalContext ?? '', /start poll comes after/u);

    assert.equal(stop('ок', 'Size: Medium · Risk: Sensitive — server check. Около 2 часов.'), null);
    assert.equal(readStage(), 'estimated');
    assert.equal(preToolUse('Write', { file_path: codeFile(), content: 'x' })?.permissionDecision, 'deny');
    assert.equal(preToolUse('Bash', { command: `echo x > "${codeFile()}"` })?.permissionDecision, 'deny');

    const start = poll('Начинать?', ['Да', 'Нет']);
    assert.equal(start?.permissionDecision, 'ask');
    ownerPresses(start?.updatedInput, 'Не начинать');
    assert.equal(readStage(), 'estimated');
    const again = poll('Начинать?', ['Да', 'Нет']);
    ownerPresses(again?.updatedInput, 'Start');
    assert.equal(readStage(), 'started');
    assert.equal(editCode(), null);
  });

  test('a label of another poll moves nothing, even one that reads like a button', () => {
    poll(PRESENTATION, ['Да', 'Нет']);
    const question = poll(QUESTION, ['Берём', 'Start']);
    assert.equal(question?.permissionDecision, 'ask');
    ownerPresses(question?.updatedInput, 'Берём');
    assert.equal(readStage(), 'presented');
    const finding = poll(FINDING, ['Start', 'Оставить как есть']);
    ownerPresses(finding?.updatedInput, 'Start');
    assert.equal(readStage(), 'presented');
  });

  test('«Skip it» on a second task brings back the first one, taken; with nothing before it the table is clear', () => {
    ownerPresses(poll(PRESENTATION, ['Да', 'Нет'])?.updatedInput, 'Берём');
    const second = poll(PRESENTATION.replace('2/5 — Копирование только своего брокера', '3/5 — Курсы валют'), ['Да', 'Нет']);
    assert.equal(readState()?.task, 'Курсы валют');
    ownerPresses(second?.updatedInput, 'Не берём');
    assert.deepEqual([readStage(), readState()?.task], ['taken', 'Копирование только своего брокера']);
    fs.rmSync(stateFile());
    ownerPresses(poll(PRESENTATION, ['Да', 'Нет'])?.updatedInput, 'Не берём');
    assert.equal(readStage(), null);
    assert.equal(editCode(), null);
  });

  test('a poll the plugin cannot read is kept from the owner: ended unanswered, the reason and the format go to the agent', () => {
    const kept = poll('Добавляем эту строку?', ['Да', 'Нет']);
    assert.equal(kept?.permissionDecision, 'allow');
    assert.deepEqual(kept?.updatedInput, { questions: [ask('Добавляем эту строку?', ['Да', 'Нет'])] });
    assert.match(kept?.additionalContext ?? '', /NOT shown to the owner.*the sections must be/su);
    assert.match(kept?.additionalContext ?? '', /A review finding:/u);
  });

  test('after three polls in a row the plugin could not show, the owner gets one line; a shown poll starts the count again', () => {
    const notices = ['Да?', 'Нет?', 'Ну?'].map((question) => preToolUseOutput('AskUserQuestion', { questions: [ask(question, ['А', 'Б'])] })?.systemMessage ?? null);
    assert.deepEqual(notices, [null, null, TERMS.en.keptPollsNotice]);
    poll(QUESTION, ['У всех', 'Нет']);
    assert.equal(preToolUseOutput('AskUserQuestion', { questions: [ask('Да?', ['А', 'Б'])] })?.systemMessage, undefined);
  });

  test('questions and findings are shown while a task is presented', () => {
    poll(PRESENTATION, ['Да']);
    assert.equal(poll(QUESTION, ['У всех', 'Нет'])?.permissionDecision, 'ask');
    assert.equal(poll(FINDING, ['Исправить', 'Оставить как есть'])?.permissionDecision, 'ask');
  });

  test('without a task on the table, and outside the SDS project, code is written freely', () => {
    assert.equal(editCode(), null);
    ownerPresses(poll(PRESENTATION, ['Да', 'Нет'])?.updatedInput, 'Берём');
    const other = createRepo(path.join(sandbox.workRoot, 'other'));
    assert.equal(preToolUse('Edit', { file_path: path.join(other, 'a.ts'), old_string: 'a', new_string: 'b' }, other), null);
  });

  test('a turn whose question or presentation was hidden is sent back, at most three times, then the owner gets one line', () => {
    const sentBack = stop('ну', 'Нашёл причину. Добавляем эту строку?');
    assert.equal(sentBack?.decision, 'block');
    assert.match(sentBack?.reason ?? '', /held a question/u);
    assert.match(stop('ну', PRESENTATION)?.reason ?? '', /held a presentation/u);
    assert.match(stop('ну', ['Вопрос: деплоить сейчас?', 'Готово, тесты проходят.'])?.reason ?? '', /held a question/u);
    const turn = ['Деплоить?'];
    assert.equal(stop('ну', turn)?.decision, 'block');
    assert.equal(stop('ну', [...turn, 'Спрошу опросом.'], { stop_hook_active: true }), null);
    const again = ['А так?', 'И так?', 'Опять?'];
    assert.equal(stop('ну', again.slice(0, 1))?.decision, 'block');
    assert.equal(stop('ну', again.slice(0, 2), { stop_hook_active: true })?.decision, 'block');
    assert.equal(stop('ну', again, { stop_hook_active: true })?.decision, 'block');
    assert.deepEqual(stop('ну', [...again, 'Ещё?'], { stop_hook_active: true }), { systemMessage: TERMS.en.hiddenNotice });
    assert.equal(stop('ну', 'Готово, тесты проходят.'), null);
  });

  test('an answer that offers ways in text is not sent back: the agent gets a note with the next message, once', () => {
    assert.equal(stop('давай планируй работу, с чего начинаем', FREE_FORM), null);
    assert.match(JSON.parse(ownerSays('ну')).hookSpecificOutput.additionalContext, /Your previous answer offered two or more ways/u);
    assert.doesNotMatch(JSON.parse(ownerSays('ну')).hookSpecificOutput.additionalContext, /Your previous answer/u);
  });

  test('the display hides questions only in a session the prompt hook marked as SDS', () => {
    const env = { CLAUDE_CONFIG_DIR: sandbox.configRoot };
    /** @param {string} delta @param {number} index @param {boolean} final */
    const display = (delta, index, final) => runDisplay({ stdinText: JSON.stringify({ session_id: SESSION, message_id: 'm1', index, final, delta }), env });
    /** @param {string} output */
    const shown = (output) => JSON.parse(output).hookSpecificOutput.displayContent;
    assert.equal(display('Добавляем?', 0, true), '');
    ownerSays('привет');
    assert.equal(shown(display('Готово.\n', 0, false)), '');
    assert.equal(shown(display('\n', 1, false)), 'Готово.\n\n');
    assert.equal(shown(display('\n', 1, false)), '');
    assert.equal(shown(display('Добавляем?', 2, true)), '');
    assert.equal(fs.existsSync(path.join(sandbox.configRoot, 'sds', '.work-order', `${SESSION}.display.json`)), false);
    fs.writeFileSync(path.join(sandbox.configRoot, 'sds', '.work-order', `${SESSION}.display.json`), '{broken');
    assert.equal(shown(display('Новое сообщение.', 0, true)), 'Новое сообщение.');
    const other = createRepo(path.join(sandbox.workRoot, 'other'));
    ownerSays('привет', other);
    assert.equal(display('Добавляем?', 0, true), '');
  });

  test('the display reads the batches of a message in their order, whatever order their hooks run in', async () => {
    ownerSays('привет');
    const env = { ...process.env, CLAUDE_CONFIG_DIR: sandbox.configRoot };
    /** @param {string} delta @param {number} index @param {boolean} final */
    const input = (delta, index, final) => JSON.stringify({ session_id: SESSION, message_id: 'm2', index, final, delta });
    const later = spawn(process.execPath, [DISPLAY_SCRIPT], { env });
    const output = text(later.stdout);
    later.stdin.end(input('Это вопрос?\n\nА это нет.', 1, true));
    await new Promise((resolve) => setTimeout(resolve, 300));
    assert.equal(JSON.parse(runDisplay({ stdinText: input('Первая строка,\n', 0, false), env })).hookSpecificOutput.displayContent, '');
    assert.equal(JSON.parse(await output).hookSpecificOutput.displayContent, 'А это нет.');
  });

  test('the agent cannot move the stage itself', () => {
    const write = runSds({ sandbox, args: ['write', stateFile()], stdin: '{"stage":"started"}', cwd: repo });
    assert.equal(write.exitCode, 1);
    assert.match(write.stderr, /plugin's own state/u);
    assert.equal(preToolUse('Write', { file_path: stateFile(), content: '{"stage":"started"}' })?.permissionDecision, 'deny');
    assert.equal(preToolUse('Bash', { command: `echo '{"stage":"started"}' > "${stateFile()}"` })?.permissionDecision, 'deny');
  });

  test('outside an SDS project nothing is recorded, refused or sent back, and polls are shown as written', () => {
    const other = createRepo(path.join(sandbox.workRoot, 'other'));
    assert.equal(stop('x', PRESENTATION, {}, other), null);
    assert.equal(readStage(), null);
    assert.equal(preToolUseOutput('AskUserQuestion', { questions: [ask('Какой порт?', ['1', '2'])] }, other), null);
    const shown = { questions: [ask('1/2 — X\n\nПроблема\nА.\n\nПоследствия\nБ.\n\nКак сделать\nВ.\n\nTake it?', ['Take it', 'Skip it'])] };
    ownerPresses(shown, 'Take it', other);
    assert.equal(readStage(), null);
  });
});

describe('writing project code', () => {
  test('file tools: a file inside a git work tree is code, a scratch file and the Claude config folder are not', () => {
    const configRoot = sandbox.configRoot;
    assert.equal(writesCode({ toolName: 'Write', toolInput: { file_path: path.join(repo, 'new', 'file.ts') }, cwd: repo, configRoot }), true);
    assert.equal(writesCode({ toolName: 'Write', toolInput: { file_path: path.join(sandbox.root, 'scratch', 'n.md') }, cwd: repo, configRoot }), false);
    assert.equal(writesCode({ toolName: 'Read', toolInput: { file_path: path.join(repo, 'a.ts') }, cwd: repo, configRoot }), false);
  });

  test('shell: redirects, sed -i, copies, removals and patches into the repository write code; reading and writing elsewhere do not', () => {
    const configRoot = sandbox.configRoot;
    /** @param {string} command */
    const check = (command) => writesCode({ toolName: 'Bash', toolInput: { command }, cwd: repo, configRoot });
    const writes = ['echo x > src/a.ts', "sed -i 's/a/b/' src/a.ts", 'cp /etc/hosts src/', 'rm -rf src', 'git apply fix.diff', 'git -C . apply fix.diff', 'patch -p1 < fix.diff', 'cd src && touch a.ts', 'echo x | tee a.ts'];
    assert.deepEqual(writes.filter((command) => !check(command)), []);
    const scratch = path.join(sandbox.root, 'scratch', 'out.txt').replaceAll('\\', '/');
    const others = ['git status', 'cat src/a.ts | grep x', 'npm test > /dev/null', `echo x > "${scratch}"`, `cp src/a.ts "${scratch}"`, "sed 's/a/b/' src/a.ts", 'node --test', `cd "${path.dirname(scratch)}" && touch x`];
    assert.deepEqual(others.filter((command) => check(command)), []);
    assert.equal(writesCode({ toolName: 'PowerShell', toolInput: { command: "Set-Content -Path src/a.ts -Value 'x'" }, cwd: repo, configRoot }), true);
  });

  test('shell: a cd to a variable is followed; after a cd to an unknown folder only absolute paths are code', () => {
    const configRoot = sandbox.configRoot;
    /** @param {string} command @param {string} [toolName] */
    const check = (command, toolName = 'Bash') => writesCode({ toolName, toolInput: { command }, cwd: repo, configRoot });
    const scratch = path.join(sandbox.root, 'scratch').replaceAll('\\', '/');
    const code = repo.replaceAll('\\', '/');
    [
      `S=${scratch}; cd $S; cat a.js | head -40; cat > ref.js <<'EOF'\nconst a = 1;\nEOF`,
      `export S="${scratch}" && cd "\${S}/sub" && touch x`,
      `R=${scratch}\nS=$R/sub\ncd $S\ntouch x`,
      'cd $(mktemp -d) && touch x',
      'cd "$UNKNOWN" && echo x > a.ts',
    ].forEach((command) => assert.equal(check(command), false, command));
    assert.equal(check(`$s = '${scratch}'; Set-Location $s; Set-Content a.ts 'x'`, 'PowerShell'), false);
    [
      `S=${code}/src; cd $S; touch a.ts`,
      'S=src; cd $S && echo x > a.ts',
      `cd $UNKNOWN && echo x > "${code}/a.ts"`,
      `S=${scratch}; cd $S; cd "${code}"; touch a.ts`,
      `S=${scratch}; echo x > a.ts`,
      'OUT=$(node build.js > src/a.ts)',
    ].forEach((command) => assert.equal(check(command), true, command));
  });
});
