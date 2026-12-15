import { toCommandPath } from './normalize.mjs';

/** Claude Code caps hook output at 10,000 characters; the rest is kept for safety. */
export const MAX_CONTEXT_LENGTH = 9000;
const MIN_MEMORY_INDEX_BUDGET = 400;
const TRUNCATION_MARK = '\n[... cut to fit the session context]';

/** @type {Record<import('./recognize.mjs').UnknownReason, (candidates: string[]) => string>} */
const UNKNOWN_REASON_TEXT = {
  'no-git': () => 'this folder is not a git repository, and its path is not in the SDS registry',
  'no-commits': () => 'the repository has no commits yet, and neither its remote nor its path is in the SDS registry',
  shallow: () =>
    'the repository is a shallow clone, so its first commit cannot be read, and neither its remote nor its path is in the SDS registry',
  'first-commits-unavailable': () =>
    'the first commits of the repository could not be read in time, and neither its remote nor its path is in the SDS registry',
  'unknown-first-commit': () => 'its first commit, remote and path are all unknown to the SDS registry',
  ambiguous: (candidates) =>
    `its first commit or remote is shared by several SDS projects (${candidates.join(', ')}), and its path does not tell them apart`,
};

/** @param {import('./recognize.mjs').UnknownReason} reason @param {string[]} candidates */
export const describeUnknownReason = (reason, candidates) => UNKNOWN_REASON_TEXT[reason](candidates);

/** @type {Record<import('./recognize.mjs').Signal, string>} */
const SIGNAL_TEXT = {
  'first-commit': "the repository's first commit",
  remote: "the repository's remote",
  path: 'the folder path',
};

/** @param {import('./recognize.mjs').Signal} signal @param {boolean} byPath */
export const describeSignal = (signal, byPath) => (byPath ? `${SIGNAL_TEXT[signal]} and the folder path` : SIGNAL_TEXT[signal]);

/** @param {string} text @param {number} limit */
const cutToLength = (text, limit) =>
  text.length <= limit ? text : `${text.slice(0, Math.max(0, limit - TRUNCATION_MARK.length))}${TRUNCATION_MARK}`;

/** @param {string[] | null} entries */
const describeEntries = (entries) => {
  if (entries === null) return '(the folder does not exist yet; create it with the first record)';
  return entries.length === 0 ? '(empty)' : entries.join(', ');
};

/** @param {string[]} repoLines */
const reposBlock = (repoLines) => (repoLines.length === 0 ? [] : ['Repositories of this project:', ...repoLines]);

/** @param {string | null} coreRules */
const coreBlock = (coreRules) => (coreRules === null ? [] : ['', coreRules.trim()]);

/** The constitution opens the context: it is read before anything else. @param {string | null | undefined} constitution */
const constitutionBlock = (constitution) => (constitution === null || constitution === undefined ? [] : [constitution.trim(), '']);

/** @param {(string | null)[]} lines */
const joinLines = (lines) => cutToLength(lines.filter((line) => line !== null).join('\n'), MAX_CONTEXT_LENGTH);

/**
 * Step 0: the plugin is installed, `init` has not run.
 * @param {{ indexV1Path: string | null, legacySdsDir: string | null }} found
 */
export const renderNotInitialised = ({ indexV1Path, legacySdsDir }) => {
  const findings = [
    indexV1Path === null ? null : `- an SDS v1 index at ${indexV1Path}; init imports its projects;`,
    legacySdsDir === null ? null : `- an SDS inside this repository at ${legacySdsDir}; init leaves it in place.`,
  ].filter((line) => line !== null);
  const findingLines = findings.length === 0 ? ['Nothing from an older SDS setup was found.'] : ['Found:', ...findings];
  return joinLines([
    'SDS (Solo Dev System) plugin: installed, but not set up on this machine yet.',
    ...findingLines,
    'Suggest to the owner, once and briefly, to run /sds:init. Do not set anything up yourself.',
  ]);
};

/**
 * Step 1: the SDS still lives inside the repository.
 * @param {{ legacySdsDir: string, entries: string[] | null, knownKey: string | null, repoLines?: string[], coreRules: string | null, constitution?: string | null, writeCommands?: string | null }} input
 */
export const renderLegacy = ({ legacySdsDir, entries, knownKey, repoLines = [], coreRules, constitution = null, writeCommands = null }) => {
  const migrateNote =
    knownKey === null
      ? 'When the owner wants, /sds:migrate moves it out of the repository to the global SDS folder.'
      : `When the owner wants, /sds:migrate moves it out of the repository; the registry knows this project as "${knownKey}".`;
  return joinLines([
    ...constitutionBlock(constitution),
    'SDS (Solo Dev System) for this project lives inside the repository (the older layout).',
    `- SDS folder: ${legacySdsDir}`,
    `- Contents: ${describeEntries(entries)}`,
    'Keep using that folder as this project\'s SDS for now. It must never be committed.',
    ...(writeCommands === null ? [] : [`- ${writeCommands}`]),
    migrateNote,
    ...reposBlock(repoLines),
    ...coreBlock(coreRules),
  ]);
};

/**
 * @typedef {object} FoundContext
 * @property {string} key
 * @property {string} sdsDir
 * @property {string[] | null} entries
 * @property {string} memoryTarget
 * @property {string} signalText
 * @property {string[]} notes
 * @property {string[]} repoLines the project's repositories with their roles, one line each
 * @property {{ path: string, content: string } | null} memoryIndex included when the memory link was created just now
 * @property {string | null} coreRules
 * @property {string | null} [constitution]
 */

/** @param {FoundContext['memoryIndex']} memoryIndex @param {number} budget */
const memoryIndexBlock = (memoryIndex, budget) => {
  if (memoryIndex === null) return [];
  const heading = `Memory index (${memoryIndex.path}), included because Claude Code may have read the memory folder before it was linked:`;
  const tooSmall = budget - heading.length < MIN_MEMORY_INDEX_BUDGET;
  if (tooSmall) return ['', `The memory folder was linked just now: read ${memoryIndex.path} before relying on memory.`];
  return ['', heading, cutToLength(memoryIndex.content.trim(), budget - heading.length - 2)];
};

/** Step 6: the project is recognised. @param {FoundContext} context */
export const renderFound = ({ key, sdsDir, entries, memoryTarget, signalText, notes, repoLines, memoryIndex, coreRules, constitution = null }) => {
  const mainLines = [
    ...constitutionBlock(constitution),
    `SDS (Solo Dev System) for this project: "${key}", recognised by ${signalText}.`,
    `- SDS folder: ${sdsDir} (outside the repository; never copy or link it into the repository)`,
    `- Contents: ${describeEntries(entries)}`,
    `- Auto memory: ${memoryTarget}`,
    ...notes.map((note) => `- ${note}`),
    ...reposBlock(repoLines),
    ...coreBlock(coreRules),
  ];
  const usedLength = mainLines.join('\n').length;
  const memoryLines = memoryIndexBlock(memoryIndex, MAX_CONTEXT_LENGTH - usedLength - 2);
  return joinLines([...mainLines, ...memoryLines]);
};

/**
 * Keys that look like the folder name come first: they are the likely answers.
 * @param {string[]} keys @param {string} folderName
 */
const rankKeys = (keys, folderName) => {
  const folder = folderName.toLowerCase();
  const resembles = (/** @type {string} */ key) => folder.includes(key) || key.includes(folder);
  return [...keys.filter(resembles), ...keys.filter((key) => !resembles(key))];
};

/**
 * Step 7: ask the owner one question, then run one command. A folder that is no repository may be no project at all
 * (Downloads, the desktop): Claude looks at it first and asks only about a project.
 * @param {{ reason: import('./recognize.mjs').UnknownReason, candidates: string[], keys: string[], root: string, folderName: string, scriptPath: string, mayBeNoProject?: boolean }} input
 */
export const renderUnknown = ({ reason, candidates, keys, root, folderName, scriptPath, mayBeNoProject = false }) => {
  const command = `node "${toCommandPath(scriptPath)}"`;
  const cwdOption = `--cwd "${toCommandPath(root)}"`;
  const offeredKeys = candidates.length > 0 ? candidates : rankKeys(keys, folderName);
  const keyLine =
    offeredKeys.length === 0
      ? '- there are no SDS projects on this machine yet, so the options are only the two below;'
      : `- the existing SDS project${offeredKeys.length === 1 ? '' : 's'} ${offeredKeys.map((key) => `"${key}"`).join(', ')}${candidates.length > 0 ? ' (only these: they share this repository\'s first commit or remote)' : ''};`;
  return joinLines([
    `SDS (Solo Dev System) plugin: this folder (${root}) is not linked to an SDS project, because ${describeUnknownReason(reason, candidates)}.`,
    '',
    mayBeNoProject
      ? 'It may be no project at all (Downloads, the desktop, a folder of documents or media). First look at what is in it, and decide yourself: only when it holds the code or the working files of a product, an app, a site or a piece of work for a client, ask the question below. Otherwise say nothing about SDS, ask nothing and run nothing.'
      : null,
    `${mayBeNoProject ? 'For a project: before' : 'Before'} any other work, ask the owner ONE question with the AskUserQuestion tool: "Which SDS project does this folder belong to?", with that reason in the question text. Options:`,
    keyLine,
    '- "New project": then ask for a short key (lowercase letters, digits and dashes, 1-64 characters, no dash at either end), suggesting one from the folder or repository name;',
    '- "No SDS for this project".',
    'AskUserQuestion takes at most 4 options and adds a free-text answer itself: when the keys do not fit, offer the most likely ones and list the rest in the question text.',
    '',
    'Then run exactly one command with the Bash tool:',
    offeredKeys.length === 0 ? null : `- existing project <key>: ${command} link <key> ${cwdOption}`,
    `- new project <key>: ${command} link --new <key> ${cwdOption}`,
    `- no SDS: ${command} ignore ${cwdOption}`,
    'On exit code 1, quote the one-line error to the owner. After the command succeeds, the plugin recognises this folder by itself; load the sds:rules skill before writing any SDS file in this session.',
  ]);
};

/** @param {string} message */
export const renderFailure = (message) =>
  joinLines([`SDS (Solo Dev System) plugin: ${message}`, 'Tell the owner briefly; /sds:status shows what the plugin sees.']);
