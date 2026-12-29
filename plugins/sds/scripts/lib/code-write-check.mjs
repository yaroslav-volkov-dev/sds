import os from 'node:os';
import path from 'node:path';
import { codeFilesOf } from './agent-edits.mjs';
import { isDirectory } from './fs-utils.mjs';
import {
  changedFolderOf,
  cmdletPathOf,
  CONTENT_CMDLETS,
  COPY_OR_MOVE,
  destinationOf,
  IN_PLACE_FLAG,
  maskedWordsOf,
  MOVES,
  NULL_DEVICE,
  parseCommand,
  positionalsOf,
  REDIRECT_TARGET,
  SHELL_TOOLS,
  splitCommand,
  TEE,
  unquote,
} from './shell-check.mjs';

/**
 * Whether a tool call writes project code: a file inside a git work tree and outside the Claude config folder. Used
 * to hold code back until the owner presses «Start» in the start poll. The shell is read the way the SDS shell check reads it: redirects,
 * tee, copies and moves, sed -i, the commands that create, change or remove the files they name, patch and git apply.
 * A script run by an interpreter (node, python) is not followed: what it writes cannot be known without running it.
 */

const FILE_TOOLS = new Set(['Write', 'Edit', 'MultiEdit', 'NotebookEdit']);
const CODE_WRITERS = new Set([
  'rm', 'rmdir', 'mkdir', 'md', 'touch', 'truncate', 'unlink', 'del', 'erase', 'rd',
  'out-file', 'set-content', 'add-content', 'clear-content', 'new-item', 'ni', 'remove-item', 'ri', 'rename-item', 'ren',
]);
const SED_SCRIPT_FLAGS = new Set(['-e', '-f', '--expression', '--file']);
const GIT_WRITES = new Set(['apply', 'am']);
/** git options that take a value before the subcommand: `git -C dir apply`. */
const GIT_VALUE_OPTIONS = new Set(['-C', '-c', '--git-dir', '--work-tree']);
const URL = /^[a-z][\w+.-]*:\/\//iu;
const VARIABLE_OR_SUBSTITUTION = /^[$(]/u;
/** A segment that only sets a variable: `S=C:/x`, `export S="…"`, `$s = '…'`; not `S=x node a.js`, which sets it for one command. */
const ASSIGNMENT = /^\s*(?:export\s+)?\$?(?<name>[a-z_]\w*)\s*=\s*(?<value>\$\(.*|\S*)\s*$/isu;
const VARIABLE = /\$(?:\{(\w+)\}|(\w+))/gu;
const GIT_BASH_DRIVE = /^\/([a-z])(?=\/|$)/iu;
const PROBE_NAME = 'file';

/**
 * An absolute path for a word of a command run in `folder`, or null when the word is not a path the check can follow.
 * @param {string} word @param {string | null} folder null when the command moved to a folder that is not known
 */
const resolveWord = (word, folder) => {
  const plain = unquote(word);
  if (plain === '' || plain.startsWith('-') || NULL_DEVICE.test(plain) || URL.test(plain) || VARIABLE_OR_SUBSTITUTION.test(plain)) return null;
  const home = plain === '~' || plain.startsWith('~/') || plain.startsWith('~\\') ? path.join(os.homedir(), plain.slice(1)) : plain;
  const native = process.platform === 'win32' ? home.replace(GIT_BASH_DRIVE, '$1:') : home;
  if (folder === null) return path.isAbsolute(native) ? path.resolve(native) : null;
  return path.resolve(folder, native);
};

/** The word with the variables the command itself has set put in. @param {string} word @param {Map<string, string>} variables */
const withVariables = (word, variables) => word.replace(VARIABLE, (whole, braced, bare) => variables.get(braced ?? bare) ?? whole);

/**
 * A file or folder inside a git work tree. The work tree is looked for from the parent folder, so a folder is checked
 * through a name inside it: the root of a repository is code too.
 * @param {string} word @param {string | null} folder @param {string} configRoot
 */
const isCodeTarget = (word, folder, configRoot) => {
  const resolved = resolveWord(word, folder);
  if (resolved === null) return false;
  const probe = isDirectory(resolved) ? path.join(resolved, PROBE_NAME) : resolved;
  return codeFilesOf([probe], configRoot).length > 0;
};

/** The files sed -i changes: its positionals without the script, which comes first unless -e or -f gives it. @param {string[]} args */
const sedFilesOf = (args) => {
  const scriptGiven = args.some((arg) => SED_SCRIPT_FLAGS.has(arg));
  const positionals = args.filter((arg, index) => !arg.startsWith('-') && !SED_SCRIPT_FLAGS.has(args[index - 1] ?? ''));
  return scriptGiven ? positionals : positionals.slice(1);
};

/** @param {string[]} args */
const gitSubcommandOf = (args) => args.find((arg, index) => !arg.startsWith('-') && !GIT_VALUE_OPTIONS.has(args[index - 1] ?? '')) ?? '';

/**
 * The paths one segment writes, as the words of the command; `.` for commands that write where they run.
 * @param {string} segment @param {(text: string) => string} restore
 * @returns {string[]}
 */
const writtenPathsOf = (segment, restore) => {
  const redirects = [...segment.matchAll(REDIRECT_TARGET)].map((match) => unquote(restore(match.groups?.target ?? '')));
  const { name, args } = splitCommand(maskedWordsOf(segment.replace(REDIRECT_TARGET, ' ')), restore);
  const commandPaths = (() => {
    if (TEE.has(name)) return positionalsOf(args);
    if (COPY_OR_MOVE.has(name)) return MOVES.has(name) ? [destinationOf(args), ...positionalsOf(args)] : [destinationOf(args)];
    if (name === 'sed') return args.some((arg) => IN_PLACE_FLAG.test(arg)) ? sedFilesOf(args) : [];
    if (name === 'patch') return ['.'];
    if (name === 'git') return GIT_WRITES.has(gitSubcommandOf(args)) ? ['.'] : [];
    if (!CODE_WRITERS.has(name)) return [];
    return CONTENT_CMDLETS.has(name) ? [cmdletPathOf(args)] : positionalsOf(args);
  })();
  return [...redirects, ...commandPaths].filter((word) => word !== '');
};

/**
 * Whether a Bash or PowerShell command writes project code. After a `cd` to a folder that cannot be told without running
 * the command (`cd $(mktemp -d)`), relative paths are not taken for code; absolute ones are still checked.
 * @param {{ toolInput: unknown, cwd: string, configRoot: string }} input
 */
const shellWritesCode = ({ toolInput, cwd, configRoot }) => {
  if (toolInput === null || typeof toolInput !== 'object' || !('command' in toolInput)) return false;
  const { command } = toolInput;
  if (typeof command !== 'string' || command === '') return false;
  const { segments, restore } = parseCommand(command);
  const result = segments.reduce(
    (state, { text }) => {
      if (state.writes) return state;
      const assignment = ASSIGNMENT.exec(text)?.groups;
      const variables =
        assignment === undefined
          ? state.variables
          : new Map(state.variables).set(assignment.name ?? '', withVariables(unquote(restore(assignment.value ?? '')), state.variables));
      const folder = changedFolderOf(text, restore);
      if (folder !== null) return { ...state, folder: resolveWord(withVariables(folder, state.variables), state.folder) };
      return { ...state, variables, writes: writtenPathsOf(text, restore).some((word) => isCodeTarget(word, state.folder, configRoot)) };
    },
    { folder: /** @type {string | null} */ (cwd), variables: /** @type {Map<string, string>} */ (new Map()), writes: false },
  );
  return result.writes;
};

/**
 * Whether a call of Write, Edit, MultiEdit, NotebookEdit, Bash or PowerShell writes project code.
 * @param {{ toolName: unknown, toolInput: unknown, cwd: unknown, configRoot: string }} input
 */
export const writesCode = ({ toolName, toolInput, cwd, configRoot }) => {
  if (typeof toolName !== 'string') return false;
  const folder = typeof cwd === 'string' && cwd !== '' ? cwd : process.cwd();
  if (SHELL_TOOLS.has(toolName)) return shellWritesCode({ toolInput, cwd: folder, configRoot });
  if (!FILE_TOOLS.has(toolName) || toolInput === null || typeof toolInput !== 'object') return false;
  const target = 'file_path' in toolInput ? toolInput.file_path : 'notebook_path' in toolInput ? toolInput.notebook_path : null;
  if (typeof target !== 'string' || target === '') return false;
  const resolved = resolveWord(target, folder);
  return resolved !== null && codeFilesOf([resolved], configRoot).length > 0;
};
