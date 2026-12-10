import { checkShellWrite, renderShellRefusal } from '../shell-check.mjs';
import { locateSdsFile } from '../write-check.mjs';
import { describeSdsFileCommands } from './sds-file.mjs';
import { parseHookInput, succeed } from './shared.mjs';

const FILE_TOOLS = new Set(['Write', 'Edit', 'MultiEdit']);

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
 * Hook mode before Write, Edit, MultiEdit, Bash and PowerShell: SDS files are written only through the plugin's
 * write, append and edit commands, which run the SDS write check; Write and Edit into SDS, and any other shell
 * command that writes into an SDS folder, are refused. Its own failure never blocks a call; the owner sees a
 * one-line notice instead.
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
    return succeed(shellRefusal === null ? '' : JSON.stringify(renderShellRefusal(shellRefusal, describeSdsFileCommands(context.scriptPath))));
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    return succeed(JSON.stringify({ systemMessage: `The SDS write check failed and let the call through unchecked: ${message}` }));
  }
};
