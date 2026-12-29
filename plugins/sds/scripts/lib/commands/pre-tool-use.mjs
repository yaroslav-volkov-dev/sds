import { readTerms } from '../language.mjs';
import { readJsonFile, writeJsonAtomic } from '../fs-utils.mjs';
import { checkPoll, questionsOf } from '../poll.mjs';
import { sessionFileOf } from '../session-files.mjs';
import { checkShellWrite, renderShellRefusal } from '../shell-check.mjs';
import { locateSdsFile } from '../write-check.mjs';
import { findSdsDir } from './find-sds-dir.mjs';
import { describeSdsFileCommands } from './sds-file.mjs';
import fs from 'node:fs';
import { parseHookInput, readPollRule, stringOrNull, succeed } from './shared.mjs';

const FILE_TOOLS = new Set(['Write', 'Edit', 'MultiEdit']);
const ASK_TOOL = 'AskUserQuestion';
/** Every this many polls in a row the plugin could not show, the owner gets one line about it. */
const KEPT_POLLS_NOTICE_EVERY = 3;

/**
 * The poll the owner sees instead of the agent's: Claude Code shows the replaced input, the plugin's question and
 * nothing else of the agent's input. «ask» is the decision that shows a poll with a replaced input; «allow» with a
 * replaced input and no answers would end the poll unanswered.
 * @param {import('../poll.mjs').PollQuestion} question
 */
const showPoll = (question) => ({
  hookSpecificOutput: { hookEventName: 'PreToolUse', permissionDecision: 'ask', updatedInput: { questions: [question] } },
});

/**
 * A poll kept from the owner: «allow» with an input that has no answers ends it at once as unanswered, and nothing of it
 * reaches the screen; the agent learns why from the note, the owner gets one line when it keeps happening.
 * @param {Record<string, unknown>} toolInput @param {string} note @param {string | null} notice
 */
const keepPoll = (toolInput, note, notice) => ({
  hookSpecificOutput: { hookEventName: 'PreToolUse', permissionDecision: 'allow', updatedInput: { questions: questionsOf(toolInput) }, additionalContext: note },
  ...(notice === null ? {} : { systemMessage: notice }),
});

/** @param {string[]} problems @param {string | null} rule the poll rule */
const keptNote = (problems, rule) =>
  `This poll was NOT shown to the owner and was not answered: ${problems.join('; ')}. Ask it again as a poll in the SDS format${rule === null ? '.' : `:\n${rule.trim()}`}`;

/** @param {string} sdsRoot @param {string} sessionId */
const keptCountFileOf = (sdsRoot, sessionId) => sessionFileOf(sdsRoot, sessionId, '.kept.json');

/**
 * Counts the polls kept in a row; a shown poll starts the count again. Every KEPT_POLLS_NOTICE_EVERY of them the owner
 * gets a line in the plugin's language.
 * @param {string} sdsRoot @param {string | null} sessionId @param {boolean} isKept @param {import('../language.mjs').Terms} terms
 * @returns {string | null} the line for the owner
 */
const countKeptPoll = (sdsRoot, sessionId, isKept, terms) => {
  if (sessionId === null) return null;
  const filePath = keptCountFileOf(sdsRoot, sessionId);
  if (!isKept) {
    fs.rmSync(filePath, { force: true });
    return null;
  }
  const read = readJsonFile(filePath);
  const saved = read.status === 'ok' && read.data !== null && typeof read.data === 'object' && 'count' in read.data ? read.data.count : 0;
  const count = (typeof saved === 'number' ? saved : 0) + 1;
  writeJsonAtomic(filePath, { count });
  return count % KEPT_POLLS_NOTICE_EVERY === 0 ? terms.keptPollsNotice : null;
};

/**
 * A poll in a project with SDS: shown as the plugin rebuilds it, or kept from the owner with a note to the agent; null
 * outside SDS, where the poll is shown as written.
 * @param {Record<string, unknown>} hookInput @param {import('./shared.mjs').CommandContext} context
 */
const pollAnswer = (hookInput, context) => {
  const cwd = context.cwdGiven ? context.cwd : (stringOrNull(hookInput.cwd) ?? context.cwd);
  if (findSdsDir({ cwd, locations: context.locations, now: context.now }) === null) return null;
  const terms = readTerms(context.locations.registryPath);
  const check = checkPoll(hookInput.tool_input, terms);
  const toolInput = hookInput.tool_input !== null && typeof hookInput.tool_input === 'object' ? /** @type {Record<string, unknown>} */ (hookInput.tool_input) : {};
  const notice = countKeptPoll(context.locations.sdsRoot, stringOrNull(hookInput.session_id), !check.shown, terms);
  if (!check.shown) return keepPoll(toolInput, keptNote(check.problems, readPollRule(context.scriptPath, terms)), notice);
  return showPoll(check.question);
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
 * A poll the plugin could not check is kept from the owner too: he never sees a poll the plugin has not rebuilt.
 * @param {Record<string, unknown>} hookInput @param {import('./shared.mjs').CommandContext} context
 */
const pollAnswerOrKept = (hookInput, context) => {
  try {
    const answer = pollAnswer(hookInput, context);
    return answer === null ? '' : JSON.stringify(answer);
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    const toolInput = hookInput.tool_input !== null && typeof hookInput.tool_input === 'object' ? /** @type {Record<string, unknown>} */ (hookInput.tool_input) : {};
    return JSON.stringify(keepPoll(toolInput, `This poll was NOT shown to the owner: the SDS poll check failed (${message}). Tell the owner the plugin's poll check is broken.`, null));
  }
};

/**
 * Hook mode before Write, Edit, MultiEdit, NotebookEdit, Bash, PowerShell and AskUserQuestion:
 * - SDS files are written only through the plugin's write, append and edit commands, which run the SDS write check;
 *   Write and Edit into SDS, and any other shell command that writes into an SDS folder, are refused;
 * - every poll is shown as the plugin rebuilds it in the SDS format, or kept from the owner with a note to the agent
 *   (poll.mjs).
 * Its own failure never blocks a call, and the owner sees a one-line notice instead; a poll it could not check is
 * kept from the owner.
 * @param {import('./shared.mjs').CommandContext} context
 * @returns {import('./shared.mjs').CommandResult}
 */
export const runPreToolUse = (context) => {
  const hookInput = parseHookInput(context.stdinText);
  if (hookInput.tool_name === ASK_TOOL) return succeed(pollAnswerOrKept(hookInput, context));
  try {
    if (writesSdsFile(hookInput, context.locations)) return succeed(JSON.stringify(renderUseCommands(context.scriptPath)));
    const shellRefusal = checkShellWrite({
      toolName: hookInput.tool_name,
      toolInput: hookInput.tool_input,
      cwd: hookInput.cwd,
      locations: context.locations,
    });
    if (shellRefusal !== null) return succeed(JSON.stringify(renderShellRefusal(shellRefusal, describeSdsFileCommands(context.scriptPath))));
    return succeed('');
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    return succeed(JSON.stringify({ systemMessage: `The SDS write check failed and let the call through unchecked: ${message}` }));
  }
};
