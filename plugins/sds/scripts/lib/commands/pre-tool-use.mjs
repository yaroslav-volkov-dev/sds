import { writesCode } from '../code-write-check.mjs';
import { fullPresentationOf } from '../presentation.mjs';
import { checkShellWrite, renderShellRefusal } from '../shell-check.mjs';
import { isStartWord, notStartedReason, notTakenReason, readPollAnswers, readWorkState, saveWorkState, waitsForStart } from '../work-order.mjs';
import { locateSdsFile } from '../write-check.mjs';
import { findSdsDir } from './find-sds-dir.mjs';
import { describeSdsFileCommands } from './sds-file.mjs';
import { parseHookInput, succeed } from './shared.mjs';

const FILE_TOOLS = new Set(['Write', 'Edit', 'MultiEdit']);
const ASK_TOOL = 'AskUserQuestion';
const YES_OR_NO = /^\s*(?:да|нет|так|ні|yes|no)(?!\p{L})/iu;

const ONE_QUESTION_REASON =
  'One question per AskUserQuestion call: ask the most important one now and the next after the answer (sds:task-presentation).';
const YES_NO_REASON = 'A yes-or-no question is asked in plain text, not with AskUserQuestion: write it as the last line of your answer.';

/** @param {string} reason */
const deny = (reason) => ({ hookSpecificOutput: { hookEventName: 'PreToolUse', permissionDecision: 'deny', permissionDecisionReason: reason } });

/** @param {unknown} value */
const stringOrNull = (value) => (typeof value === 'string' && value !== '' ? value : null);

/** @param {unknown} question */
const optionLabelsOf = (question) => {
  const options = question !== null && typeof question === 'object' && 'options' in question && Array.isArray(question.options) ? question.options : [];
  return options.map((option) => (option !== null && typeof option === 'object' && typeof option.label === 'string' ? option.label : ''));
};

/** @param {unknown} question */
const questionTextOf = (question) =>
  question !== null && typeof question === 'object' && 'question' in question && typeof question.question === 'string' ? question.question : '';

/**
 * Why a call of AskUserQuestion is refused, or null: more than one question, a bare yes-or-no choice, or a question
 * about a presented task the owner has not taken yet (a review finding, whose presentation is in the question, passes).
 * @param {Record<string, unknown>} hookInput @param {import('../work-order.mjs').WorkState | null} state
 */
const questionRefusal = (hookInput, state) => {
  const toolInput = hookInput.tool_input;
  const questions = toolInput !== null && typeof toolInput === 'object' && 'questions' in toolInput && Array.isArray(toolInput.questions) ? toolInput.questions : [];
  if (questions.length > 1) return ONE_QUESTION_REASON;
  const [question] = questions;
  const labels = optionLabelsOf(question);
  if (labels.length === 2 && labels.every((label) => YES_OR_NO.test(label))) return YES_NO_REASON;
  const isNotTaken = state?.stage === 'presented' && fullPresentationOf(questionTextOf(question)) === null;
  return isNotTaken && state !== null ? notTakenReason(state) : null;
};

/**
 * The order of work, in a project with SDS: questions to the owner and code written before "начинай".
 * @param {Record<string, unknown>} hookInput @param {import('./shared.mjs').CommandContext} context
 * @returns {string | null}
 */
const workOrderRefusal = (hookInput, context) => {
  const sessionId = stringOrNull(hookInput.session_id);
  const state = sessionId === null ? null : readWorkState(context.locations.sdsRoot, sessionId);
  if (hookInput.tool_name === ASK_TOOL) {
    const cwd = context.cwdGiven ? context.cwd : (stringOrNull(hookInput.cwd) ?? context.cwd);
    return findSdsDir({ cwd, locations: context.locations, now: context.now }) === null ? null : questionRefusal(hookInput, state);
  }
  if (sessionId === null || state === null || !waitsForStart(state)) return null;
  const isCodeWrite = writesCode({ toolName: hookInput.tool_name, toolInput: hookInput.tool_input, cwd: hookInput.cwd, configRoot: context.locations.configRoot });
  if (!isCodeWrite) return null;
  if (startedInPoll(hookInput)) {
    saveWorkState(context.locations.sdsRoot, sessionId, state, { stage: 'started', task: state.task }, context.now);
    return null;
  }
  return notStartedReason(state);
};

/** The owner chose «Начинай» in a poll of this turn. @param {Record<string, unknown>} hookInput */
const startedInPoll = (hookInput) => {
  const transcriptPath = stringOrNull(hookInput.transcript_path);
  return transcriptPath !== null && readPollAnswers(transcriptPath).some((answer) => isStartWord(answer));
};

/** @param {Record<string, unknown>} hookInput @param {import('../locations.mjs').Locations} locations */
const writesSdsFile = (hookInput, locations) => {
  const toolInput = hookInput.tool_input;
  if (typeof hookInput.tool_name !== 'string' || !FILE_TOOLS.has(hookInput.tool_name)) return false;
  if (toolInput === null || typeof toolInput !== 'object' || !('file_path' in toolInput)) return false;
  const { file_path: filePath } = toolInput;
  return typeof filePath === 'string' && filePath !== '' && locateSdsFile(filePath, locations) !== null;
};

/** Write and Edit into SDS show the owner a full diff in the chat; the plugin's commands keep it out and run the same checks. @param {string} scriptPath */
const renderUseCommands = (scriptPath) => ({
  hookSpecificOutput: {
    hookEventName: 'PreToolUse',
    permissionDecision: 'deny',
    permissionDecisionReason: describeSdsFileCommands(scriptPath),
  },
});

/**
 * The order-of-work check on its own: its failure lets the call through with a notice and never touches the SDS checks.
 * @param {Record<string, unknown>} hookInput @param {import('./shared.mjs').CommandContext} context
 */
const workOrderAnswer = (hookInput, context) => {
  try {
    const reason = workOrderRefusal(hookInput, context);
    return reason === null ? '' : JSON.stringify(deny(reason));
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    return JSON.stringify({ systemMessage: `The SDS order-of-work check failed and let the call through unchecked: ${message}` });
  }
};

/**
 * Hook mode before Write, Edit, MultiEdit, NotebookEdit, Bash, PowerShell and AskUserQuestion:
 * - SDS files are written only through the plugin's write, append and edit commands, which run the SDS write check;
 *   Write and Edit into SDS, and any other shell command that writes into an SDS folder, are refused;
 * - the order of work on a task (work-order.mjs): one question per AskUserQuestion, a yes-or-no question in text,
 *   no questions about a presented task before the owner's "берём", no code before the owner's "начинай".
 * Its own failure never blocks a call; the owner sees a one-line notice instead.
 * @param {import('./shared.mjs').CommandContext} context
 * @returns {import('./shared.mjs').CommandResult}
 */
export const runPreToolUse = (context) => {
  try {
    const hookInput = parseHookInput(context.stdinText);
    if (writesSdsFile(hookInput, context.locations)) return succeed(JSON.stringify(renderUseCommands(context.scriptPath)));
    const shellRefusal = checkShellWrite({
      toolName: hookInput.tool_name,
      toolInput: hookInput.tool_input,
      cwd: hookInput.cwd,
      locations: context.locations,
    });
    if (shellRefusal !== null) return succeed(JSON.stringify(renderShellRefusal(shellRefusal, describeSdsFileCommands(context.scriptPath))));
    return succeed(workOrderAnswer(hookInput, context));
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    return succeed(JSON.stringify({ systemMessage: `The SDS write check failed and let the call through unchecked: ${message}` }));
  }
};
