import { findScopeProblem, readLastTurn } from '../scope.mjs';
import { findSdsDir } from './find-sds-dir.mjs';
import { parseHookInput, succeed } from './shared.mjs';

/** @param {unknown} value */
const stringOrNull = (value) => (typeof value === 'string' && value !== '' ? value : null);

/**
 * Hook mode when the agent stops: in a project with SDS, an answer to a task analysis goes back once when it gives an
 * estimate without recording the scope in task.md, or is too long. Silent outside an SDS project; never blocks twice
 * in a row, never fails the stop.
 * @param {import('./shared.mjs').CommandContext} context
 * @returns {import('./shared.mjs').CommandResult}
 */
export const runStop = (context) => {
  try {
    const hookInput = parseHookInput(context.stdinText);
    const transcriptPath = stringOrNull(hookInput.transcript_path);
    if (hookInput.stop_hook_active === true || transcriptPath === null) return succeed('');
    const cwd = context.cwdGiven ? context.cwd : (stringOrNull(hookInput.cwd) ?? context.cwd);
    if (findSdsDir({ cwd, locations: context.locations, now: context.now }) === null) return succeed('');
    const turn = readLastTurn(transcriptPath);
    const answer = stringOrNull(hookInput.last_assistant_message) ?? turn.texts.at(-1) ?? '';
    const problem = findScopeProblem({ prompt: turn.prompt, answer, commands: turn.commands });
    return succeed(problem === null ? '' : JSON.stringify({ decision: 'block', reason: problem }));
  } catch {
    return succeed('');
  }
};
