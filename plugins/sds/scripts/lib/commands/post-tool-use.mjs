import { readWorkState, saveWorkState, stateAfterAnswer, takePendingPoll } from '../work-order.mjs';
import { parseHookInput, stringOrNull, succeed } from './shared.mjs';

/** The owner's answers to a poll, as Claude Code reports them: question → the chosen label. @param {unknown} response @returns {[string, string][]} */
const answersOf = (response) => {
  const answers = response !== null && typeof response === 'object' && 'answers' in response ? response.answers : null;
  if (answers === null || typeof answers !== 'object') return [];
  return Object.entries(answers).filter(/** @returns {entry is [string, string]} */ (entry) => typeof entry[1] === 'string');
};

/**
 * Hook mode after AskUserQuestion: the owner's answer to the plugin's own task or start poll, the one the hook before
 * it showed (pre-tool-use.mjs), moves the order of work (work-order.mjs) — «Take it» takes the presented task, «Skip
 * it» brings back the work it put aside, «Start» starts the work. An answer to any other poll moves nothing, whatever
 * its label. Never fails the call.
 * @param {import('./shared.mjs').CommandContext} context
 * @returns {import('./shared.mjs').CommandResult}
 */
export const runPostToolUse = (context) => {
  try {
    const hookInput = parseHookInput(context.stdinText);
    const sessionId = stringOrNull(hookInput.session_id);
    if (sessionId === null || hookInput.tool_name !== 'AskUserQuestion') return succeed('');
    const { sdsRoot } = context.locations;
    const poll = takePendingPoll(sdsRoot, sessionId);
    if (poll === null) return succeed('');
    const answer = answersOf(hookInput.tool_response).find(([question]) => question === poll.question)?.[1];
    if (answer === undefined) return succeed('');
    const before = readWorkState(sdsRoot, sessionId);
    saveWorkState(sdsRoot, sessionId, before, stateAfterAnswer(before, poll, answer), context.now);
    return succeed('');
  } catch {
    return succeed('');
  }
};
