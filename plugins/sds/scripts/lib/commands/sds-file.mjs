import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { SdsError } from '../errors.mjs';
import { isDirectory } from '../fs-utils.mjs';
import { toCommandPath } from '../normalize.mjs';
import { checkSdsWrite, describeRefusal, locateSdsFile } from '../write-check.mjs';
import { succeed } from './shared.mjs';

/**
 * write, append and edit: how an agent writes an SDS file from the Bash tool. The text comes on stdin (a quoted
 * heredoc), every write passes the same SDS write check as Write and Edit, and a shell call stays one folded line in
 * the owner's chat instead of a full diff.
 */

const REPLACEMENT_CHARACTER = '�';
const OLD_MARK = /^<{7} OLD\s*$/u;
const SEPARATOR_MARK = /^={7}\s*$/u;
const NEW_MARK = /^>{7} NEW\s*$/u;
const CRLF = '\r\n';
const TASK_FILE_NAME = 'task.md';
const TASK_FILE_PATH = /^(?<folder>(?:features\/[^/]+|cross-cutting)\/tasks\/[^/]+)\/(?<file>.+)$/u;

/** @typedef {{ oldText: string, newText: string }} Replacement */

/** @param {string} scriptPath */
export const describeSdsFileCommands = (scriptPath) => {
  const script = `node "${toCommandPath(scriptPath)}"`;
  return `Write SDS files only from the Bash tool: ${script} write|append|edit <file> <<'EOF' … EOF (checked, kept out of the owner's chat; Write and Edit into SDS are refused). write makes new files and folders (--replace rewrites); edit takes blocks "<<<<<<< OLD", old text, "=======", new text, ">>>>>>> NEW".`;
};

/** @param {string} filePath @param {string} cwd */
const resolveFilePath = (filePath, cwd) => {
  const expanded = filePath === '~' || filePath.startsWith('~/') || filePath.startsWith('~\\') ? path.join(os.homedir(), filePath.slice(1)) : filePath;
  return path.resolve(cwd, expanded);
};

/** @param {string} filePath */
const readTextOrNull = (filePath) => {
  try {
    return fs.readFileSync(filePath, 'utf8');
  } catch {
    return null;
  }
};

const MARKER_IN_TEXT =
  'edit: the text holds a marker line ("<<<<<<< OLD", "=======" or ">>>>>>> NEW") or text outside the blocks; edit a smaller piece that has no such line.';

/** Blocks of old and new text. A marker line inside a block, or text outside the blocks, is refused: guessing would corrupt the file. @param {string} text */
const parseReplacements = (text) => {
  /** @type {Replacement[]} */
  const replacements = [];
  /** @type {{ part: 'old' | 'new', oldLines: string[], newLines: string[] } | null} */
  let block = null;
  for (const line of text.split(/\r?\n/u)) {
    if (block === null) {
      if (OLD_MARK.test(line)) block = { part: 'old', oldLines: [], newLines: [] };
      else if (line.trim() !== '') throw new SdsError(MARKER_IN_TEXT);
      continue;
    }
    if (OLD_MARK.test(line)) throw new SdsError(MARKER_IN_TEXT);
    if (SEPARATOR_MARK.test(line)) {
      if (block.part === 'new') throw new SdsError(MARKER_IN_TEXT);
      block = { ...block, part: 'new' };
      continue;
    }
    if (NEW_MARK.test(line)) {
      if (block.part === 'old') throw new SdsError(MARKER_IN_TEXT);
      replacements.push({ oldText: block.oldLines.join('\n'), newText: block.newLines.join('\n') });
      block = null;
      continue;
    }
    if (block.part === 'old') block.oldLines.push(line);
    else block.newLines.push(line);
  }
  if (block !== null) throw new SdsError('edit: a block is not closed; each block is "<<<<<<< OLD", old text, "=======", new text, ">>>>>>> NEW".');
  if (replacements.length === 0) throw new SdsError('edit: no "<<<<<<< OLD … ======= … >>>>>>> NEW" block in the input.');
  return replacements;
};

/** @param {string} text @param {string} part */
const countOccurrences = (text, part) => text.split(part).length - 1;

/** @param {string} currentText @param {Replacement[]} replacements @param {boolean} replaceAll */
const applyReplacements = (currentText, replacements, replaceAll) => {
  const usesCrlf = currentText.includes(CRLF);
  return replacements.reduce((text, { oldText, newText }, index) => {
    const oldPart = usesCrlf ? oldText.replaceAll('\n', CRLF) : oldText;
    const newPart = usesCrlf ? newText.replaceAll('\n', CRLF) : newText;
    if (oldPart === '') throw new SdsError(`edit: block ${index + 1} has empty old text.`);
    const occurrences = countOccurrences(text, oldPart);
    if (occurrences === 0) throw new SdsError(`edit: the old text of block ${index + 1} is not in the file.`);
    if (occurrences > 1 && !replaceAll) {
      throw new SdsError(`edit: the old text of block ${index + 1} occurs ${occurrences} times; add surrounding lines to make it unique, or pass --all.`);
    }
    return replaceAll ? text.replaceAll(oldPart, () => newPart) : text.replace(oldPart, () => newPart);
  }, currentText);
};

/** @param {string} currentText @param {string} addition */
const appendText = (currentText, addition) => {
  const lineBreak = currentText.includes(CRLF) ? CRLF : '\n';
  const needsLineBreak = currentText !== '' && !currentText.endsWith('\n');
  const added = lineBreak === CRLF ? addition.replace(/\r?\n/gu, CRLF) : addition;
  return `${currentText}${needsLineBreak ? lineBreak : ''}${added}`;
};

/** @param {string | null} before @param {string} after */
const describeChange = (before, after) => {
  const beforeLines = before === null ? 0 : before.split('\n').length;
  const afterLines = after.split('\n').length;
  const difference = afterLines - beforeLines;
  return before === null ? `created, ${afterLines} lines` : `${difference >= 0 ? '+' : ''}${difference} lines`;
};

/**
 * @param {'write' | 'append' | 'edit'} mode
 * @param {import('./shared.mjs').CommandContext} context
 * @returns {import('./shared.mjs').CommandResult}
 */
const runSdsFileCommand = (mode, context) => {
  const [filePath, ...rest] = context.positionals;
  if (filePath === undefined || rest.length > 0) throw new SdsError(`Usage: ${mode} <file>${mode === 'edit' ? ' [--all]' : ''}${mode === 'write' ? ' [--replace]' : ''}, the text on stdin.`);
  if (context.stdinText.trim() === '') throw new SdsError(`${mode}: no text on stdin, nothing was written. Pass the text in a quoted heredoc (<<'EOF' … EOF).`);
  if (context.stdinText.includes(REPLACEMENT_CHARACTER)) {
    throw new SdsError(`${mode}: the text arrived broken (not UTF-8). Run the command from the Bash tool with a quoted heredoc, not from PowerShell.`);
  }
  const absolutePath = resolveFilePath(filePath, context.cwd);
  const sdsFile = locateSdsFile(absolutePath, context.locations);
  if (sdsFile === null) throw new SdsError(`${mode}: ${absolutePath} is not inside an SDS folder; these commands write SDS files only.`);
  if (path.basename(sdsFile.sdsDir).startsWith('.')) throw new SdsError(`${mode}: ${absolutePath} is the plugin's own state, written only by its hooks; nothing was written.`);

  const currentText = readTextOrNull(absolutePath);
  if (mode === 'edit' && currentText === null) throw new SdsError(`edit: ${absolutePath} does not exist; create it with write or append.`);
  const isRewrite = mode === 'write' && currentText !== null && currentText.trim() !== '';
  if (isRewrite && context.options.replace !== true) {
    throw new SdsError(`write: ${sdsFile.rel} exists, nothing was written; change it with edit or append, or pass --replace for a full rewrite.`);
  }
  const taskFile = TASK_FILE_PATH.exec(sdsFile.rel)?.groups;
  const isTaskFolderMissing = taskFile !== undefined && taskFile.file !== TASK_FILE_NAME && !isDirectory(path.join(sdsFile.sdsDir, taskFile.folder));
  if (isTaskFolderMissing) throw new SdsError(`${mode}: the task folder ${taskFile?.folder ?? ''} has no task.md yet, nothing was written; write its task.md first.`);
  const textAfter =
    mode === 'write'
      ? context.stdinText
      : mode === 'append'
        ? appendText(currentText ?? '', context.stdinText)
        : applyReplacements(currentText ?? '', parseReplacements(context.stdinText), context.options.all === true);

  const refusal = checkSdsWrite({ toolName: 'Write', toolInput: { file_path: absolutePath, content: textAfter }, locations: context.locations });
  if (refusal !== null) return { exitCode: 1, stdout: '', stderr: `${describeRefusal(refusal)}\n` };
  fs.mkdirSync(path.dirname(absolutePath), { recursive: true });
  fs.writeFileSync(absolutePath, textAfter);
  return succeed(`SDS ${sdsFile.rel}: ${describeChange(currentText, textAfter)}`);
};

/** @param {import('./shared.mjs').CommandContext} context */
export const runWrite = (context) => runSdsFileCommand('write', context);

/** @param {import('./shared.mjs').CommandContext} context */
export const runAppend = (context) => runSdsFileCommand('append', context);

/** @param {import('./shared.mjs').CommandContext} context */
export const runEdit = (context) => runSdsFileCommand('edit', context);
