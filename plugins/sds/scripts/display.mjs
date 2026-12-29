#!/usr/bin/env node
import { text } from 'node:stream/consumers';
import { runDisplay } from './lib/display-hook.mjs';

/**
 * The MessageDisplay hook on its own, light entry: it runs for every batch of lines Claude Code shows, so it loads
 * only what it needs.
 */
const main = async () => {
  const stdinText = await text(process.stdin);
  process.stdout.write(runDisplay({ stdinText, env: process.env }));
};

await main();
