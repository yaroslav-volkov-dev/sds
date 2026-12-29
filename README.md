<img width="1536" height="1024" alt="5f016bc6-a26b-4318-ae7b-356587afcdce" src="https://github.com/user-attachments/assets/a2310d30-6f36-48bd-8f56-a896df3d3037" />
# SDS: Solo Dev System for Claude Code

SDS is a folder of working records for each of your projects: a map of the product's features with the work on each (tasks, decisions, plans, open questions and tracker links), scopes that gather tasks from several features for one goal (an audit, a client's list), problems found but not fixed, a domain glossary, client rules, research, the product plan, releases and server runbooks. A tracker is optional: SDS keeps the whole record of the work. It lives in `~/.claude/sds/<key>/`, outside your repositories, so it never ends up in git, survives moving, renaming and re-cloning a project, and is shared by all repositories of one project.

The plugin:

- recognises which SDS belongs to the folder you open Claude Code in, and tells Claude where it is;
- keeps Claude Code's auto memory for that project in `~/.claude/memory/<key>/`, so the memory follows the project, not the folder path;
- gives Claude the SDS rules: the constitution first, above everything, then a short core every session, and the full rules as the `sds:rules` skill;
- sets how a task is done by two estimates: its size (Small, Medium, Large, Extra Large) decides how the work is organised, and the stricter of size and risk (Safe, Sensitive, Critical) decides how deep the self-check goes, from a read of the change to checker agents after every phase; plainly wrong findings are fixed without the owner, and a deep multi-agent review runs only on the owner's word;
- writes SDS files through its own `write`, `append` and `edit` commands, run from the Bash tool with the text in a heredoc, so a change to the records is one folded shell line in the chat instead of a full diff; Write and Edit into an SDS folder are refused with these commands as the hint;
- checks every write into an SDS folder and refuses the ones that break the rules: a task with no feature map or off the map, a list of independent fixes filed as one task or as a cross-cutting task, a plan or a split across branches inside `task.md`, a task without its size and risk, a roadmap of a task that is not Extra Large (only problems a write brings in count, so older files stay editable); and it refuses Bash and PowerShell commands that write into an SDS folder, since their writes cannot be checked;
- when the owner asks to analyse or estimate a task, makes Claude check its whole scope and record it in the task's `task.md`, and writes an answer that gives hours without that record, or is too long to read, to `scope-log.jsonl` for review: the chat gets the conclusion, SDS gets the details;
- when an agent that changed code stops, asks it to list its behaviour changes (once, if its report has none), and remembers the edited files; while such edits are not yet checked, reminds Claude with every message of the owner to read the diffs against the old version and record a `Behaviour check:` line in the task's logbook (never by sending an answer back);
- shows every question to the owner as a poll in the SDS format, and nothing else: in a project with SDS, the hook before each poll rebuilds it in plain text (headings on their own lines, the plugin's own buttons) or, when it cannot read it, ends it unshown and tells Claude why. Kinds: a task presentation («N/M — name», the three sections, «Take it?»; buttons «Take it» / «Skip it»), a review finding (the same with a «Task:» line and «What do we do?»; Claude's solutions and «Leave as is» last), any other question (the three sections and the question as the last line), and the start (the one line «Start?»; buttons «Start» / «Don't start»). After three polls in a row it could not show, the owner gets one line about it. Claude's text never asks: a paragraph with a question mark, and a presentation in text (a title, a «Task:» line or a section heading, once a section follows it or a second kind of section comes), are hidden from the screen (a `MessageDisplay` hook, reading the batches of a message in their order), and the turn is sent back to Claude to ask it as a poll, at most three times a turn; the owner then sees one «Stop hook reported a problem» line, never the hidden question, and after the third time one line that a part of the answer was not shown. If a hook process fails to start or runs past its timeout, Claude Code shows the text as it is: no code can close that;
- keeps the order of work on a task: the presentation poll → the owner's «Take it» → Claude's questions → the estimate → the start poll and the owner's «Start» → code; an estimate Small · Safe goes on at once. Only the buttons of the poll the plugin itself showed move it, never a label of another poll: the owner never types a word the plugin waits for. «Skip it» brings back the work the presentation put aside, and the start poll is shown only once the task is taken and estimated. The stage is kept per session in `~/.claude/sds/.work-order/`, which only the hooks write. Code written in a project with SDS between a presentation or an estimate and «Start» (file tools, and shell redirects, copies, `sed -i` and the like into the repository) is refused. An answer that offers two or more ways in text gets a note for Claude with the owner's next message. The order, the poll format and where the work stands are given with every message;
- on every message, searches the project's SDS for what the message is about and gives Claude the best lines with their paths (at most 12 lines, 1500 characters), so questions about the project's history are answered from its records, not from memory. Russian and Ukrainian work words also find their English names (бекенд → backend), and a word finds its other names from `domain.md`.

## Install

In Claude Code:

```
/plugin marketplace add yaroslav-volkov-dev/sds
/plugin install sds@sds
/sds:init
```

A local copy works too: `/plugin marketplace add ./path/to/sds`. From a shell: `claude plugin marketplace add yaroslav-volkov-dev/sds`, then `claude plugin install sds@sds`.

`/sds:init` sets SDS up once per machine and is safe to run again. After that, open any project: if SDS does not know it yet, Claude asks you one question (which SDS project this folder belongs to, a new one, or none) and remembers the answer.

## Commands

| Command | What it does |
|---|---|
| `/sds:init` | First setup on this machine; imports an older `INDEX.md` |
| `/sds:link` | Link this folder to an SDS project, create a new one, or mark "no SDS here" |
| `/sds:migrate` | Move an SDS kept inside the repository (`.claude/sds/`) out of it |
| `/sds:role` | Record what this repository is in its project ("mobile app", "backend"); every session of the project then lists its repositories and their current paths |
| `/sds:language` | Show or choose the plugin's language on this machine: `en` (default), `uk` or `ru` |
| `/sds:status` | Show what the plugin sees for this folder |
| `sds:rules` | The full SDS rules; Claude loads them before writing SDS files and before estimating a task |
| `sds:task-presentation` | How a task, a review finding or any question is put to the owner as a poll, and the order of work after it |
| `sds:roadmap` | The phased plan of an Extra Large task |
| `sds:git` | Commits, branches and pull requests: the ticket prefix from SDS, merge and never rebase |
| `sds:delegate` | Handing code work to agents: the brief that keeps everything not asked for as it was, the plan check, the lead's read of every diff |
| `sds:review` | Two steps: the self-check inside the work, in layers chosen by size and risk, whose plain findings are fixed without the owner; the deep review only on the owner's word, which only reports and is gone through with him |

## Language

The plugin speaks one language per machine, kept as `language` in `~/.claude/sds/registry.json`: `en` by default, `uk` or `ru`. `/sds:init` asks for it once; `/sds:language` shows or changes it. It sets the words of the plugin's polls and of a presentation. The buttons of every language are recognised whatever is chosen.

| | en (default) | uk | ru |
|---|---|---|---|
| Last line of a task presentation | Take it? | Беремо? | Берём? |
| Its buttons | Take it · Skip it | Беремо · Не беремо | Берём · Не берём |
| Last line of a review finding | What do we do? | Що робимо? | Что делаем? |
| The last option of a finding | Leave as is | Залишити як є | Оставить как есть |
| A finding's task line | Task: | Задача: | Задача: |
| The start poll and its buttons | Start? — Start · Don't start | Починати? — Починати · Не починати | Начинать? — Начинать · Не начинать |
| Presentation sections | The problem / Consequences (What it gives) / How to do it | Проблема / Наслідки (Що дає) / Як зробити | Проблема / Последствия (Что даёт) / Как сделать |

## How a project is recognised

Whenever a session starts, resumes, is cleared or compacted, a hook checks in this order:

1. **An SDS inside the repository** (`.claude/sds/`): Claude keeps using it until you run `/sds:migrate`.
2. **The repository's first commits**: the same in every clone, unchanged by moving or renaming. If several projects share them (a common starter repository), the folder path decides.
3. **A shallow clone, no commits yet, or rewritten history**: the repository address (`origin`, else any remote), then the folder path.
4. **Not a git repository**: the folder path.

Once a project is found, the hook remembers its current commits, address and path, so the next move, rename or full clone is recognised without asking. When nothing matches, Claude asks you once; in a folder that is not a git repository it first looks at what is inside and asks only if it sees a project, so Downloads or the desktop stay silent. A folder you marked "no SDS here" stays silent too.

All of this lives in `~/.claude/sds/registry.json`; first commits of large repositories are cached in `~/.claude/sds/.cache.json`. When `CLAUDE_CONFIG_DIR` is set, it is used instead of `~/.claude`.

## Memory

Claude Code keeps auto memory per repository in `~/.claude/projects/<name from the folder path>/memory/`. The plugin turns that folder into a link to `~/.claude/memory/<key>/` (a junction on Windows, no admin rights needed). Files already there move into the project's memory; a file whose name is taken is set aside in `_merge-<date>/`, and Claude merges it.

If `autoMemoryDirectory` is set in your Claude Code settings, memory is stored there and the link has no effect.

## Coming from an older setup

- **`~/.claude/sds/INDEX.md` (SDS v1):** `/sds:init` imports its table into the registry and renames the file `INDEX.v1.md`. Your SDS folders stay where they are.
- **`.claude/sds/` inside a repository:** keeps working as it is. `/sds:migrate` moves it to `~/.claude/sds/<key>/`, links the project, and removes the folder from the repository only after every file is verified.

## Requirements

- Claude Code with plugin support
- Node.js 20 or later on `PATH`; the plugin has no dependencies
- git, to recognise repositories

Nothing leaves your machine: the plugin reads git metadata and writes only under `~/.claude`. Uninstalling it leaves your SDS and memory folders where they are, and the memory links keep working.

## Development

`npm test` runs the script's tests with `node --test`. `claude plugin validate plugins/sds` checks the plugin.

**Releasing.** Claude Code updates an installed plugin only when its version changes, so every push that changes the plugin is a release:

1. raise `version` in `plugins/sds/.claude-plugin/plugin.json` (a feature raises the minor number, a fix the patch number);
2. add its section at the top of [CHANGELOG.md](CHANGELOG.md); `npm test` fails while the two differ;
3. commit, tag `v<version>`, push with the tag: `git push && git push origin v<version>`.

Users then get it with `/plugin update sds@sds` (or the background auto-update); `/sds:status` shows the version a session runs.

## License

MIT
