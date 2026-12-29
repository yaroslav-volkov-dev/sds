#!/usr/bin/env node
import { text } from 'node:stream/consumers';
import { setTimeout as delay } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';
import { runCli } from './lib/cli.mjs';

/** Claude Code writes the hook input and closes stdin; a manual run with an open stdin must not hang. */
const HOOK_INPUT_WAIT_MS = 3000;
const HOOK_COMMANDS = new Set(['session-start', 'pre-tool-use', 'post-tool-use', 'prompt-context', 'stop', 'subagent-stop', 'write', 'append', 'edit']);

const readHookInput = async () => {
  if (process.stdin.isTTY) return '';
  const reading = text(process.stdin).catch((error) => {
    process.stderr.write(`sds: hook input not read: ${error instanceof Error ? error.message : String(error)}\n`);
    return '';
  });
  const input = await Promise.race([reading, delay(HOOK_INPUT_WAIT_MS, '', { ref: false })]);
  process.stdin.destroy();
  return input;
};

const main = async () => {
  const argv = process.argv.slice(2);
  const stdinText = HOOK_COMMANDS.has(argv[0] ?? '') ? await readHookInput() : '';
  try {
    const result = runCli({
      argv,
      stdinText,
      env: process.env,
      processCwd: process.cwd(),
      scriptPath: fileURLToPath(import.meta.url),
    });
    process.stdout.write(result.stdout);
    process.stderr.write(result.stderr);
    process.exitCode = result.exitCode;
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    process.stderr.write(`sds: unexpected error: ${message.replace(/\s*\n\s*/g, ' ')}\n`);
    process.exitCode = 1;
  }
};

await main();
