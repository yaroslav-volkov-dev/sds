import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { afterEach, beforeEach, describe, test } from 'node:test';
import { writesCode } from '../lib/code-write-check.mjs';
import { answerProblemNote, countSentences, endsWithTextPoll, fullPresentationOf, offersOptions } from '../lib/presentation.mjs';
import { givesEstimate, namedTaskOf, stateAfterAgent, stateAfterOwner } from '../lib/work-order.mjs';
import { TERMS } from '../lib/language.mjs';
import { createRepo, createSandbox, firstCommitsOf, projectEntry, runSds, sdsDirFor, writeRegistry } from './helpers.mjs';

const PRESENTATION = `**2/5 — Копирование только своего брокера**

**Проблема**
Кнопка «Копировать» на странице «Брокеры» копирует чужие сделки, потому что сервер не сверяет владельца. Проверки нет ни в приложении, ни в API.

**Последствия**
Любой пользователь может скопировать сделки чужого брокера и увидеть его закрытые позиции.

**Как сделать**
Рекомендую сверять владельца на сервере перед копированием. Проще спрятать кнопку в приложении, но запрос через API всё равно пройдёт. Узкий вариант — запретить копирование только закрытым брокерам.

Берём?`;

/** The fish-can-fly answer of 2026-12-21: options in free form, several sentences each. */
const FREE_FORM = `По задаче с копированием есть два пути. Вариант А: сверять владельца на сервере перед копированием; это надёжно, закрывает и приложение, и API, но нужна правка в бэкенде. Вариант Б: спрятать кнопку в приложении; это быстро, но запрос через API всё равно пройдёт.`;

/** The note on an answer, in Russian terms. @param {string} text */
const noteRu = (text) => answerProblemNote(text, TERMS.ru);

/** @param {string} from @param {string} to */
const changed = (from, to) => PRESENTATION.replace(from, to);

/** Three tasks presented in one answer, as on 2026-12-22. */
const THREE_TASKS = [
  ['1/3 — Регистрация пользователей', 'Сервер знает только владельца.', 'Каждый получит свой ключ.', 'Рекомендую регистрацию через Telegram-бота.'],
  ['2/3 — Подключение Binance', 'Сделки идут только через Walt.', 'Пользователь торгует на своём счёте Binance.', 'Рекомендую ключи Binance только на чтение и торговлю.'],
  ['3/3 — Обучение новичка', 'Новичок не понимает экран стратегий.', 'Меньше вопросов в поддержку.', 'Рекомендую подсказки на первом запуске.'],
]
  .map(([title, problem, effect, how]) => `**${title}**\n\n**Проблема**\n${problem}\n\n**Что даёт**\n${effect}\n\n**Как сделать**\n${how}`)
  .join('\n\n');

describe('the presentation format', () => {
  test('a presentation in the owner format passes and names its task', () => {
    assert.equal(fullPresentationOf(PRESENTATION)?.task, 'Копирование только своего брокера');
    assert.equal(noteRu(PRESENTATION), null);
  });

  test('headings as Markdown headings, bold with text after them, and in Ukrainian or English are read', () => {
    const variants = [
      PRESENTATION.replace('**Проблема**\n', '### Проблема\n'),
      PRESENTATION.replace('**Последствия**\n', '**Последствия:** '),
      PRESENTATION.replace('**Проблема**', '**Проблема**').replace('**Последствия**', '**Що дає**').replace('**Как сделать**', '**Як зробити**'),
      PRESENTATION.replace('**Проблема**', '**The problem**').replace('**Последствия**', '**Consequences**').replace('**Как сделать**', '**How to do it**'),
    ];
    variants.forEach((text) => {
      assert.ok(fullPresentationOf(text), text);
      assert.equal(noteRu(text), null, text);
    });
  });

  test('a long section, a list, a question, an estimate and a file inside a presentation are sent back', () => {
    const cases = [
      [changed('ни в приложении, ни в API.', 'ни в приложении, ни в API. Это давняя история. И ещё одна фраза.'), /«Проблема» has more than two sentences/u],
      [changed('Узкий вариант — запретить копирование только закрытым брокерам.', 'Узкий вариант — запретить копирование только закрытым брокерам. Это займёт меньше. Или вообще ничего не делать.'), /one sentence per option/u],
      [changed('Рекомендую сверять', '- Рекомендую сверять'), /has a list/u],
      [changed('закрытые позиции.', 'закрытые позиции, верно?'), /«Последствия» has a question/u],
      [changed('закрытые позиции.', 'закрытые позиции. Оценка: 3 часа.'), /«Последствия» has an estimate/u],
      [changed('не сверяет владельца.', 'не сверяет владельца в `src/copy.ts`.'), /names files or lines/u],
      [changed('**Последствия**\nЛюбой', '**Последствия**\nПервый абзац.\n\nЛюбой'), /more than one paragraph/u],
    ];
    cases.forEach(([text, reason]) => assert.match(noteRu(String(text)) ?? '', /** @type {RegExp} */ (reason), String(text)));
  });

  test('a short closing question right after the options, and abbreviations, do not break the format', () => {
    assert.equal(noteRu(PRESENTATION.replace('брокерам.\n\nБерём?', 'брокерам.\nБерём?')), null);
    assert.equal(countSentences('Это т. е. одна фраза, см. выше, и т.д. до конца.'), 1);
    assert.equal(countSentences('Версия 1.5 вышла. Файл index.ts тоже.'), 2);
  });

  test('two or more ways without the full presentation are sent back', () => {
    assert.equal(offersOptions(FREE_FORM), true);
    assert.match(noteRu(FREE_FORM) ?? '', /without the full presentation/u);
    assert.equal(offersOptions('Рекомендую сверять на сервере. Альтернатива — спрятать кнопку.'), true);
    assert.equal(offersOptions('Option 1: the server check.\nOption 2: hide the button.'), true);
    assert.equal(offersOptions('Есть два пути. Я бы взял проверку на сервере.'), true);
  });

  test('alternatives set aside, labels named in passing and product names pass', () => {
    [
      'Рекомендую date-fns: она легче. Альтернатива — dayjs, но незачем тащить вторую библиотеку.',
      'I recommend React Query; an alternative would be SWR, but it lacks mutations.',
      'Вариант 1 из прошлого обсуждения уже реализован, вариант 2 не понадобился.',
      'Функция принимает option A и option B, обе проверены.',
    ].forEach((text) => assert.equal(noteRu(text), null, text));
    assert.equal(noteRu(changed('потому что сервер', 'потому что сервер на Next.js')), null);
    assert.equal(noteRu(changed('**Проблема**\nКнопка', 'Проблема: Кнопка')), null);
  });

  test('a plain answer, a report and a single recommendation pass', () => {
    [
      'Готово, тесты проходят.',
      'Рекомендую потом обновить README, альтернатив нет.',
      'Нашёл причину: сервер не сверяет владельца. Поправлю одной строкой в проверке доступа. Сделать?',
      'Вариант А из прошлого показа уже в работе.',
      '```\nВариант А\nВариант Б\n```\nЭто пример из логов.',
    ].forEach((text) => assert.equal(noteRu(text), null, text));
  });

  test('a question with options written in text is sent back as a poll', () => {
    assert.equal(endsWithTextPoll('Сделал разбор.\n\nКакой подход берём?\n- сервер\n- клиент'), true);
    assert.equal(endsWithTextPoll('Что делаем дальше?\nА) сервер\nБ) клиент'), true);
    assert.equal(endsWithTextPoll('Нашёл два бага:\n- нет проверки\n- кнопка видна\n\nКакие из них исправить?'), true);
    assert.equal(endsWithTextPoll('Два пути, и я бы взял первый. Какой вариант выбираешь?'), true);
  });

  test('a yes-or-no question, even after a list, stays in text', () => {
    assert.equal(endsWithTextPoll('Нашёл два бага:\n- нет проверки владельца\n- кнопка видна гостям\n\nИсправить?'), false);
    assert.equal(endsWithTextPoll('Сделано:\n- миграция\n- тесты\n\nКоммитим или ещё проверить?'), false);
    assert.equal(endsWithTextPoll('Какой порт занят?\nСмотрю логи дальше.'), false);
    assert.equal(endsWithTextPoll(PRESENTATION), false);
  });
});

describe('the stage of work', () => {
  const presented = /** @type {const} */ ({ stage: 'presented', task: 'X' });

  test('«берём» takes a presented task, «начинай» starts it, a bare yes moves one step', () => {
    assert.equal(stateAfterOwner(presented, 'берём')?.stage, 'taken');
    assert.equal(stateAfterOwner(presented, 'Ок, беремо')?.stage, 'taken');
    assert.equal(stateAfterOwner(presented, 'да')?.stage, 'taken');
    assert.equal(stateAfterOwner({ stage: 'estimated', task: 'X' }, 'да')?.stage, 'started');
    assert.equal(stateAfterOwner({ stage: 'estimated', task: 'X' }, 'начинай')?.stage, 'started');
    assert.equal(stateAfterOwner({ stage: 'taken', task: 'X' }, 'да')?.stage, 'taken');
  });

  test('«начинай» in the first message starts the work, and a bare yes after «Начинать?» does too', () => {
    assert.deepEqual(stateAfterOwner(null, 'оцени и начинай'), { stage: 'started', task: null, tasks: [] });
    assert.equal(stateAfterOwner({ stage: 'taken', task: 'X', asksToStart: true }, 'да')?.stage, 'started');
    assert.equal(stateAfterOwner(presented, 'погнали')?.stage, 'started');
  });

  test('a negation, a question back, "npm start" and other words move nothing', () => {
    ['не берём', 'берём?', 'а почему так?', 'запусти npm start', 'не начинай пока', 'начинаем?', 'я не говорил начинай', 'начинай с бэкенда?', 'Делай как считаешь нужным?', "the server won't start"].forEach((prompt) =>
      assert.equal(stateAfterOwner(presented, prompt)?.stage, 'presented', prompt),
    );
    assert.equal(stateAfterOwner(null, 'берём'), null);
  });

  test('a presentation puts its task on the table, an estimate waits for «начинай», a report after the start does not', () => {
    const turn = { presentedTasks: [], estimated: false, asksToStart: false, isNewEstimate: false };
    const tasks = [{ number: 1, name: 'Y' }];
    assert.deepEqual(stateAfterAgent(null, { ...turn, presentedTasks: tasks }), { stage: 'presented', task: 'Y', tasks });
    assert.deepEqual(stateAfterAgent({ stage: 'taken', task: 'Y', tasks }, { ...turn, estimated: true }), { stage: 'estimated', task: 'Y', tasks });
    assert.deepEqual(stateAfterAgent(null, { ...turn, estimated: true }), { stage: 'estimated', task: null, tasks: [] });
    assert.deepEqual(stateAfterAgent({ stage: 'started', task: 'Y', tasks }, { ...turn, estimated: true }), { stage: 'started', task: 'Y', tasks });
    assert.deepEqual(stateAfterAgent({ stage: 'started', task: 'Y', tasks }, { ...turn, estimated: true, isNewEstimate: true }), { stage: 'estimated', task: 'Y', tasks });
    assert.deepEqual(stateAfterAgent({ stage: 'taken', task: 'Y', tasks }, { ...turn, asksToStart: true }), { stage: 'taken', task: 'Y', tasks, asksToStart: true });
    assert.equal(stateAfterAgent(null, turn), null);
  });

  test('several tasks in one answer all stay on the table, and the owner takes the one he names', () => {
    const tasks = [
      { number: 1, name: 'Регистрация пользователей' },
      { number: 2, name: 'Подключение Binance' },
      { number: 3, name: 'Обучение новичка' },
    ];
    const turn = { presentedTasks: tasks, estimated: false, asksToStart: false, isNewEstimate: false };
    const onTable = stateAfterAgent(null, turn);
    assert.deepEqual(onTable, { stage: 'presented', task: null, tasks });
    const said = [
      ['Давай начнем с первой задачи. Нам, наверное, надо сначала регистрация, правильно? Или нет?', 'Регистрация пользователей'],
      ['берём вторую', 'Подключение Binance'],
      ['давай 3', 'Обучение новичка'],
      ['ок, начнём с Binance', 'Подключение Binance'],
      ['давай с регистрации', 'Регистрация пользователей'],
      ['берём 1/3', 'Регистрация пользователей'],
    ];
    said.forEach(([prompt, task]) => assert.deepEqual(stateAfterOwner(onTable, prompt), { stage: 'taken', task, tasks }, prompt));
    assert.deepEqual(stateAfterOwner(onTable, 'берём'), { stage: 'taken', task: null, tasks });
    assert.equal(stateAfterOwner(onTable, 'а почему вторая такая дорогая?')?.stage, 'presented');
    assert.equal(namedTaskOf('через 2 часа гляну', tasks), null);
    assert.equal(namedTaskOf('что-то про погоду', tasks), null);
  });

  test('an estimate is a size and a risk together, in any of the owner languages', () => {
    assert.equal(givesEstimate('**Size:** Medium · **Risk:** Safe — one screen'), true);
    assert.equal(givesEstimate('Размер: Large · Риск: Sensitive'), true);
    assert.equal(givesEstimate('Size — Medium, Risk — Safe'), true);
    assert.equal(givesEstimate('Size: Medium'), false);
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

/** @param {string} prompt @param {string} answer @param {Record<string, unknown>} [extra] */
const stop = (prompt, answer, extra = {}) =>
  runSds({
    sandbox,
    args: ['stop'],
    stdin: JSON.stringify({ session_id: SESSION, cwd: repo, transcript_path: writeTranscript([{ role: 'user', text: prompt }, { role: 'assistant', text: answer }]), last_assistant_message: answer, ...extra }),
  }).stdout.trim();

/** @param {string} prompt */
const ownerSays = (prompt) =>
  runSds({ sandbox, args: ['prompt-context'], stdin: JSON.stringify({ session_id: SESSION, cwd: repo, prompt, hook_event_name: 'UserPromptSubmit' }) }).stdout.trim();

/** @param {string} toolName @param {Record<string, unknown>} toolInput */
const preToolUse = (toolName, toolInput) => {
  const output = runSds({ sandbox, args: ['pre-tool-use'], stdin: JSON.stringify({ session_id: SESSION, cwd: repo, tool_name: toolName, tool_input: toolInput }) }).stdout.trim();
  return output === '' ? null : JSON.parse(output).hookSpecificOutput;
};

/** @param {string} question @param {string[]} labels */
const ask = (question, labels) => ({ question, header: 'Q', multiSelect: false, options: labels.map((label) => ({ label, description: label })) });

const stateFile = () => path.join(sandbox.configRoot, 'sds', '.work-order', `${SESSION}.json`);
const readStage = () => (fs.existsSync(stateFile()) ? JSON.parse(fs.readFileSync(stateFile(), 'utf8')).stage : null);

describe('the order of work in hooks', () => {
  test('every message of the owner gets the order of work, not only the trigger words', () => {
    const output = ownerSays('давай планируй работу, с чего начинаем');
    assert.match(JSON.parse(output).hookSpecificOutput.additionalContext, /Order of work on a task/u);
  });

  test('presentation → «берём» → estimate → «начинай» moves the stage, and code waits for «начинай»', () => {
    const codeFile = path.join(repo, 'src', 'copy.ts');
    assert.equal(stop('давай планируй', PRESENTATION), '');
    assert.equal(readStage(), 'presented');
    assert.match(preToolUse('Edit', { file_path: codeFile, old_string: 'a', new_string: 'b' })?.permissionDecisionReason ?? '', /«Копирование только своего брокера».*not taken/u);

    ownerSays('берём');
    assert.equal(readStage(), 'taken');
    assert.equal(stop('берём', 'Size: Medium · Risk: Sensitive — server check. Около 2 часов.'), '');
    assert.equal(readStage(), 'estimated');
    assert.equal(preToolUse('Write', { file_path: codeFile, content: 'x' })?.permissionDecision, 'deny');
    assert.equal(preToolUse('Bash', { command: `echo x > "${codeFile}"` })?.permissionDecision, 'deny');

    ownerSays('начинай');
    assert.equal(readStage(), 'started');
    assert.equal(preToolUse('Edit', { file_path: codeFile, old_string: 'a', new_string: 'b' }), null);
  });

  test('the owner choosing «Начинай» in a poll starts the work', () => {
    stop('давай планируй', PRESENTATION);
    const codeFile = path.join(repo, 'a.ts');
    const transcriptPath = path.join(sandbox.root, 'poll.jsonl');
    const lines = [
      { type: 'user', message: { role: 'user', content: 'берём' } },
      { type: 'assistant', message: { role: 'assistant', content: [{ type: 'tool_use', id: 'q1', name: 'AskUserQuestion', input: {} }] } },
      { type: 'user', message: { role: 'user', content: [{ type: 'tool_result', tool_use_id: 'q1', content: 'User has answered your questions: "Начинать или сначала показать оценку?"="Начинай". You can now continue.' }] } },
    ];
    fs.writeFileSync(transcriptPath, lines.map((line) => JSON.stringify(line)).join('\n'));
    const output = runSds({ sandbox, args: ['pre-tool-use'], stdin: JSON.stringify({ session_id: SESSION, cwd: repo, transcript_path: transcriptPath, tool_name: 'Edit', tool_input: { file_path: codeFile } }) });
    assert.equal(output.stdout.trim(), '');
    assert.equal(readStage(), 'started');
  });

  test('a stage on the table still hears «начинай» after the session left the SDS project', () => {
    stop('давай планируй', PRESENTATION);
    const other = createRepo(path.join(sandbox.workRoot, 'other'));
    runSds({ sandbox, args: ['prompt-context'], stdin: JSON.stringify({ session_id: SESSION, cwd: other, prompt: 'начинай' }) });
    assert.equal(readStage(), 'started');
  });

  test('without a task on the table code is written freely', () => {
    assert.equal(preToolUse('Edit', { file_path: path.join(repo, 'a.ts'), old_string: 'a', new_string: 'b' }), null);
  });

  test('polls are never refused: what one breaks goes to the agent as a note, and the poll goes on', () => {
    const noteOf = (/** @type {Record<string, unknown>} */ input) => {
      const output = preToolUse('AskUserQuestion', input);
      assert.equal(output?.permissionDecision, undefined);
      return output?.additionalContext ?? null;
    };
    assert.match(noteOf({ questions: [ask('A?', ['1', '2']), ask('B?', ['1', '2'])] }) ?? '', /one question per AskUserQuestion/u);
    assert.match(noteOf({ questions: [ask('Делаем?', ['Да', 'Нет'])] }) ?? '', /plain text/u);
    assert.equal(noteOf({ questions: [ask('Какой порт?', ['3000', '5173'])] }), null);

    stop('давай планируй', PRESENTATION);
    assert.match(noteOf({ questions: [ask('Какой вариант?', ['Сервер', 'Кнопка'])] }) ?? '', /has not taken it/u);
    assert.equal(noteOf({ questions: [ask(PRESENTATION.replace('Берём?', ''), ['Сервер', 'Кнопка'])] }), null);
    ownerSays('берём');
    assert.equal(noteOf({ questions: [ask('Сверять и для админов?', ['Только пользователи', 'Все'])] }), null);
  });

  test('a question about the first of three presented tasks passes once the owner names it', () => {
    stop('давай планируй', THREE_TASKS);
    const state = JSON.parse(fs.readFileSync(stateFile(), 'utf8'));
    assert.deepEqual(state.tasks.map((/** @type {{ number: number }} */ task) => task.number), [1, 2, 3]);
    assert.equal(state.task, null);
    const context = JSON.parse(ownerSays('Давай начнем с первой задачи. Нам, наверное, надо сначала регистрация, правильно? Или нет?')).hookSpecificOutput.additionalContext;
    assert.match(context, /«Регистрация пользователей» is taken/u);
    assert.equal(readStage(), 'taken');
    assert.equal(preToolUse('AskUserQuestion', { questions: [ask('Как человек регистрируется?', ['Через бота', 'Почта и пароль'])] }), null);
  });

  test('an answer that breaks the format is never sent back: the agent gets a note with the next message, once', () => {
    assert.equal(stop('давай планируй работу, с чего начинаем', FREE_FORM), '');
    const context = JSON.parse(ownerSays('ну?')).hookSpecificOutput.additionalContext;
    assert.match(context, /Your previous answer offered two or more ways/u);
    assert.doesNotMatch(JSON.parse(ownerSays('ну?')).hookSpecificOutput.additionalContext, /Your previous answer/u);
    assert.equal(stop('что там с тестами?', 'Все тесты проходят.'), '');
    assert.doesNotMatch(JSON.parse(ownerSays('ок')).hookSpecificOutput.additionalContext, /Your previous answer/u);
  });

  test('the agent cannot move the stage itself', () => {
    const write = runSds({ sandbox, args: ['write', stateFile()], stdin: '{"stage":"started"}', cwd: repo });
    assert.equal(write.exitCode, 1);
    assert.match(write.stderr, /plugin's own state/u);
    assert.equal(preToolUse('Write', { file_path: stateFile(), content: '{"stage":"started"}' })?.permissionDecision, 'deny');
    assert.equal(preToolUse('Bash', { command: `echo '{"stage":"started"}' > "${stateFile()}"` })?.permissionDecision, 'deny');
  });

  test('outside an SDS project nothing is recorded or refused', () => {
    const other = createRepo(path.join(sandbox.workRoot, 'other'));
    const output = runSds({ sandbox, args: ['stop'], stdin: JSON.stringify({ session_id: SESSION, cwd: other, transcript_path: writeTranscript([{ role: 'user', text: 'x' }, { role: 'assistant', text: PRESENTATION }]), last_assistant_message: PRESENTATION }) });
    assert.equal(output.stdout.trim(), '');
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
    ['echo x > src/a.ts', "sed -i 's/a/b/' src/a.ts", 'cp /etc/hosts src/', 'rm -rf src', 'git apply fix.diff', 'git -C . apply fix.diff', 'patch -p1 < fix.diff', 'cd src && touch a.ts', 'echo x | tee a.ts'].forEach((command) =>
      assert.equal(check(command), true, command),
    );
    const scratch = path.join(sandbox.root, 'scratch', 'out.txt').replaceAll('\\', '/');
    ['git status', 'cat src/a.ts | grep x', 'npm test > /dev/null', `echo x > "${scratch}"`, `cp src/a.ts "${scratch}"`, "sed 's/a/b/' src/a.ts", 'node --test', `cd "${path.dirname(scratch)}" && touch x`].forEach((command) =>
      assert.equal(check(command), false, command),
    );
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
