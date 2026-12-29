import { presentationMarkOf } from './presentation.mjs';

/**
 * What of the agent's text the owner does not see, in an SDS project: every question to the owner and every
 * presentation is a poll (poll.mjs), so text never holds one. A paragraph with a question mark is hidden whole. A
 * presentation is hidden from its first line on: a title «N/M — name», a finding's «Task:» line or a section heading
 * starts holding the text back, and a section heading after a title or a task line, or a second kind of section,
 * makes it a presentation; at the end of a message without one, the text held back is shown. Code, inline code and
 * links do not count. Claude Code shows a message in batches of whole lines; a paragraph is held back until it ends,
 * so it is shown or hidden whole, in its place. The same reading of a whole message tells the Stop hook what was
 * hidden.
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
 * @property {string[]} paragraph the pieces of the paragraph held back, each with its line break
 * @property {string[]} held text held back since the first line that may open a presentation
 * @property {boolean} hidQuestion
 * @property {boolean} hidPresentation
 */

const OPENING_FENCE = /^ {0,3}(?<fence>`{3,}|~{3,})(?<info>.*)$/u;
const CLOSING_FENCE = /^ {0,3}(?<fence>`{3,}|~{3,})\s*$/u;
const BACKTICK = '`';
const INLINE_CODE = /`[^`\n]*`/gu;
const LINK = /\bhttps?:\/\/\S+/gu;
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
  paragraph: [],
  held: [],
  hidQuestion: false,
  hidPresentation: false,
});

/** @param {string} line */
const asksQuestion = (line) => line.replace(INLINE_CODE, '').replace(LINK, '').includes('?');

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

/** The held-back paragraph, shown or hidden whole. @param {DisplayState} state @returns {{ state: DisplayState, shown: string }} */
const flushParagraph = (state) => {
  if (state.paragraph.length === 0) return { state, shown: '' };
  const text = state.paragraph.join('');
  const cleared = { ...state, paragraph: [] };
  const isQuestion = !state.inPresentation && state.paragraph.some((piece) => asksQuestion(lineOf(piece)));
  if (isQuestion) return { state: { ...cleared, hidQuestion: true }, shown: '' };
  return emit(cleared, text);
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
  if (opening !== null) {
    const flushed = flushParagraph(state);
    const next = emit({ ...flushed.state, fence: opening }, piece);
    return { state: next.state, shown: flushed.shown + next.shown };
  }
  if (line.trim() === '') {
    if (state.paragraph.length > 0) return flushParagraph({ ...state, paragraph: [...state.paragraph, piece] });
    return emit(state, piece);
  }
  const marked = state.inPresentation ? state : markLine(state, line);
  return { state: { ...marked, paragraph: [...marked.paragraph, piece] }, shown: '' };
};

/**
 * One batch of a message: what to show in its place, and the state for the next batch. The last batch shows the
 * paragraph held back and the text held back for a presentation that did not come, or hides them.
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
  const flushed = flushParagraph(read.state);
  const held = flushed.state.inPresentation ? '' : flushed.state.held.join('');
  return { state: { ...flushed.state, held: [] }, shown: read.shown + flushed.shown + held };
};

/**
 * What a whole message hid from the owner.
 * @param {string} text @returns {{ question: boolean, presentation: boolean }}
 */
export const hiddenPartsOf = (text) => {
  const { state } = readBatch(newDisplayState(''), text, true);
  return { question: state.hidQuestion, presentation: state.hidPresentation };
};
