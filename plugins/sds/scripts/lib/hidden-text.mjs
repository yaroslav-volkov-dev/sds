import { presentationMarkOf } from './presentation.mjs';

/**
 * What of the agent's text the owner does not see, in an SDS project: a task presentation and a review finding are
 * polls (poll.mjs), so text never holds one. A presentation is hidden from its first line on: a title «N/M — name», a
 * finding's «Task:» line or a section heading starts holding the text back, and a section heading after a title or a
 * task line, or a second kind of section, makes it a presentation; at the end of a message without one, the text held
 * back is shown. Code does not count. Claude Code shows a message in batches of whole lines. The same reading of a
 * whole message tells the Stop hook whether a presentation was hidden.
 */

/** @typedef {import('./presentation.mjs').SectionKey} SectionKey */

/**
 * @typedef {object} DisplayState
 * @property {string} messageId
 * @property {number} nextIndex the index of the batch expected next
 * @property {{ marker: string, length: number } | null} fence the open fenced code block
 * @property {boolean} hasOpener a title or a task line was seen
 * @property {SectionKey[]} sections the kinds of section headings seen
 * @property {boolean} inPresentation from here on the message is hidden
 * @property {string[]} held text held back since the first line that may open a presentation
 * @property {boolean} hidPresentation
 */

const OPENING_FENCE = /^ {0,3}(?<fence>`{3,}|~{3,})(?<info>.*)$/u;
const CLOSING_FENCE = /^ {0,3}(?<fence>`{3,}|~{3,})\s*$/u;
const BACKTICK = '`';
const LINE_PIECE = /[^\n]*\n|[^\n]+$/gu;
const MIN_SECTIONS = 2;

/** @param {string} messageId @returns {DisplayState} */
export const newDisplayState = (messageId) => ({
  messageId,
  nextIndex: 0,
  fence: null,
  hasOpener: false,
  sections: [],
  inPresentation: false,
  held: [],
  hidPresentation: false,
});

/** @param {string} piece */
const lineOf = (piece) => piece.replace(/\r?\n$/u, '');

/** @param {DisplayState} state */
const isHolding = (state) => state.hasOpener || state.sections.length > 0;

/** The fence a line opens: a backtick fence's info has no backtick. @param {string} line */
const openingFenceOf = (line) => {
  const groups = OPENING_FENCE.exec(line)?.groups;
  if (groups?.fence === undefined) return null;
  const marker = groups.fence[0];
  if (marker === BACKTICK && (groups.info ?? '').includes(BACKTICK)) return null;
  return { marker, length: groups.fence.length };
};

/** A fence closes with the same marker, at least as long, and nothing after it. @param {string} line @param {{ marker: string, length: number }} fence */
const closesFence = (line, fence) => {
  const closing = CLOSING_FENCE.exec(line)?.groups?.fence;
  return closing !== undefined && closing[0] === fence.marker && closing.length >= fence.length;
};

/** Text that is not hidden: shown at once, or held back while a presentation may be opening. @param {DisplayState} state @param {string} text @returns {{ state: DisplayState, shown: string }} */
const emit = (state, text) => {
  if (state.inPresentation) return { state: { ...state, hidPresentation: true }, shown: '' };
  if (isHolding(state)) return { state: { ...state, held: [...state.held, text] }, shown: '' };
  return { state, shown: text };
};

/**
 * A line that may open a presentation: a title or a task line opens one with any section after it, sections alone
 * make one from two kinds on. Once it is one, the text held back is dropped.
 * @param {DisplayState} state @param {string} line @returns {DisplayState}
 */
const markLine = (state, line) => {
  const mark = presentationMarkOf(line);
  if (mark === null) return state;
  const hasOpener = state.hasOpener || mark.kind !== 'section';
  const sections = mark.kind === 'section' && !state.sections.includes(mark.key) ? [...state.sections, mark.key] : state.sections;
  const isPresentation = (hasOpener && sections.length > 0) || sections.length >= MIN_SECTIONS;
  if (!isPresentation) return { ...state, hasOpener, sections };
  return { ...state, hasOpener, sections, inPresentation: true, held: [], hidPresentation: true };
};

/** @param {DisplayState} state @param {string} piece @returns {{ state: DisplayState, shown: string }} */
const readPiece = (state, piece) => {
  const line = lineOf(piece);
  if (state.fence !== null) {
    const fence = closesFence(line, state.fence) ? null : state.fence;
    return emit({ ...state, fence }, piece);
  }
  const opening = openingFenceOf(line);
  if (opening !== null) return emit({ ...state, fence: opening }, piece);
  if (line.trim() === '' || state.inPresentation) return emit(state, piece);
  return emit(markLine(state, line), piece);
};

/**
 * One batch of a message: what to show in its place, and the state for the next batch. The last batch shows the text
 * held back for a presentation that did not come.
 * @param {DisplayState} state @param {string} delta @param {boolean} isFinal
 * @returns {{ state: DisplayState, shown: string }}
 */
export const readBatch = (state, delta, isFinal) => {
  const read = (delta.match(LINE_PIECE) ?? []).reduce(
    (acc, piece) => {
      const next = readPiece(acc.state, piece);
      return { state: next.state, shown: acc.shown + next.shown };
    },
    { state: { ...state, nextIndex: state.nextIndex + 1 }, shown: '' },
  );
  if (!isFinal) return read;
  const held = read.state.inPresentation ? '' : read.state.held.join('');
  return { state: { ...read.state, held: [] }, shown: read.shown + held };
};

/** Whether a whole message hid a presentation from the owner. @param {string} text */
export const hidesPresentationIn = (text) => readBatch(newDisplayState(''), text, true).state.hidPresentation;
