import fs from 'node:fs';
import { readJsonFile, writeJsonAtomic } from './fs-utils.mjs';
import { sessionFileOf } from './session-files.mjs';

/** @param {string} sdsRoot @param {string} sessionId */
const noteFileOf = (sdsRoot, sessionId) => sessionFileOf(sdsRoot, sessionId, '.feedback.json');

/**
 * What the agent's last answer broke (two ways offered in text), kept for its next answer: the agent gets the note with
 * the owner's next message.
 * @param {string} sdsRoot @param {string} sessionId @param {string | null} note @param {Date} now
 */
export const saveAnswerNote = (sdsRoot, sessionId, note, now) => {
  if (note === null) return;
  writeJsonAtomic(noteFileOf(sdsRoot, sessionId), { note, at: now.toISOString() });
};

/** The note on the last answer, removed once read. @param {string} sdsRoot @param {string} sessionId @returns {string | null} */
export const takeAnswerNote = (sdsRoot, sessionId) => {
  const filePath = noteFileOf(sdsRoot, sessionId);
  const read = readJsonFile(filePath);
  if (read.status !== 'ok') return null;
  fs.rmSync(filePath, { force: true });
  const note = read.data !== null && typeof read.data === 'object' && 'note' in read.data ? read.data.note : null;
  return typeof note === 'string' && note !== '' ? note : null;
};
