# Changelog

Every release raises `version` in `plugins/sds/.claude-plugin/plugin.json` and gets a section here, newest first, and a git tag `v<version>`. Claude Code updates an installed plugin only when that version changes. Versions follow [semantic versioning](https://semver.org): a new feature raises the minor number, a fix the patch number.

## 0.4.0 — 2026-12-24

- The plugin's language: `en` by default, `uk` or `ru`, one per machine (`/sds:language`, asked by `/sds:init`); the order-of-work rule, the presentation section names and every hook hint use its words.
- The order of work on a task: presentation → «take it» → questions → estimate → «start» → code. Code before «start» is refused; several tasks presented in one answer stay on the table and the owner takes one by number or name.
- Notes instead of refusals: a poll with several questions, a yes-or-no poll, a broken presentation format or a text question with options is told to Claude, never shown to the owner as a refusal or a sent-back answer.
- Agents changing code list their behaviour changes, and the lead checks every diff (`sds:delegate`); the reminder comes with every message until a `Behaviour check:` line is recorded.
- Review in two steps: the self-check inside the work, and the deep review only on the owner's word (`sds:review`).
- Messages to the owner must be clear without the agent's context.
- `/sds:status` shows the plugin's version.
- Fixes: a folder without git gets the SDS question only if it holds a project; the plugin's own repository is not offered for linking; the project's shared folder no longer takes over its repositories; the scope check no longer sends an answer back.
- Also since 0.3.0: task size and risk, the plugin's own SDS write commands, SDS search on every message, the task scope check, the `sds:git` skill, recognition of a folder without git by the repositories inside it.

## 0.3.0 — 2026-11-25

- Scopes for tasks gathered by one goal, and a write check that refuses basket tasks. Earlier changes: see the git history up to this release.
