import {
  addPendingEdits,
  codeFilesOf,
  listsBehaviourChanges,
  readAgentTranscript,
  SUBAGENT_LIST_REASON,
} from '../agent-edits.mjs';
import { findSdsDir } from './find-sds-dir.mjs';
import { parseHookInput, succeed } from './shared.mjs';

/** @param {unknown} value */
const stringOrNull = (value) => (typeof value === 'string' && value !== '' ? value : null);

/**
 * Hook mode when a subagent stops, in a project with SDS: an agent that edited code files must list its behaviour
 * changes (sent back once if it did not), and its edits are remembered for the session until the lead records its
 * "Behaviour check:" (see the Stop hook). Silent elsewhere, never fails the stop.
 * @param {import('./shared.mjs').CommandContext} context
 * @returns {import('./shared.mjs').CommandResult}
 */
export const runSubagentStop = (context) => {
  try {
    const hookInput = parseHookInput(context.stdinText);
    const agentTranscript = stringOrNull(hookInput.agent_transcript_path);
    const sessionId = stringOrNull(hookInput.session_id);
    if (agentTranscript === null || sessionId === null) return succeed('');
    const cwd = context.cwdGiven ? context.cwd : (stringOrNull(hookInput.cwd) ?? context.cwd);
    if (findSdsDir({ cwd, locations: context.locations, now: context.now }) === null) return succeed('');
    const agent = readAgentTranscript(agentTranscript);
    const files = codeFilesOf(agent.files, context.locations.configRoot);
    if (files.length === 0) return succeed('');
    addPendingEdits(context.locations.sdsRoot, sessionId, files, context.now);
    const report = `${stringOrNull(hookInput.last_assistant_message) ?? ''}\n${agent.structuredText}`;
    if (hookInput.stop_hook_active === true || listsBehaviourChanges(report)) return succeed('');
    return succeed(JSON.stringify({ decision: 'block', reason: SUBAGENT_LIST_REASON }));
  } catch {
    return succeed('');
  }
};
