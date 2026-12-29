import fs from 'node:fs';
import { pauseSync, readJsonFile, writeJsonAtomic } from './fs-utils.mjs';
import { newDisplayState, readBatch } from './hidden-text.mjs';
import { resolveLocations } from './locations.mjs';
import { sdsMarkOf, sessionFileOf } from './session-files.mjs';

/**
 * The MessageDisplay hook: in a session the prompt hook marked as an SDS project, every batch of the agent's text is
 * shown without its questions and presentations (hidden-text.mjs). Outside SDS it prints nothing and Claude Code shows
 * the text as it is. Once the session is known to be in SDS, its own failure hides the batch: the owner never sees what
 * the plugin could not check. Batches of a message are read in their order under a lock, whatever order their hooks
 * run in; the state of a message is removed after its last batch.
 */

const WAIT_STEP_MS = 15;
const MAX_WAIT_MS = 4000;
const STALE_LOCK_MS = 5000;

/** @typedef {import('./hidden-text.mjs').DisplayState} DisplayState */
/** @typedef {{ messageId: string, index: number | null, delta: string, isFinal: boolean }} Batch */

/** @param {string} shown */
const render = (shown) => JSON.stringify({ hookSpecificOutput: { hookEventName: 'MessageDisplay', displayContent: shown } });

/** @param {unknown} data @returns {data is DisplayState} */
const isDisplayState = (data) =>
  data !== null &&
  typeof data === 'object' &&
  'messageId' in data &&
  typeof data.messageId === 'string' &&
  'nextIndex' in data &&
  typeof data.nextIndex === 'number' &&
  'paragraph' in data &&
  Array.isArray(data.paragraph) &&
  'held' in data &&
  Array.isArray(data.held) &&
  'sections' in data &&
  Array.isArray(data.sections);

/** The state saved for this message, or null. @param {string} statePath @param {string} messageId */
const savedStateOf = (statePath, messageId) => {
  const read = readJsonFile(statePath);
  const saved = read.status === 'ok' ? read.data : null;
  return isDisplayState(saved) && saved.messageId === messageId ? saved : null;
};

/** Takes the lock, or clears one left by a process that died with it. @param {string} lockPath */
const tryLock = (lockPath) => {
  try {
    fs.writeFileSync(lockPath, '', { flag: 'wx' });
    return true;
  } catch {
    const lockedAt = fs.statSync(lockPath, { throwIfNoEntry: false })?.mtimeMs ?? Date.now();
    if (Date.now() - lockedAt > STALE_LOCK_MS) fs.rmSync(lockPath, { force: true });
    return false;
  }
};

/**
 * The state this batch is read with: a new one for the first batch, the saved one when it is this batch's turn; null
 * while an earlier batch is not read yet, and 'repeat' for a batch already read.
 * @param {string} statePath @param {Batch} batch @returns {DisplayState | null | 'repeat'}
 */
const stateForBatch = (statePath, batch) => {
  if (batch.index === 0) return newDisplayState(batch.messageId);
  const saved = savedStateOf(statePath, batch.messageId);
  if (batch.index === null) return saved ?? newDisplayState(batch.messageId);
  if (saved === null || saved.nextIndex < batch.index) return null;
  return saved.nextIndex === batch.index ? saved : 'repeat';
};

/**
 * Reads the batch under the session's lock: shown text, or '' when hidden.
 * @param {string} statePath @param {Batch} batch @returns {string | null} null when it is not this batch's turn yet
 */
const readInTurn = (statePath, batch) => {
  const state = stateForBatch(statePath, batch);
  if (state === null) return null;
  if (state === 'repeat') return '';
  const read = readBatch(state, batch.delta, batch.isFinal);
  if (batch.isFinal) fs.rmSync(statePath, { force: true });
  if (!batch.isFinal) writeJsonAtomic(statePath, read.state);
  return read.shown;
};

/**
 * Waits for this batch's turn and the lock. A batch whose turn does not come in MAX_WAIT_MS is hidden, and the
 * message goes on from the next batch.
 * @param {string} statePath @param {Batch} batch @param {number} deadline @returns {string}
 */
const readWhenReady = (statePath, batch, deadline) => {
  const lockPath = `${statePath}.lock`;
  if (tryLock(lockPath)) {
    try {
      const shown = readInTurn(statePath, batch);
      if (shown !== null) return shown;
      if (Date.now() >= deadline) {
        writeJsonAtomic(statePath, { ...newDisplayState(batch.messageId), nextIndex: (batch.index ?? 0) + 1 });
        return '';
      }
    } finally {
      fs.rmSync(lockPath, { force: true });
    }
  }
  pauseSync(WAIT_STEP_MS);
  return readWhenReady(statePath, batch, deadline);
};

/** The hook's input; anything but a JSON object reads as an empty one. @param {string} text @returns {Record<string, unknown>} */
const parsedObjectOf = (text) => {
  try {
    const data = JSON.parse(text);
    return data !== null && typeof data === 'object' && !Array.isArray(data) ? data : {};
  } catch {
    return {};
  }
};

/** @param {Record<string, unknown>} hookInput @returns {Batch} */
const batchOf = (hookInput) => ({
  messageId: typeof hookInput.message_id === 'string' ? hookInput.message_id : '',
  index: typeof hookInput.index === 'number' ? hookInput.index : null,
  delta: typeof hookInput.delta === 'string' ? hookInput.delta : '',
  isFinal: hookInput.final === true,
});

/**
 * @param {{ stdinText: string, env: Record<string, string | undefined> }} input
 * @returns {string} the hook's output
 */
export const runDisplay = ({ stdinText, env }) => {
  const hookInput = parsedObjectOf(stdinText);
  const sessionId = typeof hookInput.session_id === 'string' ? hookInput.session_id : '';
  const { sdsRoot } = resolveLocations(env);
  const isSds = sessionId !== '' && fs.existsSync(sdsMarkOf(sdsRoot, sessionId));
  if (!isSds) return '';
  try {
    const statePath = sessionFileOf(sdsRoot, sessionId, '.display.json');
    return render(readWhenReady(statePath, batchOf(hookInput), Date.now() + MAX_WAIT_MS));
  } catch {
    return render('');
  }
};
