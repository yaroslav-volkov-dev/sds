import fs from 'node:fs';
import path from 'node:path';
import { isDirectory } from './fs-utils.mjs';
import { normalizePath } from './normalize.mjs';

/**
 * Checks a Write or Edit into an SDS folder before Claude Code runs it: tasks, features and scopes are filed only
 * under a feature map, a task holds one change, and a cross-cutting task names its one mechanism. Only problems the
 * write brings in count, so files written before these rules can still be edited.
 */

const WRITE_TOOLS = new Set(['Write', 'Edit', 'MultiEdit']);
const LEGACY_SDS_SEGMENT = '/.claude/sds/';
const MAP_PATH = 'features/index.md';
const TASK_FILE_NAME = 'task.md';
const SCOPES_FOLDER = 'scopes/';
const TASK_PATH = /^(?:features\/(?<feature>[^/]+)|cross-cutting)\/tasks\/(?<task>[^/]+)\/(?<file>.+)$/u;
const FEATURE_FILE_PATH = /^features\/(?<feature>[^/]+)(?:\/feature\.md|\.md)$/u;
const TASK_NUMBER_PREFIX = /^\d+-/u;
const ROADMAP_FILE = /^(?:roadmap\.md|roadmaps\/.+)$/u;
const ROADMAP_FILE_NAME = 'roadmap.md';
const ROADMAPS_FOLDER = /(?:^|\/)roadmaps\//u;
const MARKDOWN_EMPHASIS = /[*_`]/gu;
const SIZE_FIELD = /(?<![\p{L}\p{N}])(?:size|размер|розмір)\s*:\s*(?<size>extra[\s-]+large|small|medium|large)(?![\p{L}\p{N}])/iu;
const RISK_FIELD = /(?<![\p{L}\p{N}])(?:risk|риск|ризик)\s*:\s*(?:safe|sensitive|critical)(?![\p{L}\p{N}])/iu;
const EXTRA_LARGE = 'extra large';

const PLAN_TABLE_MIN_ROWS = 2;
const PLAN_SECTION_MAX_LINES = 3;
const MIN_BRANCHES_FOR_SPLIT = 2;

/** Whole words in any script: JavaScript's \b knows only Latin letters. @param {string} alternatives */
const wordPattern = (alternatives) => new RegExp(`(?<![\\p{L}\\p{N}])(?:${alternatives})(?![\\p{L}\\p{N}])`, 'iu');

const STREAM_WORD = wordPattern(
  'streams?|пот[іо]к\\p{L}*|waves?|хвил\\p{L}*|волн\\p{L}*|groups?|груп\\p{L}*|agents?|агент\\p{L}*|sessions?|сесі\\p{L}*|сесси\\p{L}*',
);
const TASK_WORD = wordPattern('(?:sub-?)?tasks?|задач\\p{L}*|підзадач\\p{L}*|подзадач\\p{L}*|items?|пункт\\p{L}*|parts?|частин\\p{L}*');
const STATUS_WORD = wordPattern('status(?:es)?|статус\\p{L}*|стан');
const PLAN_WORD = wordPattern(
  'plans?|план\\p{L}*|order|порядок\\p{L}*|phases?|фаз\\p{L}*|streams?|пот[іо]к\\p{L}*|parallel\\p{L}*|паралел\\p{L}*|паралл\\p{L}*|waves?|хвил\\p{L}*|волн\\p{L}*',
);
const SOURCE_WORD = wordPattern(
  'audits?|аудит\\p{L}*|reviews?|ревью|fixes|edits|bugs|правк\\p{L}*|баг\\p{L}*|пункт\\p{L}*|cards?|картк\\p{L}*|findings?|items|todos?|\\d{4}-\\d{2}-\\d{2}',
);
const BRANCH_NAME = /(?<![\p{L}\p{N}/_.-])(?:feat|feature|fix|bugfix|hotfix|chore|refactor|release)\/[\p{L}\p{N}._/-]+/giu;
const ITEM_NUMBER_RUN = /(?<![\d.,])\d{1,3}(?:\s*,\s*\d{1,3}){3,}(?![\d.])/u;
const HEADING = /^(?<marks>#{1,6})\s+(?<title>.+?)\s*#*\s*$/u;

const ONE_CHANGE_LABELS = ['одна зміна, бо', 'одно изменение, потому что', 'one change because'];
const CROSS_CUTTING_LABELS = ['чому наскрізна', 'почему сквозная', 'why cross-cutting'];

const CHECKLIST =
  'One task or several: it is several tasks if any answer is yes. Could one item be merged and deployed without another? Could the client approve, postpone or drop one item alone? Does each item have its own estimate or done check? Do the items change different features? Is the name a source (an audit, a card, a list, a date) rather than one change? Would it need more than one branch?';
const OVERRIDE_HINT =
  'If this really is one change, add the line "Одна зміна, бо: <why>" (Russian "Одно изменение, потому что: …", English "One change because: …").';

/**
 * @typedef {{ id: string, overridable: boolean, message: string }} Finding
 * @typedef {{ sdsDir: string, rel: string }} SdsFile
 * @typedef {{ rel: string, findings: Finding[] }} Refusal
 */

/** @type {Record<string, Finding>} */
const FINDINGS = {
  noMap: {
    id: 'no-feature-map',
    overridable: false,
    message:
      'There is no feature map: features/index.md is missing. Make the map first (sds:rules, "features/"), show it to the owner, then file features, tasks and scopes under it.',
  },
  misplacedTaskFile: {
    id: 'task-outside-tasks-folder',
    overridable: false,
    message:
      'A task.md lives only in features/<feature>/tasks/<NN-task>/ or cross-cutting/tasks/<NN-task>/. Tasks gathered by one goal (an audit, a client list) are a scope: scopes/<NN-scope>/scope.md links to them.',
  },
  crossCuttingWithoutReason: {
    id: 'cross-cutting-without-mechanism',
    overridable: false,
    message:
      'A cross-cutting task is one mechanism applied across the whole product (one access check for all routes). Its task.md names it in a line "Чому наскрізна: <the mechanism>" (Russian "Почему сквозная: …", English "Why cross-cutting: …"). Independent fixes are not cross-cutting: file each under the feature it changes and gather them in a scope.',
  },
  streamTable: {
    id: 'split-table-in-task',
    overridable: false,
    message:
      "task.md has a table that splits work by stream, group, wave, agent or session. The phases of one big task go to its roadmap.md; separate tasks go to their own folders.",
  },
  taskStatusTable: {
    id: 'task-list-in-task',
    overridable: false,
    message:
      "task.md has a table of several tasks or items with statuses. Those are separate tasks: file each under its feature and gather them in a scope's scope.md. A task's own status is one line at the top of its task.md.",
  },
  planSection: {
    id: 'plan-in-task',
    overridable: false,
    message:
      "task.md has a plan section (plan, order, phases, streams, waves) longer than three lines. The plan of one task goes to its roadmap.md.",
  },
  noEstimate: {
    id: 'task-without-estimate',
    overridable: false,
    message:
      'A new task.md names its size and risk in one line: "Size: <Small | Medium | Large | Extra Large> · Risk: <Safe | Sensitive | Critical> — <why>". The size decides how the work goes, and the stricter of the two decides how it is checked (sds:rules, "Size and risk").',
  },
  misplacedRoadmap: {
    id: 'misplaced-roadmap',
    overridable: false,
    message: 'A roadmap lives in the folder of its Extra Large task: features/<feature>/tasks/<NN-task>/roadmap.md.',
  },
  roadmapNotExtraLarge: {
    id: 'roadmap-without-extra-large',
    overridable: false,
    message:
      'Only an Extra Large task has a roadmap: its task.md says "Size: Extra Large". A smaller task is done without phases. If the task turned out bigger, agree the new size with the owner and change the Size line of task.md first.',
  },
  severalBranches: {
    id: 'several-branches',
    overridable: true,
    message: 'task.md names two or more branches. One task is one change, delivered on one branch.',
  },
  itemNumberRun: {
    id: 'item-number-run',
    overridable: true,
    message:
      "task.md lists four or more item numbers in a row (like an audit's 1, 2, 3, 5). Items that can ship, wait or be dropped without each other are separate tasks gathered in a scope.",
  },
  sourceName: {
    id: 'task-named-after-source',
    overridable: true,
    message:
      'The task folder is named after a source (an audit, a review, fixes, bugs, a card, items, a date), not after one change. A source that brings several changes is a scope, and each change is a task.',
  },
};

/** @param {string} feature @returns {Finding} */
const featureNotOnMap = (feature) => ({
  id: 'feature-not-on-map',
  overridable: false,
  message: `Feature "${feature}" is not on the map: features/index.md does not name the folder "${feature}". Add the feature to the map first, or file the task under the feature it changes.`,
});

/** @param {string} filePath */
const readTextOrNull = (filePath) => {
  try {
    return fs.readFileSync(filePath, 'utf8');
  } catch {
    return null;
  }
};

/** @param {string} text */
const escapeRegExp = (text) => text.replace(/[.*+?^${}()|[\]\\]/gu, '\\$&');

/** @param {string} mapText @param {string} folder */
const namesFolder = (mapText, folder) =>
  new RegExp(`(?<![\\p{L}\\p{N}_-])${escapeRegExp(folder)}(?![\\p{L}\\p{N}_-])`, 'iu').test(mapText);

/** A line "Label: reason", plain, bold or as a list item, with a reason after the colon. @param {string} text @param {string[]} labels */
const hasLabelledLine = (text, labels) =>
  text.split(/\r?\n/u).some((line) => {
    const plainLine = line.replace(/[*_`]/gu, '').trim().replace(/^[-+]\s+/u, '').toLowerCase();
    return labels.some((label) => plainLine.startsWith(`${label}:`) && plainLine.slice(label.length + 1).trim() !== '');
  });

/**
 * The SDS folder and the path inside it, for a file in the global SDS (`<config>/sds/<key>/`) or in an SDS kept
 * inside a repository (`<repo>/.claude/sds/`); null for any other file.
 * @param {string} filePath @param {import('./locations.mjs').Locations} locations
 * @returns {SdsFile | null}
 */
export const locateSdsFile = (filePath, locations) => {
  const forwardPath = path.resolve(filePath).replaceAll('\\', '/');
  const comparablePath = normalizePath(filePath);
  const globalRoot = normalizePath(locations.sdsRoot);
  if (comparablePath.startsWith(`${globalRoot}/`)) {
    const [key, ...inside] = forwardPath.slice(globalRoot.length + 1).split('/');
    return inside.length === 0 ? null : { sdsDir: path.join(locations.sdsRoot, key), rel: inside.join('/') };
  }
  const legacyIndex = comparablePath.indexOf(LEGACY_SDS_SEGMENT);
  if (legacyIndex === -1) return null;
  return {
    sdsDir: forwardPath.slice(0, legacyIndex + LEGACY_SDS_SEGMENT.length - 1),
    rel: forwardPath.slice(legacyIndex + LEGACY_SDS_SEGMENT.length),
  };
};

/** @param {string | null} text @param {unknown} edit @returns {string | null} */
const applyEdit = (text, edit) => {
  if (edit === null || typeof edit !== 'object') return null;
  const { old_string: oldText, new_string: newText, replace_all: replaceAll } = /** @type {Record<string, unknown>} */ (edit);
  if (typeof oldText !== 'string' || typeof newText !== 'string') return null;
  if (text === null) return oldText === '' ? newText : null;
  if (oldText === '' || !text.includes(oldText)) return null;
  return replaceAll === true ? text.replaceAll(oldText, () => newText) : text.replace(oldText, () => newText);
};

/**
 * The file's text once the tool has run; null when it cannot be told (the tool will then fail on its own).
 * @param {string} toolName @param {Record<string, unknown>} toolInput @param {string | null} currentText
 * @returns {string | null}
 */
const textAfterWrite = (toolName, toolInput, currentText) => {
  if (toolName === 'Write') return typeof toolInput.content === 'string' ? toolInput.content : null;
  const edits = toolName === 'MultiEdit' ? toolInput.edits : [toolInput];
  if (!Array.isArray(edits)) return null;
  return edits.reduce((text, edit, index) => (index > 0 && text === null ? null : applyEdit(text, edit)), currentText);
};

/** @param {string[]} items @param {(item: string) => boolean} predicate */
const leadingRun = (items, predicate) => {
  const end = items.findIndex((item) => !predicate(item));
  return end === -1 ? items : items.slice(0, end);
};

/** @param {string} line */
const isTableLine = (line) => line.trim().startsWith('|');

/** @param {string} line */
const isTableSeparator = (line) => isTableLine(line) && line.includes('-') && /^[\s|:-]+$/u.test(line);

/** @param {string} line */
const splitCells = (line) =>
  line
    .trim()
    .replace(/^\|/u, '')
    .replace(/\|$/u, '')
    .split('|')
    .map((cell) => cell.trim());

/** Markdown tables: the header cells and the number of rows under them. @param {string[]} lines */
const readTables = (lines) =>
  lines.flatMap((line, index) => {
    const isHeader = isTableLine(line) && !isTableSeparator(line) && isTableSeparator(lines[index + 1] ?? '');
    if (!isHeader) return [];
    return [{ header: splitCells(line), rowCount: leadingRun(lines.slice(index + 2), isTableLine).length }];
  });

/** Headings with the number of non-empty lines under them, up to the next heading of the same or a higher level. @param {string[]} lines */
const readSections = (lines) =>
  lines.flatMap((line, index) => {
    const heading = HEADING.exec(line)?.groups;
    if (heading === undefined) return [];
    const level = heading.marks.length;
    const isSectionEnd = (/** @type {string} */ nextLine) => (HEADING.exec(nextLine)?.groups?.marks.length ?? Infinity) <= level;
    const body = leadingRun(lines.slice(index + 1), (nextLine) => !isSectionEnd(nextLine));
    return [{ title: heading.title, bodyLineCount: body.filter((bodyLine) => bodyLine.trim() !== '').length }];
  });

/** @param {string} text */
const withoutEmphasis = (text) => text.replace(MARKDOWN_EMPHASIS, '');

/** The task's size from its "Size: …" line, lower case with single spaces; null when there is none. @param {string} text */
const readSize = (text) => SIZE_FIELD.exec(withoutEmphasis(text))?.groups?.size.toLowerCase().replace(/[\s-]+/gu, ' ') ?? null;

/** @param {string} text */
const hasEstimate = (text) => readSize(text) !== null && RISK_FIELD.test(withoutEmphasis(text));

/** @param {string} text */
const countBranchNames = (text) =>
  new Set((text.match(BRANCH_NAME) ?? []).map((name) => name.replace(/[._/-]+$/u, '').toLowerCase())).size;

/** What a task.md holds that belongs elsewhere. @param {string} text @returns {Finding[]} */
const findTaskContentFindings = (text) => {
  const lines = text.split(/\r?\n/u);
  const tables = readTables(lines).filter((table) => table.rowCount >= PLAN_TABLE_MIN_ROWS);
  const hasSplitTable = tables.some((table) => table.header.some((cell) => STREAM_WORD.test(cell)));
  const hasTaskListTable = tables.some(
    (table) => table.header.some((cell) => TASK_WORD.test(cell)) && table.header.some((cell) => STATUS_WORD.test(cell)),
  );
  const hasPlanSection = readSections(lines).some(
    (section) => PLAN_WORD.test(section.title) && section.bodyLineCount > PLAN_SECTION_MAX_LINES,
  );
  const hasSeveralBranches = countBranchNames(text) >= MIN_BRANCHES_FOR_SPLIT;
  const hasItemNumberRun = ITEM_NUMBER_RUN.test(text);
  return [
    hasSplitTable ? FINDINGS.streamTable : null,
    hasTaskListTable ? FINDINGS.taskStatusTable : null,
    hasPlanSection ? FINDINGS.planSection : null,
    hasSeveralBranches ? FINDINGS.severalBranches : null,
    hasItemNumberRun ? FINDINGS.itemNumberRun : null,
  ].filter((finding) => finding !== null);
};

/**
 * Where a new file sits: a task's file, a misplaced task.md, a feature's own file, a scope's file, a roadmap outside a
 * task folder, or anything else.
 * @param {string} rel
 */
const classifyPlacement = (rel) => {
  const task = TASK_PATH.exec(rel)?.groups;
  if (task !== undefined) return { kind: 'task', feature: task.feature ?? null, task: task.task, file: task.file };
  if (path.posix.basename(rel) === TASK_FILE_NAME) return { kind: 'misplaced-task', feature: null, task: null, file: null };
  const featureFile = rel === MAP_PATH ? undefined : FEATURE_FILE_PATH.exec(rel)?.groups;
  if (featureFile !== undefined) return { kind: 'feature', feature: featureFile.feature, task: null, file: null };
  if (rel.startsWith(SCOPES_FOLDER)) return { kind: 'scope', feature: null, task: null, file: null };
  const isRoadmapOutsideTask = path.posix.basename(rel) === ROADMAP_FILE_NAME || ROADMAPS_FOLDER.test(rel);
  if (isRoadmapOutsideTask) return { kind: 'misplaced-roadmap', feature: null, task: null, file: null };
  return { kind: 'other', feature: null, task: null, file: null };
};

/** @param {string} sdsDir @param {{ feature: string | null, task: string | null }} placement */
const taskFolderOf = (sdsDir, { feature, task }) =>
  feature === null
    ? path.join(sdsDir, 'cross-cutting', 'tasks', task ?? '')
    : path.join(sdsDir, 'features', feature, 'tasks', task ?? '');

/**
 * A new roadmap belongs only to an Extra Large task.
 * @param {string} sdsDir @param {ReturnType<typeof classifyPlacement>} placement
 * @returns {Finding[]}
 */
const findRoadmapFindings = (sdsDir, placement) => {
  const isRoadmap = placement.kind === 'task' && ROADMAP_FILE.test(placement.file ?? '');
  if (!isRoadmap) return [];
  const taskText = readTextOrNull(path.join(taskFolderOf(sdsDir, placement), TASK_FILE_NAME)) ?? '';
  return readSize(taskText) === EXTRA_LARGE ? [] : [FINDINGS.roadmapNotExtraLarge];
};

/**
 * Problems of a file that does not exist yet: filing work without a map, off the map, outside a task folder or
 * without its size and risk, a roadmap outside a task folder, and a roadmap of a task that is not Extra Large.
 * @param {SdsFile} sdsFile @param {string | null} textAfter
 * @returns {Finding[]}
 */
const findPlacementFindings = ({ sdsDir, rel }, textAfter) => {
  const placement = classifyPlacement(rel);
  return [...findRoadmapFindings(sdsDir, placement), ...findFilingFindings(sdsDir, placement, textAfter)];
};

/**
 * @param {string} sdsDir @param {ReturnType<typeof classifyPlacement>} placement @param {string | null} textAfter
 * @returns {Finding[]}
 */
const findFilingFindings = (sdsDir, placement, textAfter) => {
  if (placement.kind === 'misplaced-task') return [FINDINGS.misplacedTaskFile];
  if (placement.kind === 'misplaced-roadmap') return [FINDINGS.misplacedRoadmap];
  if (placement.kind === 'other') return [];

  const isTaskFile = placement.kind === 'task' && placement.file === TASK_FILE_NAME;
  const isNewTask = placement.kind === 'task' && (isTaskFile || !isDirectory(taskFolderOf(sdsDir, placement)));
  const isFiledWork = isNewTask || placement.kind === 'feature' || placement.kind === 'scope';
  if (!isFiledWork) return [];

  const mapText = readTextOrNull(path.join(sdsDir, MAP_PATH));
  if (mapText === null) return [FINDINGS.noMap];

  const isOffMap = placement.feature !== null && !namesFolder(mapText, placement.feature);
  const isCrossCuttingWithoutMechanism = isTaskFile && placement.feature === null && !hasLabelledLine(textAfter ?? '', CROSS_CUTTING_LABELS);
  const isNamedAfterSource = isTaskFile && SOURCE_WORD.test((placement.task ?? '').replace(TASK_NUMBER_PREFIX, ''));
  const isWithoutEstimate = isTaskFile && !hasEstimate(textAfter ?? '');
  return [
    isOffMap && placement.feature !== null ? featureNotOnMap(placement.feature) : null,
    isCrossCuttingWithoutMechanism ? FINDINGS.crossCuttingWithoutReason : null,
    isNamedAfterSource ? FINDINGS.sourceName : null,
    isWithoutEstimate ? FINDINGS.noEstimate : null,
  ].filter((finding) => finding !== null);
};

/**
 * Checks one Write, Edit or MultiEdit call. Returns what it would file against the SDS rules, or null when the
 * call does not touch an SDS folder or brings in nothing wrong.
 * @param {{ toolName: unknown, toolInput: unknown, locations: import('./locations.mjs').Locations }} input
 * @returns {Refusal | null}
 */
export const checkSdsWrite = ({ toolName, toolInput, locations }) => {
  if (typeof toolName !== 'string' || !WRITE_TOOLS.has(toolName)) return null;
  if (toolInput === null || typeof toolInput !== 'object') return null;
  const input = /** @type {Record<string, unknown>} */ (toolInput);
  if (typeof input.file_path !== 'string' || input.file_path === '') return null;
  const sdsFile = locateSdsFile(input.file_path, locations);
  if (sdsFile === null) return null;

  const currentText = readTextOrNull(input.file_path);
  const textAfter = textAfterWrite(toolName, input, currentText);
  const placementFindings = currentText === null ? findPlacementFindings(sdsFile, textAfter) : [];
  const isTaskFile = path.posix.basename(sdsFile.rel) === TASK_FILE_NAME;
  const findingsBefore = isTaskFile && currentText !== null ? findTaskContentFindings(currentText) : [];
  const findingsAfter = isTaskFile && textAfter !== null ? findTaskContentFindings(textAfter) : [];
  const contentFindings = findingsAfter.filter((finding) => !findingsBefore.some((before) => before.id === finding.id));
  const isOverridden = textAfter !== null && hasLabelledLine(textAfter, ONE_CHANGE_LABELS);
  const findings = [...placementFindings, ...contentFindings].filter((finding) => !(finding.overridable && isOverridden));
  return findings.length === 0 ? null : { rel: sdsFile.rel, findings };
};

/** What a refusal tells Claude: the reasons, the one-change hint when it applies, the one-or-several checklist. @param {Refusal} refusal */
export const describeRefusal = ({ rel, findings }) => {
  const reasons = findings.map((finding) => `- ${finding.message}`).join('\n');
  const overrideHint = findings.some((finding) => finding.overridable) ? `\n${OVERRIDE_HINT}` : '';
  return `The SDS write check refused ${rel}, nothing was written:\n${reasons}${overrideHint}\n${CHECKLIST}`;
};

/**
 * The PreToolUse answer: deny, with the reasons for Claude and one line for the owner. Deny, never ask: in bypass
 * mode an ask is skipped for writes under `.claude/`, where every SDS lives.
 * @param {Refusal} refusal
 */
export const renderRefusal = (refusal) => {
  const { rel, findings } = refusal;
  return {
    hookSpecificOutput: {
      hookEventName: 'PreToolUse',
      permissionDecision: 'deny',
      permissionDecisionReason: describeRefusal(refusal),
    },
    systemMessage: `SDS refused a write to ${rel}: ${findings.map((finding) => finding.id).join(', ')}.`,
  };
};
