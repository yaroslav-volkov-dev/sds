import { checkSdsWrite, renderRefusal } from '../write-check.mjs';
import { parseHookInput, succeed } from './shared.mjs';

/**
 * Hook mode before Write, Edit and MultiEdit: refuses a write into an SDS folder that files work against the rules.
 * Its own failure never blocks a write; the owner sees a one-line notice instead.
 * @param {import('./shared.mjs').CommandContext} context
 * @returns {import('./shared.mjs').CommandResult}
 */
export const runPreToolUse = (context) => {
  try {
    const hookInput = parseHookInput(context.stdinText);
    const refusal = checkSdsWrite({ toolName: hookInput.tool_name, toolInput: hookInput.tool_input, locations: context.locations });
    return succeed(refusal === null ? '' : JSON.stringify(renderRefusal(refusal)));
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    return succeed(JSON.stringify({ systemMessage: `The SDS write check failed and let the write through unchecked: ${message}` }));
  }
};
