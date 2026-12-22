import fs from 'node:fs';
import path from 'node:path';
import { readJsonFile, writeJsonAtomic } from './fs-utils.mjs';
import { normalizePath } from './normalize.mjs';

/**
 * Code changed by agents is checked by the lead before the owner sees it (sds:delegate): an implementer lists its
 * behaviour changes, the lead reads every diff against the old version and records a "Behaviour check:" line in the
 * task's logbook. An agent left alone rebuilds working behaviour nobody asked to change; its own summary leaves such
 * changes out, so the check is the lead's, and these hooks make sure it is not skipped.
 */

const EDIT_TOOLS = new Set(['Edit', 'Write', 'MultiEdit', 'NotebookEdit']);
const BEHAVIOUR_LIST = /behaviou?r\s*changes|behaviou?rChanges|измен\p{L}*\s+поведени|змін\p{L}*\s+поведінк/iu;
const BEHAVIOUR_CHECK_RECORD = /sds\.mjs["']?\s+(?:write|append|edit)\b[\s\S]*Behaviou?r check:/u;
const WAITED_TASK_TYPES = new Set(['subagent', 'workflow', 'teammate']);
export const AGENT_EDITS_DIR = '.agent-edits';

export const SUBAGENT_LIST_REASON = [
  'You changed code. Before you finish, end your report with a section "Behaviour changes": every change to existing behaviour you made, one line each, `file · before · after · which item of the task asks for it`, or "none".',
  'A change that no item asks for is not kept: if you made one, undo it now and name it under "Questions" instead.',
].join(' ');

/** @param {string[]} files */
export const leadCheckReason = (files) =>
  [
    `Agents changed code in this session and the change is not checked yet (${files.length} file${files.length === 1 ? '' : 's'}, e.g. ${files.slice(0, 3).join(', ')}).`,
    "Before the result goes to the owner (sds:delegate, step 4): read every changed existing file against the old version, trace each changed piece of old behaviour to an item of the task, revert what nobody asked for, then append to the task's logbook.md a line starting \"Behaviour check:\" with what was read, what was reverted and what goes to the owner as a question.",
    'If this check was already done for these edits, record that line now.',
  ].join(' ');

/** @param {unknown} content */
const blocksOf = (content) => (Array.isArray(content) ? content : []);

/**
 * Files an agent edited with the file tools, and the text of its structured answers.
 * @param {string} transcriptPath
 * @returns {{ files: string[], structuredText: string }}
 */
export const readAgentTranscript = (transcriptPath) =>
  fs
    .readFileSync(transcriptPath, 'utf8')
    .split('\n')
    .reduce(
      (read, line) => {
        if (line.trim() === '') return read;
        let entry;
        try {
          entry = JSON.parse(line);
        } catch {
          return read;
        }
        if (entry?.type !== 'assistant') return read;
        return blocksOf(entry.message?.content)
          .filter((block) => block?.type === 'tool_use')
          .reduce((acc, block) => {
            if (block.name === 'StructuredOutput') return { ...acc, structuredText: `${acc.structuredText}\n${JSON.stringify(block.input ?? {})}` };
            const target = block.input?.file_path ?? block.input?.notebook_path;
            return EDIT_TOOLS.has(block.name) && typeof target === 'string' ? { ...acc, files: [...acc.files, target] } : acc;
          }, read);
      },
      /** @type {{ files: string[], structuredText: string }} */ ({ files: [], structuredText: '' }),
    );

/** @param {string} filePath */
const isInGitWorkTree = (filePath) => {
  const start = path.dirname(path.resolve(filePath));
  const climb = (/** @type {string} */ folder) => {
    if (fs.existsSync(path.join(folder, '.git'))) return true;
    const parent = path.dirname(folder);
    return parent === folder ? false : climb(parent);
  };
  return climb(start);
};

/**
 * Code files: inside a git work tree and outside the Claude config folder (SDS, memory, plans, scratch notes there).
 * @param {string[]} files @param {string} configRoot
 */
export const codeFilesOf = (files, configRoot) => {
  const config = `${normalizePath(configRoot)}/`;
  return [...new Set(files)].filter((file) => !`${normalizePath(path.resolve(file))}/`.startsWith(config) && isInGitWorkTree(file));
};

/** @param {string} text */
export const listsBehaviourChanges = (text) => BEHAVIOUR_LIST.test(text);

/** @param {string[]} commands */
export const recordsBehaviourCheck = (commands) => commands.some((command) => BEHAVIOUR_CHECK_RECORD.test(command));

/** @param {unknown} tasks */
export const isWaitingForAgents = (tasks) =>
  Array.isArray(tasks) && tasks.some((task) => WAITED_TASK_TYPES.has(task?.type) && task?.status !== 'completed' && task?.status !== 'failed' && task?.status !== 'killed');

/** @param {string} sdsRoot @param {string} sessionId */
const stateFileOf = (sdsRoot, sessionId) => path.join(sdsRoot, AGENT_EDITS_DIR, `${sessionId.replace(/[^\w.-]/g, '_')}.json`);

/**
 * @param {string} sdsRoot @param {string} sessionId
 * @returns {{ files: string[] } | null}
 */
export const readPendingEdits = (sdsRoot, sessionId) => {
  const read = readJsonFile(stateFileOf(sdsRoot, sessionId));
  if (read.status !== 'ok' || read.data === null || typeof read.data !== 'object' || !('files' in read.data)) return null;
  const { files } = read.data;
  return Array.isArray(files) && files.length > 0 ? { files: files.filter((file) => typeof file === 'string') } : null;
};

/** @param {string} sdsRoot @param {string} sessionId @param {string[]} files @param {Date} now */
export const addPendingEdits = (sdsRoot, sessionId, files, now) => {
  const known = readPendingEdits(sdsRoot, sessionId)?.files ?? [];
  fs.mkdirSync(path.join(sdsRoot, AGENT_EDITS_DIR), { recursive: true });
  writeJsonAtomic(stateFileOf(sdsRoot, sessionId), { files: [...new Set([...known, ...files])], updatedAt: now.toISOString() });
};

/** @param {string} sdsRoot @param {string} sessionId */
export const clearPendingEdits = (sdsRoot, sessionId) => fs.rmSync(stateFileOf(sdsRoot, sessionId), { force: true });
