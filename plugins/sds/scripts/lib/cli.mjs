import path from 'node:path';
import { parseArgs } from 'node:util';
import { runIgnore } from './commands/ignore.mjs';
import { runInit } from './commands/init.mjs';
import { runLanguage } from './commands/language.mjs';
import { runLink } from './commands/link.mjs';
import { runMigrate } from './commands/migrate.mjs';
import { runPostToolUse } from './commands/post-tool-use.mjs';
import { runPreToolUse } from './commands/pre-tool-use.mjs';
import { runPromptContext } from './commands/prompt-context.mjs';
import { runAppend, runEdit, runWrite } from './commands/sds-file.mjs';
import { runStop } from './commands/stop.mjs';
import { runSubagentStop } from './commands/subagent-stop.mjs';
import { runRole } from './commands/role.mjs';
import { runSessionStart } from './commands/session-start.mjs';
import { runStatus } from './commands/status.mjs';
import { SdsError } from './errors.mjs';
import { resolveLocations } from './locations.mjs';

/** @type {Record<string, (context: import('./commands/shared.mjs').CommandContext) => import('./commands/shared.mjs').CommandResult>} */
const COMMANDS = {
  'session-start': runSessionStart,
  'pre-tool-use': runPreToolUse,
  'post-tool-use': runPostToolUse,
  'prompt-context': runPromptContext,
  stop: runStop,
  'subagent-stop': runSubagentStop,
  write: runWrite,
  append: runAppend,
  edit: runEdit,
  status: runStatus,
  init: runInit,
  link: runLink,
  ignore: runIgnore,
  migrate: runMigrate,
  role: runRole,
  language: runLanguage,
};

const OPTIONS = /** @type {const} */ ({
  cwd: { type: 'string' },
  json: { type: 'boolean' },
  new: { type: 'boolean' },
  key: { type: 'string' },
  all: { type: 'boolean' },
  replace: { type: 'boolean' },
});

const USAGE =
  'sds.mjs session-start | pre-tool-use | post-tool-use | prompt-context | stop | subagent-stop | write <file> [--replace] | append <file> | edit <file> [--all] (text on stdin) | status [--json] | init [--json] | link <key> | link --new <key> | ignore | migrate --key <key> | role "<role>" | language [en|uk|ru], each with optional --cwd <dir>';

/** @param {string} message @returns {import('./commands/shared.mjs').CommandResult} */
const fail = (message) => ({ exitCode: 1, stdout: '', stderr: `${message.replace(/\s*\n\s*/g, ' ')}\n` });

/** @param {unknown} error */
const isArgumentError = (error) =>
  error instanceof Error && 'code' in error && typeof error.code === 'string' && error.code.startsWith('ERR_PARSE_ARGS');

/**
 * Runs one command. Everything it needs comes in, so tests run it in-process.
 * @param {{ argv: string[], stdinText?: string, env: Record<string, string | undefined>, processCwd: string, scriptPath: string, now?: Date }} input
 * @returns {import('./commands/shared.mjs').CommandResult}
 */
export const runCli = ({ argv, stdinText = '', env, processCwd, scriptPath, now = new Date() }) => {
  const [commandName, ...args] = argv;
  const command = commandName !== undefined && Object.hasOwn(COMMANDS, commandName) ? COMMANDS[commandName] : null;
  if (command === null) return fail(`Unknown command "${commandName ?? ''}". Usage: ${USAGE}`);
  try {
    const { values, positionals } = parseArgs({ args, options: OPTIONS, allowPositionals: true, strict: true });
    return command({
      locations: resolveLocations(env),
      cwd: values.cwd === undefined ? path.resolve(processCwd) : path.resolve(processCwd, values.cwd),
      cwdGiven: values.cwd !== undefined,
      options: values,
      positionals,
      stdinText,
      scriptPath,
      now,
    });
  } catch (error) {
    if (error instanceof SdsError) return fail(error.message);
    if (isArgumentError(error)) return fail(`${error instanceof Error ? error.message : String(error)} Usage: ${USAGE}`);
    throw error;
  }
};
