# Changelog

Every release raises `version` in `plugins/sds/.claude-plugin/plugin.json` and gets a section here, newest first, and a git tag `v<version>`. Claude Code updates an installed plugin only when that version changes. Versions follow [semantic versioning](https://semver.org): a new feature raises the minor number, a fix the patch number.

## 0.6.0 — 2026-12-29

- A poll is only for a choice the owner makes: a finding (a review finding, a bug), a task presentation once the task is fully studied, and a question with a real fork. Everything else, yes-or-no questions included, is plain text.
- Removed the order of work: no «Take it» / «Skip it» and «Start» / «Don't start» polls, no stage of work kept per session, no refusal of code before «Start», no `PostToolUse` hook.
- A task presentation offers Claude's ways to do it and ends with «What do we do?», like a review finding.
- Questions in Claude's text are no longer hidden; a presentation in text still is, and the turn is sent back to give it as a poll.

## 0.5.0 — 2026-12-29

- Every question to the owner is a poll the plugin rebuilds in the SDS format before he sees it: plain text, headings on their own lines, the plugin's own buttons. A poll it cannot read is ended unshown, and Claude gets the reason.
- Kinds of polls: a task presentation (buttons «Take it» / «Skip it»), a review finding (a «Task:» line under the title; «Leave as is» always the last option), any other question (the three sections), and the start (buttons «Start» / «Don't start»).
- Claude's text never asks: a paragraph with a question mark, and a presentation in text, are hidden from the screen by a `MessageDisplay` hook, and the turn is sent back to Claude to ask it as a poll (at most three times a turn, then one line to the owner).
- The order of work moves only on the buttons of the poll the plugin itself showed, read by a `PostToolUse` hook; «Skip it» brings back the work the presentation put aside, the start poll comes only after the estimate, and Small · Safe needs none. The words «take it», «start», «yes» and the others are no longer read from the owner's messages; several tasks are presented one poll after another.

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
