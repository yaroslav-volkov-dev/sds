<img width="1536" height="1024" alt="5f016bc6-a26b-4318-ae7b-356587afcdce" src="https://github.com/user-attachments/assets/a2310d30-6f36-48bd-8f56-a896df3d3037" />
# SDS: Solo Dev System for Claude Code

SDS is a folder of working records for each of your projects: a map of the product's features with the work on each (tasks, decisions, plans, open items and tracker links), scopes that gather tasks from several features for one goal (an audit, a client's list) together with the plan of parallel work, problems found but not fixed, a domain glossary, client rules, research, the product plan, releases and server runbooks. A tracker is optional: SDS keeps the whole record of the work. It lives in `~/.claude/sds/<key>/`, outside your repositories, so it never ends up in git, survives moving, renaming and re-cloning a project, and is shared by all repositories of one project.

The plugin:

- recognises which SDS belongs to the folder you open Claude Code in, and tells Claude where it is;
- keeps Claude Code's auto memory for that project in `~/.claude/memory/<key>/`, so the memory follows the project, not the folder path;
- gives Claude the SDS rules: a short core every session, the full rules as the `sds:rules` skill;
- checks every Write and Edit into an SDS folder and refuses the ones that break the rules: a task with no feature map or off the map, a list of independent fixes filed as one task or as a cross-cutting task, a plan or a split across branches inside `task.md`. Only problems a write brings in count, so older files stay editable.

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
| `/sds:status` | Show what the plugin sees for this folder |
| `sds:rules` | The full SDS rules; Claude loads them before writing SDS files |

## How a project is recognised

Whenever a session starts, resumes, is cleared or compacted, a hook checks in this order:

1. **An SDS inside the repository** (`.claude/sds/`): Claude keeps using it until you run `/sds:migrate`.
2. **The repository's first commits**: the same in every clone, unchanged by moving or renaming. If several projects share them (a common starter repository), the folder path decides.
3. **A shallow clone, no commits yet, or rewritten history**: the repository address (`origin`, else any remote), then the folder path.
4. **Not a git repository**: the folder path.

Once a project is found, the hook remembers its current commits, address and path, so the next move, rename or full clone is recognised without asking. When nothing matches, Claude asks you once. A folder you marked "no SDS here" stays silent.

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

## License

MIT
