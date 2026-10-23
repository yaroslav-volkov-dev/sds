import path from 'node:path';
import { isValidKey, KEY_RULES, pathsEqual, slugifyKey } from './normalize.mjs';

const TABLE_SEPARATOR_ROW = /^\|?\s*:?-+:?\s*(\|\s*:?-+:?\s*)*\|?\s*$/;
const REPOSITORY_SEPARATOR = /;|<br\s*\/?>|\n/i;
const REMOTE_PATH_SEPARATOR = /\s*[·•]\s*/;
const MARKDOWN_LINK = /\[([^\]]*)\]\(([^)]*)\)/g;
const EMPTY_VALUE = /^(?:—|–|-|none|n\/a|no remote|немає|нема)?$/i;
const ABSOLUTE_PATH = /^(?:[a-z]:[\\/]|\/|\\\\|~[\\/]|~$)/i;
const GLOBAL_SDS_FOLDER = /^(.*?)\/?\.claude\/sds\/([^/\s)]+)/i;

const COLUMN_MATCHERS = {
  repositories: /repo|репозитор/i,
  sdsFolder: /sds|folder|тека|папка/i,
  project: /project|проєкт|проект/i,
};
const DEFAULT_COLUMNS = { project: 0, sdsFolder: 1, repositories: 2 };

/**
 * @typedef {{ remote: string | null, localPath: string | null }} IndexRepository
 *
 * @typedef {object} IndexRow
 * @property {number} line
 * @property {string} project
 * @property {string} key
 * @property {boolean} sdsInRepository the SDS folder column points inside a repository
 * @property {IndexRepository[]} repositories
 *
 * @typedef {{ line: number, text: string, reason: string }} IndexProblem
 */

/** @param {string} line */
const isTableRow = (line) => line.trim().startsWith('|');

/** @param {string} line */
const splitCells = (line) =>
  line
    .trim()
    .replace(/^\|/, '')
    .replace(/(?<!\\)\|$/, '')
    .split(/(?<!\\)\|/)
    .map((cell) => cell.trim());

/** @param {string} cell */
const cleanCell = (cell) =>
  cell
    .replace(MARKDOWN_LINK, (_match, text, url) => (url.trim() === '' ? text : url))
    .replaceAll('`', '')
    .replaceAll('**', '')
    .replace(/\\\|/g, '|')
    .trim();

/** @param {string} value @param {string} homeDir */
const expandHome = (value, homeDir) => (value === '~' || /^~[\\/]/.test(value) ? path.join(homeDir, value.slice(1)) : value);

/**
 * @param {string[]} headerCells
 * @returns {{ project: number, sdsFolder: number, repositories: number }}
 */
const findColumns = (headerCells) => {
  const repositories = headerCells.findIndex((cell) => COLUMN_MATCHERS.repositories.test(cell));
  const sdsFolder = headerCells.findIndex((cell, index) => index !== repositories && COLUMN_MATCHERS.sdsFolder.test(cell));
  const project = headerCells.findIndex(
    (cell, index) => index !== repositories && index !== sdsFolder && COLUMN_MATCHERS.project.test(cell),
  );
  const isRecognised = repositories >= 0 && sdsFolder >= 0 && project >= 0;
  return isRecognised ? { project, sdsFolder, repositories } : null;
};

/**
 * @param {string} item
 * @param {string} homeDir
 * @returns {IndexRepository | null}
 */
const parseRepository = (item, homeDir) => {
  const parts = cleanCell(item).split(REMOTE_PATH_SEPARATOR).map((part) => part.trim());
  const valueOrNull = (/** @type {string | undefined} */ value) => (value === undefined || EMPTY_VALUE.test(value) ? null : value);
  if (parts.length >= 2) {
    const localPath = valueOrNull(parts.slice(1).join(' · '));
    return { remote: valueOrNull(parts[0]), localPath: localPath === null ? null : expandHome(localPath, homeDir) };
  }
  const single = valueOrNull(parts[0]);
  if (single === null) return null;
  return ABSOLUTE_PATH.test(single) ? { remote: null, localPath: expandHome(single, homeDir) } : { remote: single, localPath: null };
};

/**
 * Key from the SDS folder column: "~/.claude/sds/<key>/" names a global SDS folder; a ".claude/sds" path
 * anywhere else is an SDS inside a repository, which takes its key from the project name.
 *
 * @param {{ sdsCell: string, projectName: string, homeDir: string, configRoot: string }} input
 * @returns {{ key: string, sdsInRepository: boolean } | { problem: string }}
 */
const readKey = ({ sdsCell, projectName, homeDir, configRoot }) => {
  const folder = cleanCell(sdsCell).replaceAll('\\', '/');
  const globalMatch = GLOBAL_SDS_FOLDER.exec(folder);
  const prefix = globalMatch ? (globalMatch[1].split(/\s+/).pop() ?? '') : null;
  const isGlobalFolder =
    prefix !== null &&
    (prefix === '' || prefix === '~' || pathsEqual(prefix, homeDir) || pathsEqual(`${prefix}/.claude`, configRoot));
  if (globalMatch && isGlobalFolder) {
    const folderName = globalMatch[2];
    return isValidKey(folderName)
      ? { key: folderName, sdsInRepository: false }
      : { problem: `SDS folder name "${folderName}" is not a valid key (${KEY_RULES}); rename the folder and run init again` };
  }
  const sdsInRepository = /\.claude\/sds/i.test(folder);
  const key = slugifyKey(projectName);
  return isValidKey(key) ? { key, sdsInRepository } : { problem: `no key can be made from the project name "${projectName}"` };
};

/**
 * @param {string[]} lines
 * @param {number} headerIndex
 * @returns {number[]} indexes of the data rows of the table whose header is at headerIndex
 */
const dataRowIndexes = (lines, headerIndex) => {
  const lengthOfTable = lines.slice(headerIndex + 2).findIndex((line) => !isTableRow(line));
  const end = lengthOfTable === -1 ? lines.length : headerIndex + 2 + lengthOfTable;
  return Array.from({ length: end - headerIndex - 2 }, (_unused, offset) => headerIndex + 2 + offset);
};

/**
 * @param {{ line: number, text: string, columns: { project: number, sdsFolder: number, repositories: number }, homeDir: string, configRoot: string }} input
 * @returns {{ row: IndexRow } | { problem: IndexProblem }}
 */
const parseRow = ({ line, text, columns, homeDir, configRoot }) => {
  const cells = splitCells(text);
  const projectName = cleanCell(cells[columns.project] ?? '');
  const sdsCell = cells[columns.sdsFolder] ?? '';
  const repositoriesCell = cells[columns.repositories] ?? '';
  if (projectName === '' && cleanCell(sdsCell) === '') {
    return { problem: { line, text: text.trim(), reason: 'neither a project name nor an SDS folder' } };
  }
  const keyRead = readKey({ sdsCell, projectName, homeDir, configRoot });
  if ('problem' in keyRead) return { problem: { line, text: text.trim(), reason: keyRead.problem } };
  const repositories = repositoriesCell
    .split(REPOSITORY_SEPARATOR)
    .map((item) => parseRepository(item, homeDir))
    .filter((repository) => repository !== null);
  return {
    row: { line, project: projectName, key: keyRead.key, sdsInRepository: keyRead.sdsInRepository, repositories },
  };
};

/**
 * Reads the SDS v1 index: markdown tables «project | SDS folder | repositories ("git remote · local path",
 * several separated by ";" or line breaks)».
 *
 * @param {string} text
 * @param {{ homeDir: string, configRoot: string }} options
 * @returns {{ rows: IndexRow[], problems: IndexProblem[] }}
 */
export const parseIndexV1 = (text, { homeDir, configRoot }) => {
  const lines = text.split(/\r?\n/);
  const headerIndexes = lines
    .map((_line, index) => index)
    .filter((index) => isTableRow(lines[index]) && TABLE_SEPARATOR_ROW.test(lines[index + 1] ?? ''));
  const isOnlyTable = headerIndexes.length === 1;
  const parsed = headerIndexes.flatMap((headerIndex) => {
    const columns = findColumns(splitCells(lines[headerIndex])) ?? (isOnlyTable ? DEFAULT_COLUMNS : null);
    if (columns === null) {
      const reason = 'table skipped: its header names no project, SDS folder and repositories columns';
      return [{ problem: { line: headerIndex + 1, text: lines[headerIndex].trim(), reason } }];
    }
    return dataRowIndexes(lines, headerIndex).map((rowIndex) =>
      parseRow({ line: rowIndex + 1, text: lines[rowIndex], columns, homeDir, configRoot }),
    );
  });
  return {
    rows: parsed.flatMap((result) => ('row' in result ? [result.row] : [])),
    problems: parsed.flatMap((result) => ('problem' in result ? [result.problem] : [])),
  };
};
