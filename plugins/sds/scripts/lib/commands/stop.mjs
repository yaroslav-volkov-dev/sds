import fs from 'node:fs';
import path from 'node:path';
import { findScopeProblem, readLastTurn } from '../scope.mjs';
import { findSdsDir } from './find-sds-dir.mjs';
import { parseHookInput, succeed } from './shared.mjs';

export const SCOPE_LOG_FILE = 'scope-log.jsonl';

/** @param {unknown} value */
const stringOrNull = (value) => (typeof value === 'string' && value !== '' ? value : null);

/**
 * Hook mode when the agent stops: in a project with SDS, an answer to a task analysis that gives an estimate without
 * recording the scope in task.md, or is too long, is written to <sdsRoot>/scope-log.jsonl for review. The hook never
 * blocks: the owner has already seen the answer, and a rewrite would show them the same answer twice. Silent outside
 * an SDS project, never fails the stop.
 * @param {import('./shared.mjs').CommandContext} context
 * @returns {import('./shared.mjs').CommandResult}
 */
export const runStop = (context) => {
  try {
    const hookInput = parseHookInput(context.stdinText);
    const transcriptPath = stringOrNull(hookInput.transcript_path);
    if (hookInput.stop_hook_active === true || transcriptPath === null) return succeed('');
    const cwd = context.cwdGiven ? context.cwd : (stringOrNull(hookInput.cwd) ?? context.cwd);
    const sdsDir = findSdsDir({ cwd, locations: context.locations, now: context.now });
    if (sdsDir === null) return succeed('');
    const turn = readLastTurn(transcriptPath);
    const answer = stringOrNull(hookInput.last_assistant_message) ?? turn.texts.at(-1) ?? '';
    const problem = findScopeProblem({ prompt: turn.prompt, answer, commands: turn.commands });
    if (problem === null) return succeed('');
    const entry = { at: context.now.toISOString(), project: path.basename(sdsDir), problem, answerChars: answer.length, transcript: transcriptPath };
    fs.mkdirSync(context.locations.sdsRoot, { recursive: true });
    fs.appendFileSync(path.join(context.locations.sdsRoot, SCOPE_LOG_FILE), `${JSON.stringify(entry)}\n`);
    return succeed('');
  } catch {
    return succeed('');
  }
};
