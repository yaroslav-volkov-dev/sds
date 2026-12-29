import path from 'node:path';

/**
 * The files the hooks keep per session under `<sdsRoot>/.work-order/`: the note on the last answer, the count of
 * polls kept from the owner, the display state, the SDS mark. Only the hooks write them: SDS folders are not written
 * with Write, Edit or the shell, and the plugin's write commands refuse this folder.
 */

export const WORK_ORDER_DIR = '.work-order';

const UNSAFE_NAME_CHARS = /[^\w.-]/g;

/** @param {string} sdsRoot @param {string} sessionId @param {string} suffix */
export const sessionFileOf = (sdsRoot, sessionId, suffix) => path.join(sdsRoot, WORK_ORDER_DIR, `${sessionId.replace(UNSAFE_NAME_CHARS, '_')}${suffix}`);

/** The mark the prompt hook leaves for a session in an SDS project. @param {string} sdsRoot @param {string} sessionId */
export const sdsMarkOf = (sdsRoot, sessionId) => sessionFileOf(sdsRoot, sessionId, '.sds');
