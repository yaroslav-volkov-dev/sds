import path from 'node:path';

/**
 * Refuses a Bash or PowerShell command that writes into an SDS folder. The SDS write check reads what Write and Edit
 * are about to write; after a redirect, sed -i, a script or a copy it cannot tell what a file will hold, so writing
 * through the shell would get past it. Reading SDS through the shell, and sending its text to files elsewhere, passes.
 */

export const SHELL_TOOLS = new Set(['Bash', 'PowerShell']);
const PATH_END = String.raw`(?=[\\/'"\x60\s;|&)]|$)`;
const SDS_IN_CONFIG = new RegExp(String.raw`\.claude[\\/]+sds${PATH_END}`, 'iu');
const SDS_IN_CONFIG_VARIABLE = new RegExp(String.raw`\$(?:\{CLAUDE_CONFIG_DIR\}|CLAUDE_CONFIG_DIR|env:CLAUDE_CONFIG_DIR)[\\/]+sds${PATH_END}`, 'iu');
/** Splits a command into segments and keeps the separators, so a segment knows it reads the previous one through a pipe. */
const SEGMENT_SEPARATOR = /(\|\||&&|[;|\n])/u;
const PIPE = '|';
export const REDIRECT_TARGET = /(?<![\d>&])&?>>?(?!&)\s*(?<target>"[^"]*"|'[^']*'|[^\s;&|<>()]+)/gu;
const HEREDOC_START = /<<-?\s*(?<quote>['"]?)(?<tag>[A-Za-z_][\w-]*)\k<quote>/u;
const HERE_STRING = /@(["'])\r?\n[\s\S]*?\r?\n\1@/gu;
const QUOTED = /"[^"]*"|'[^']*'/gu;
/** Stands for a quoted string or here-string set aside while the command is cut into segments. */
const SET_ASIDE = /\u0000(\d+)\u0000/gu;
/** Stands for a heredoc body, next to the `<<TAG` that starts it. */
const HEREDOC_MARK = /\u0001(\d+)\u0001/gu;
const HEREDOC_MARK_WORD = /^\u0001\d+\u0001$/u;
/** Subshell and script-block brackets around a segment: `(cd x && …)`, `{ … }`; the `{}` of find is kept. */
const ENCLOSING_BRACKETS = /^\s*[({]+|(?<!\{)[)}]+\s*$/gu;
const SHELL_WORD = /"([^"]*)"|'([^']*)'|(\S+)/gu;
const ENV_ASSIGNMENT = /^[A-Za-z_][\w]*=/u;
/** A segment that puts a value into a variable: `SDS=…`, `$p = …`, `for f in …`, `foreach ($f in …)`. */
const SETS_VARIABLE = /^(?:(?:export\s+)?\$?[A-Za-z_][\w:]*\s*=|(?:for|foreach)\b)/iu;
const ABSOLUTE_OR_ROOTED = /^(?:[/\\~$]|[a-z]:)/iu;
export const NULL_DEVICE = /^(?:\/dev\/null|nul|\$null)$/iu;
/** A target computed when the command runs: `$f`, `$SDS/x`, `$(…)`. */
const VARIABLE_OR_SUBSTITUTION = /^[$(]/u;
const DOTNET_FILE_ACCESS = /\[(?:System\.)?IO\.(?:File|Directory|FileInfo|DirectoryInfo|StreamWriter)\]::|New-Object\s+(?:System\.)?IO\.StreamWriter/iu;
const FIND_WRITE_ACTION = /^-(?:delete|fprint\w*)$/u;
const FIND_RUN_ACTION = /^-(?:exec|execdir|ok|okdir)$/u;
const FIND_RUN_END = new Set([';', '\\;', '\\', '+']);
const FIND_FOUND_FILE = '{}';
const FIND_EXPRESSION_START = new Set(['(', '!']);
const CURRENT_FOLDER = '.';
const CLIENT_MATERIALS = /(?:^|\/)client-materials\//u;
const MARKDOWN_FILE = /\.md$/iu;

/** Words in front of the real command: `rtk rm …` removes as `rm …` does. */
const COMMAND_PREFIXES = new Set(['rtk', 'sudo', 'command', 'exec', 'time', 'nohup', 'env', 'xargs', '&', '.']);
export const CHANGE_FOLDER = new Set(['cd', 'pushd', 'set-location', 'sl', 'chdir', 'push-location']);
export const TEE = new Set(['tee', 'tee-object']);
export const COPY_OR_MOVE = new Set(['cp', 'mv', 'install', 'rsync', 'ln', 'copy-item', 'move-item', 'copy', 'move', 'cpi', 'mi']);
/** A move also removes what it moves, so a move out of SDS changes SDS too. */
export const MOVES = new Set(['mv', 'move', 'move-item', 'mi']);
const TARGET_DIRECTORY_FLAGS = new Set(['-t', '--target-directory']);
const TARGET_DIRECTORY_INLINE = /^--target-directory=(?<folder>.+)$/u;
const DESTINATION_FLAG = '-destination';
export const IN_PLACE_FLAG = /^(?:--in-place\S*|-\w*i\S*)$/u;
/** Commands that change the files they name. */
const PATH_WRITERS = new Set([
  'rm', 'rmdir', 'mkdir', 'md', 'touch', 'truncate', 'dd', 'unlink', 'chmod', 'del', 'erase', 'rd',
  'out-file', 'set-content', 'add-content', 'clear-content', 'new-item', 'ni', 'remove-item', 'ri', 'rename-item', 'ren',
  'curl', 'wget', 'unzip', 'tar', '7z', 'invoke-webrequest', 'iwr', 'invoke-restmethod', 'irm', 'expand-archive', 'start-bitstransfer',
]);
/** Downloads that may put a binary client file into client-materials/; archives stay refused, their content is unknown. */
const DOWNLOADS = new Set(['curl', 'wget', 'invoke-webrequest', 'iwr', 'start-bitstransfer']);
/** Cmdlets whose file is their -Path or first positional argument; the text in -Value is not a path. */
export const CONTENT_CMDLETS = new Set(['out-file', 'set-content', 'add-content', 'new-item', 'ni']);
const CMDLET_PATH_FLAGS = new Set(['-path', '-literalpath', '-filepath']);
const CMDLET_SWITCHES = new Set(['-force', '-append', '-nonewline', '-noclobber', '-passthru', '-whatif', '-confirm', '-asbytestream']);
/** Interpreters: their script may write anywhere, so naming SDS in their segment is enough. */
const INTERPRETERS = new Set(['python', 'python3', 'py', 'node', 'perl', 'ruby', 'deno', 'bun', 'php', 'powershell', 'pwsh', 'bash', 'sh', 'zsh']);

const REFUSAL_ID = 'shell-write-into-sds';
const REFUSAL_MESSAGE =
  'Shell commands do not write into an SDS folder directly: the SDS write check cannot see what a redirect, sed -i, a script or a copy puts there, so it would be bypassed. The write and append commands of the plugin make missing folders themselves; no mkdir. Read SDS with Read, Grep or Glob. Binary client files (PDF, images, spreadsheets) are copied into client-materials/ with cp or Copy-Item.';
const SDS_SCRIPT = /[\\/]scripts[\\/]sds\.mjs$/iu;
const SDS_FILE_COMMANDS = new Set(['write', 'append', 'edit']);

/**
 * @typedef {{ sdsRoot: string, inSds: boolean, mentionsSds: boolean, scriptMentionsSds: boolean, fromBash: boolean, restore: (text: string) => string }} SegmentState
 */

/** @param {string} value */
const toComparablePath = (value) => value.replaceAll('\\', '/').toLowerCase().replace(/^\/([a-z])\//u, '$1:/');

/** @param {string} word */
export const unquote = (word) => word.replace(/^(["'])(.*)\1$/su, '$2');

/** @param {string} word @param {string} sdsRoot */
const isSdsPath = (word, sdsRoot) => {
  const comparable = toComparablePath(unquote(word));
  const comparableRoot = toComparablePath(sdsRoot);
  return SDS_IN_CONFIG.test(word) || SDS_IN_CONFIG_VARIABLE.test(word) || comparable === comparableRoot || comparable.startsWith(`${comparableRoot}/`);
};

/** @param {string} word */
const isRelativePath = (word) => {
  const plain = unquote(word);
  return plain !== '' && !plain.startsWith('-') && !ABSOLUTE_OR_ROOTED.test(plain) && !NULL_DEVICE.test(plain);
};

/**
 * A target inside SDS: named by its path, relative while the command works inside an SDS folder, or a variable while
 * the segment names SDS.
 * @param {string} word @param {{ sdsRoot: string, inSds: boolean, mentionsSds: boolean }} state
 */
const isSdsTarget = (word, { sdsRoot, inSds, mentionsSds }) => {
  const plain = unquote(word);
  return isSdsPath(word, sdsRoot) || (inSds && isRelativePath(word)) || (mentionsSds && VARIABLE_OR_SUBSTITUTION.test(plain) && !NULL_DEVICE.test(plain));
};

/** @param {string} text */
const wordsOf = (text) => [...text.matchAll(SHELL_WORD)].map((match) => match[1] ?? match[2] ?? match[3] ?? '');

/** @param {string} text @param {string} sdsRoot */
const textMentionsSds = (text, sdsRoot) => wordsOf(text).some((word) => isSdsPath(word, sdsRoot)) || SDS_IN_CONFIG.test(text);

/**
 * The command cut into segments. Quoted strings and here-strings are set aside, so a `>`, `|` or `;` inside them is
 * text, not an operator; heredoc bodies are set aside too, since their text is written or fed to a program, not run.
 * @param {string} command
 */
export const parseCommand = (command) => {
  /** @type {string[]} */
  const literals = [];
  /** @type {string[]} */
  const heredocs = [];
  /** @param {string} text */
  const setAside = (text) => `\u0000${literals.push(text) - 1}\u0000`;
  /** @type {string[]} */
  const kept = [];
  /** @type {string | null} */
  let closingTag = null;
  for (const line of command.replace(HERE_STRING, setAside).split(/\r?\n/u)) {
    if (closingTag !== null) {
      if (line.trim() === closingTag) closingTag = null;
      else heredocs[heredocs.length - 1] += `${line}\n`;
      continue;
    }
    closingTag = HEREDOC_START.exec(line)?.groups?.tag ?? null;
    kept.push(closingTag === null ? line : line.replace(HEREDOC_START, (start) => `${start} \u0001${heredocs.push('') - 1}\u0001 `));
  }
  const parts = kept.join('\n').replace(QUOTED, setAside).split(SEGMENT_SEPARATOR);
  const segments = parts
    .map((text, index) => ({ text: text.replace(ENCLOSING_BRACKETS, ''), pipedIn: parts[index - 1] === PIPE }))
    .filter((_, index) => index % 2 === 0);
  /** @param {string} text */
  const restore = (text) => text.replace(SET_ASIDE, (_, index) => literals[Number(index)] ?? '');
  /** @param {string} text */
  const heredocsOf = (text) => [...text.matchAll(HEREDOC_MARK)].map((match) => heredocs[Number(match[1])] ?? '').join('\n');
  return { segments, restore, heredocsOf };
};

/** @param {string} segment */
export const maskedWordsOf = (segment) => segment.split(/\s+/u).filter((word) => word !== '' && !HEREDOC_MARK_WORD.test(word));

/**
 * The command name and its arguments, the prefixes and environment assignments in front left out. `args` hold the
 * words as the shell passes them; `maskedArgs` keep quoted strings set aside, to build a nested command from.
 * @param {string[]} maskedWords @param {(text: string) => string} restore
 */
export const splitCommand = (maskedWords, restore) => {
  const words = maskedWords.map((word) => unquote(restore(word)));
  const start = words.findIndex((word) => !COMMAND_PREFIXES.has(word.toLowerCase()) && !ENV_ASSIGNMENT.test(word) && !word.startsWith('-'));
  if (start === -1) return { name: '', args: [], maskedArgs: [] };
  return {
    name: path.basename(words[start] ?? '').toLowerCase().replace(/\.exe$/u, ''),
    args: words.slice(start + 1),
    maskedArgs: maskedWords.slice(start + 1),
  };
};

/** @param {string[]} args */
export const positionalsOf = (args) => args.filter((arg) => !arg.startsWith('-'));

/** Where cp, Copy-Item and the like put files: -Destination, -t, --target-directory, else the last positional. @param {string[]} args */
export const destinationOf = (args) => {
  const inline = args.map((arg) => TARGET_DIRECTORY_INLINE.exec(arg)?.groups?.folder).find((folder) => folder !== undefined);
  if (inline !== undefined) return inline;
  const flagIndex = args.findIndex((arg) => TARGET_DIRECTORY_FLAGS.has(arg) || arg.toLowerCase() === DESTINATION_FLAG);
  if (flagIndex !== -1 && args[flagIndex + 1] !== undefined) return args[flagIndex + 1];
  return positionalsOf(args).at(-1) ?? '';
};

/** @param {string | undefined} flag */
const takesValue = (flag) => flag !== undefined && flag.startsWith('-') && !flag.includes(':') && !CMDLET_SWITCHES.has(flag.toLowerCase());

/** The file of Set-Content and the like: -Path, -LiteralPath or -FilePath, else the first positional argument. @param {string[]} args */
export const cmdletPathOf = (args) => {
  const flagIndex = args.findIndex((arg) => CMDLET_PATH_FLAGS.has(arg.toLowerCase()));
  if (flagIndex !== -1) return args[flagIndex + 1] ?? '';
  return args.find((arg, index) => !arg.startsWith('-') && !takesValue(args[index - 1])) ?? '';
};

/**
 * A binary client file copied or downloaded into client-materials/. The write check reads only Markdown, so only
 * Markdown has to go through Write.
 * @param {string[]} sdsTargets @param {string[]} args
 */
const isClientMaterialCopy = (sdsTargets, args) =>
  sdsTargets.every((target) => CLIENT_MATERIALS.test(`${toComparablePath(unquote(target))}/`)) &&
  !positionalsOf(args).some((arg) => MARKDOWN_FILE.test(unquote(arg)));

/** @param {string} name @param {string[]} args @param {SegmentState} state */
const copiesIntoSds = (name, args, state) => {
  const destination = destinationOf(args);
  const targets = MOVES.has(name) ? [destination, ...positionalsOf(args)] : [destination];
  const sdsTargets = targets.filter((target) => isSdsTarget(target, state));
  return sdsTargets.length > 0 && !isClientMaterialCopy(sdsTargets, args);
};

/** @param {string} name @param {string[]} args @param {SegmentState} state */
const pathWriterWritesIntoSds = (name, args, state) => {
  const paths = CONTENT_CMDLETS.has(name) ? [cmdletPathOf(args)].filter((target) => target !== '') : positionalsOf(args);
  if (paths.length === 0) return state.mentionsSds;
  const sdsTargets = paths.filter((target) => isSdsTarget(target, state));
  if (sdsTargets.length === 0) return false;
  return !(DOWNLOADS.has(name) && isClientMaterialCopy(sdsTargets, args));
};

/**
 * Whether one segment of a command writes into SDS.
 * @param {string} segment the segment with quoted strings set aside @param {SegmentState} state
 * @returns {boolean}
 */
const writesIntoSds = (segment, state) => {
  if (DOTNET_FILE_ACCESS.test(segment)) return state.mentionsSds;
  const redirectsIntoSds = [...segment.matchAll(REDIRECT_TARGET)].some((match) => isSdsTarget(unquote(state.restore(match.groups?.target ?? '')), state));
  if (redirectsIntoSds) return true;
  const { name, args, maskedArgs } = splitCommand(maskedWordsOf(segment.replace(REDIRECT_TARGET, ' ')), state.restore);
  if (TEE.has(name)) return args.some((arg) => !arg.startsWith('-') && isSdsTarget(arg, state));
  if (COPY_OR_MOVE.has(name)) return copiesIntoSds(name, args, state);
  if (name === 'sed' && args.some((arg) => IN_PLACE_FLAG.test(arg))) return state.mentionsSds;
  if (name === 'find') return findWritesIntoSds(args, maskedArgs, state);
  const isSdsFileCommand = state.fromBash && name === 'node' && SDS_SCRIPT.test(args[0] ?? '') && SDS_FILE_COMMANDS.has(args[1] ?? '');
  if (isSdsFileCommand) return false;
  if (INTERPRETERS.has(name)) return state.mentionsSds || state.scriptMentionsSds;
  if (!PATH_WRITERS.has(name)) return false;
  return pathWriterWritesIntoSds(name, args, state);
};

/**
 * find writes with -delete and -fprint; a command after -exec, -execdir, -ok or -okdir is checked as its own segment,
 * with `{}` standing for the folder find searches.
 * @param {string[]} args @param {string[]} maskedArgs @param {SegmentState} state
 */
const findWritesIntoSds = (args, maskedArgs, state) => {
  if (args.some((arg) => FIND_WRITE_ACTION.test(arg))) return state.mentionsSds;
  const expressionStart = args.findIndex((arg) => arg.startsWith('-') || FIND_EXPRESSION_START.has(arg));
  const searchFolder = expressionStart === 0 ? CURRENT_FOLDER : (maskedArgs[0] ?? CURRENT_FOLDER);
  return args.some((arg, index) => {
    if (!FIND_RUN_ACTION.test(arg)) return false;
    const end = args.findIndex((word, position) => position > index && FIND_RUN_END.has(word));
    const nested = maskedArgs
      .slice(index + 1, end === -1 ? undefined : end)
      .map((word, offset) => (args[index + 1 + offset] === FIND_FOUND_FILE ? searchFolder : word));
    return writesIntoSds(nested.join(' '), state);
  });
};

/** The folder a `cd` in this segment moves to; null when the segment does not change folders. @param {string} segment @param {(text: string) => string} restore */
export const changedFolderOf = (segment, restore) => {
  const { name, args } = splitCommand(maskedWordsOf(segment), restore);
  return CHANGE_FOLDER.has(name) ? (args.find((arg) => !arg.startsWith('-')) ?? '~') : null;
};

/**
 * Checks one Bash or PowerShell call. Returns a refusal when it writes into an SDS folder, otherwise null.
 * @param {{ toolName: unknown, toolInput: unknown, cwd: unknown, locations: import('./locations.mjs').Locations }} input
 * @returns {{ id: string, message: string } | null}
 */
export const checkShellWrite = ({ toolName, toolInput, cwd, locations }) => {
  if (typeof toolName !== 'string' || !SHELL_TOOLS.has(toolName)) return null;
  if (toolInput === null || typeof toolInput !== 'object' || !('command' in toolInput)) return null;
  const { command } = toolInput;
  if (typeof command !== 'string' || command === '') return null;

  const { sdsRoot } = locations;
  const startsInSds = typeof cwd === 'string' && cwd !== '' && (isSdsPath(cwd, sdsRoot) || SDS_IN_CONFIG.test(cwd));
  if (!startsInSds && !textMentionsSds(command, sdsRoot)) return null;

  const { segments, restore, heredocsOf } = parseCommand(command);
  const initial = { inSds: startsInSds, sdsInVariable: false, previousMentionsSds: false, writes: false };
  const result = segments.reduce((state, { text, pipedIn }) => {
    if (state.writes) return state;
    const namesSds = textMentionsSds(restore(text), sdsRoot);
    const mentionsSds = state.inSds || state.sdsInVariable || (pipedIn && state.previousMentionsSds) || namesSds;
    const next = { ...state, sdsInVariable: state.sdsInVariable || (namesSds && SETS_VARIABLE.test(text.trim())), previousMentionsSds: mentionsSds };
    const folder = changedFolderOf(text, restore);
    if (folder !== null) return { ...next, inSds: isSdsPath(folder, sdsRoot) || (state.inSds && isRelativePath(folder) && !folder.startsWith('..')) };
    const scriptMentionsSds = textMentionsSds(heredocsOf(text), sdsRoot);
    return { ...next, writes: writesIntoSds(text, { sdsRoot, inSds: state.inSds, mentionsSds, scriptMentionsSds, fromBash: toolName === 'Bash', restore }) };
  }, initial);
  return result.writes ? { id: REFUSAL_ID, message: REFUSAL_MESSAGE } : null;
};

/** The PreToolUse answer for a refused shell command. @param {{ id: string, message: string }} refusal */
export const renderShellRefusal = ({ id, message }, howToWrite = '') => ({
  hookSpecificOutput: {
    hookEventName: 'PreToolUse',
    permissionDecision: 'deny',
    permissionDecisionReason: `The SDS write check refused this command (${id}): ${message}${howToWrite === '' ? '' : ` ${howToWrite}`}`,
  },
});
