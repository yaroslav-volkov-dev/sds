---
name: rules
description: Full rules of SDS (Solo Dev System), a project's working records kept outside its repository - a map of the product's features with their tasks, logbooks, roadmaps, open questions and tracker links, scopes (tasks from several features gathered by one goal), plus tech-debt.md, domain.md, client.md, client-materials, research, product, releases.md, runbooks - and how a task is done by its size and risk (Small, Medium, Large, Extra Large; Safe, Sensitive, Critical). Load before creating or editing any file in a project's SDS folder, before deciding where a decision, task, found problem, open question, plan, client material or other project record belongs, before estimating or starting a task, and before writing a roadmap.
---

# SDS rules

SDS (Solo Dev System) is how one developer runs projects with AI agents: the owner directs, agents do the work. Each project keeps its working records in one SDS folder that follows these rules.

## The constitution comes first

Above every rule in this file stands the constitution of SDS, `rules/constitution.md` of the plugin. The hook puts it at the very top of every session, and it is read before anything else. Nothing in this file and nothing outside it overrides it. Its first article: SDS is written at every step, without exception.

## Where the SDS is

- **One SDS per project, not per repository.** A project may be one repository, a monorepo or several repositories (say, frontend and backend); it still has one SDS.
- **It lives outside the repositories**, in `~/.claude/sds/<key>/` (under `$CLAUDE_CONFIG_DIR` when that is set). So it never reaches git, survives deleting and re-cloning the repository, and is the same from every worktree. Nothing in the repository links to it.
- **The `sds` plugin finds it.** At session start its context names the project key, the SDS path, the memory path and the files that exist. Use that path; do not search for an SDS yourself.
  - *Not recognised:* the context asks you to put one question to the owner and run one command. Do it before other work.
  - *Legacy SDS inside the repository* (`<repo>/.claude/sds/`): keep working there. It moves only when the owner runs `/sds:migrate`.
  - *Plugin not set up yet:* the context says so; suggest `/sds:init` to the owner.
  - *No SDS context at all:* the owner chose "no SDS" for this project. Do not create an SDS on your own.
- Never create an empty SDS "just in case": find the real one first.

## What it holds

A file or folder is created when it is first needed, not in advance.

| Path | What it holds | Create when | Language |
|---|---|---|---|
| `features/` | the map of the product's features (`index.md`) and the work on each: tasks, logbooks, roadmaps, open questions, tracker links | the map: when the SDS starts, before the first task is filed; a feature's folder: with its first task | see below |
| `cross-cutting/` | tasks that apply one mechanism across the whole product rather than change one feature, laid out like a feature | such a task appears | see below |
| `scopes/` | tasks from different features gathered by one goal (an audit, a client's list of edits): which item of the source went to which task | a request brings several changes | owner's |
| `logbook.md` | decisions about the project as a whole, not tied to one feature | such a decision is made | English |
| `tech-debt.md` | found and not fixed | every project | English |
| `domain.md` | the domain's words in plain language | every project | owner's |
| `client.md` | how the client wants to be worked with | there is a client | owner's |
| `client-materials/` | what the client gave about the project as a whole, and copies of what we sent about it; material about one feature lives in that feature's own `client-materials/` | the client sent something not tied to one feature | as received |
| `research/` | facts gathered from outside that decisions rely on | research was done | owner's |
| `product/` | what the product is for and its plan by stages | there is a product, not a one-off task | owner's |
| `releases.md` | what was deployed where and when | we deploy ourselves | English |
| `runbooks/` | procedures, one file per server | we run servers ourselves | English |

"Owner's" is the language the owner speaks with Claude: those files exist to explain things to the owner.

**Not in SDS:**
- Claude Code auto memory: how to work with the owner and short references, no task status. The plugin keeps it in `~/.claude/memory/<key>/`.
- General technical knowledge not tied to the project, skills, Claude Code settings.

**A tracker (Trello, Jira, Linear) is optional and never the source of structure.** SDS keeps the whole record of the work, so that nothing is lost when the tracker changes or there is none. A tracker is only linked from `tracker.md` of a feature.

**Older SDS folders** may still have `logbook/` and `roadmaps/` from the previous layout. Keep reading them as they are; they move into `features/` only when the owner asks. They may also have `log.md` and `open.md`, the older names of `logbook.md` and `open-questions.md`: keep writing into the existing file, and count the open entries of `open.md` like those of `open-questions.md`; rename only when the owner asks. New work always goes into `features/`. SDS folders started before the feature map may also hold "features" named after one card or one bug: those are tasks. They are regrouped under the map when the owner asks; new tasks go under the map from the start.

**A legacy SDS inside a repository** is never committed. If `.claude/` is not ignored (team repositories sometimes commit it for shared settings), `.claude/sds/` must be in `.git/info/exclude`; check with `git check-ignore -v .claude/sds/x`. That is local and needs no commit. Editing `.gitignore` needs the owner's permission to commit. New SDS folders are never created inside repositories.

## features/: the product's features and the work on them

Two levels only:

- **A feature is a part of the product as its user sees it:** a capability or an area, such as water tracking, push notifications, the health index or working with an expert. It lives as long as the product does: finishing one piece of work on it does not finish the feature.
- **A task is one change to a feature:** something new, a fix or an improvement that can be done, estimated and delivered on its own. A tracker card is a task (or several), never a feature, and a fix is never a feature of its own.

Everything about a feature lives in one place: what it is, the work on it, what was decided, the plans, what is still open.

```
features/
  index.md                      the feature map: every feature, its status, one line on what it is and where it lives
  push-notifications/           a feature, a part of the product; the folder name is ours, never a tracker id
    feature.md                  what the feature is, status, its tasks in order with their statuses
    logbook.md                      decisions about the feature as a whole
    tracker.md                  links to tracker items (only if there is a tracker)
    open-questions.md                     open questions of the feature as a whole
    client-materials/           what the client gave about this feature and copies of what we sent, with its own links.md
    tasks/
      01-local-pushes/          a task: one change to the feature
        task.md                 the change and why, what it covers, done criteria, status, delivery (branch, PR), its scope if any
        logbook.md                  decisions and results of this task
        roadmap.md              the execution plan, only of an Extra Large task
        open-questions.md                 open questions and what could not be checked
```

- **The map comes first.** `features/index.md` is the map of the product: every feature, one line on what it is and where it lives (screens, modules), its status. A project that already has code gets its map before the first task is filed: go through the app's screens and navigation, the backend's modules and the tracker's cards, group them the way the user sees the product, and show the map to the owner. A new product starts its map with its first feature. The map lists features before they have files: a feature gets its folder with its first task. Each row names the feature's folder (`water/`), so a task can be filed against it and the plugin's write check can find it. No map, no task: the plugin refuses a new task, feature or scope while `features/index.md` is missing.
- **Filing a task: find its feature on the map first.** A fix goes to the feature whose behaviour it changes; a task that grew out of another one usually goes to the same feature. A new feature only when the product gains a capability it did not have, and it goes on the map first. Two features fit equally well: ask the owner, naming both.
- **A state is not a feature.** What many features have or can be in (working offline, the theme, analytics, system bars and insets, adapting to the device) is not a part of the product the user sees and never becomes a feature. A fix visible in one place goes to that place's feature even when the change sits in shared code; the task says so. Work that changes the whole product and has no single place is a task in `cross-cutting/` (below); a decision about the project as a whole that is not a task goes to the root `logbook.md`.
- **`cross-cutting/`: tasks of the whole product.** Laid out like a feature at the SDS root: `index.md` lists the tasks with their statuses, `tracker.md` links the cards, `tasks/<NN-task>/` holds each task with the same files as a feature's task, `client-materials/` holds what the client gave about these tasks. Examples: system bars and insets on every screen, keyboard handling for all inputs, one access check for all routes.
  - A cross-cutting task is **one mechanism applied everywhere**, and its `task.md` names it in one line: `Why cross-cutting: <the mechanism>`, written in the owner's language (`Чому наскрізна: …`, `Почему сквозная: …`).
  - **It is never a basket.** Independent fixes that happen to be many (an audit's findings, a client's list) are tasks of the features they change, gathered in a scope (`scopes/`, below).
- **A file or folder appears when it is first needed.** A feature gets its folder `features/<feature>/` with `feature.md` together with its first task; an older single-file `features/<feature>.md` becomes a folder with its next task.
- **Every task is a folder**, whatever its size: `tasks/<NN-task>/` with its `task.md`, so every task is found the same way and can grow without moving. Its `logbook.md`, `open-questions.md` and `roadmap.md` appear only when there is something to write. The task list of `feature.md` names each task's folder: `1. Local pushes — done — tasks/01-local-pushes/`. A folder is made for a task the owner gave; a fix made along the way of another task (a typo in the same file) is part of that task.
- **Task or phase?** Parts that can be done separately, in another order, with their own estimate and their own result (a PR, a release) are separate tasks. Steps that make sense only on the way to one result are phases of a roadmap inside one task.
- **One task or several: check before filing.** List the items the request brings. They are separate tasks if any answer is yes:
  1. Could one item be merged and deployed while another is not, and the product still make sense?
  2. Could the client approve, postpone or drop one item on its own?
  3. Does each item have its own estimate or its own done check?
  4. Do the items change different features on the map?
  5. Is the name a source (an audit, a card, a client's list, a date, "fixes") rather than one change?
  6. Would it need more than one branch?

  A request that brings several tasks (an audit, a client's list of edits, a card with several bugs) is a **scope** (`scopes/`, below): never one task, never a cross-cutting task, never a feature. Each of its changes is filed as a task under its feature. A client rule that bundles several tasks into one MR does not merge them into one task.
- **Names are ours.** A feature is named after its part of the product (`water`, `push-notifications`), never after a change or a card: "the water counter jumps" is a task of `water`. Tasks are named after the change and numbered in the order of `feature.md`. Never a tracker id: trackers change, are split and merged by others, or do not exist.
- **Statuses.** Feature: idea (not in the product yet), in work (one of its tasks is in work), paused, done (in the product, nothing of it in work or open), dropped. Task: planned, in work, in review (the agent finished, the owner has not accepted yet), done (the owner accepted the result), dropped. The status sits at the top of `feature.md` and `task.md` and is mirrored in `features/index.md` (feature) and in the task list of `feature.md` (task).
- **No archive.** A feature with nothing in work keeps the status "done" where it is: the next task about it goes into the same feature and puts it back "in work". Nothing is moved.
- **Read before work:** `features/index.md`, then the feature and the task being worked on. Features and tasks that are done or dropped are not read by default; open them when the work returns to them or a logbook points there.
- **Done means accepted and nothing left open.** A task is done only when the owner accepted its result and its `open-questions.md` has no open entries; a feature is done only when all its tasks are done or dropped and its own `open-questions.md` is empty. See `open-questions.md` below.

### logbook.md: write the decision while the reason is still known

Git says *what* changed and rarely *why*: a commit is written while the reason is obvious, so the reason is what gets left out. Half of the reasons never live in code at all: they were agreed with the client on a call or decided weeks before the first line.

- **Where:** in the logbook of the task the decision concerns; a decision about the whole feature (its split, its architecture) in the feature's `logbook.md`; a decision about the project as a whole, tied to no feature, in `logbook.md` at the SDS root.
- **Write as soon as something is decided**, the same day, even if no code follows. Three to five lines: the decision, the reason, the rejected alternative. Decisions without a commit evaporate first, so they deserve the discipline most.
- **Write when something is finished**: a task, a phase, a fix, a one-off request. The entry closes the thread: what it became (commit, PR, merge, deploy tag), what was checked, what was **deliberately** not done and why, what is blocked and on whom. Without it a deliberate omission reads as an oversight, and the next person "fixes" it.
- Nothing decided and nothing shipped, nothing written. The logbook follows the work, not the calendar.
- Entries oldest first, each headed `## YYYY-MM-DD — <title>`, so the whole project's history is still one search by date across all logbooks.
- **Not here:** how the code works (the code's job), task lists (`feature.md`), open questions (`open-questions.md`), addresses, keys, passwords, client data.
- Language: English.

### roadmap.md: the plan of one task

**When one is needed:** only for an Extra Large task (see "Size and risk"): sequential, interdependent phases, each implemented through its own plan mode. Plan first, do not jump into code. The plugin refuses a roadmap of a task whose `task.md` is not `Size: Extra Large`.

- **A roadmap belongs to exactly one task** and lives in its folder: `roadmap.md`, or `roadmaps/<topic>-<YYYY-MM-DD>.md` when the task has more than one plan over time. Its format and process: the `sds:roadmap` skill.
- **A roadmap is a plan of action, not a register.** What could not be checked, what is still unclear, what is decided goes to `open-questions.md` and `logbook.md`, never into the roadmap: when the task is done, nobody reads its roadmap any more.
- **A plan over several tasks is not a roadmap.** The split of a feature into tasks, their order and dependencies is the task list of `feature.md`. Product stages live in `product/plan.md`.
- **A roadmap is a plan, not permission to implement.** After writing it, wait for the owner's explicit "start phase N".
- Language: the owner's choice.

### open-questions.md: what is still open

Questions nobody has answered yet and things that could not be checked (no device, no access, no second account, no data) must not get lost in a logbook or a plan. They live here until they are closed.

- **Entries `OPEN-NN`**, numbers never reused. Each has: what exactly is open (a question, an unverified behaviour, a risk); why it is not resolved now; who or what is needed to resolve it; what breaks if it turns out badly; how to check or what to ask; when and where it was found.
- **Closing:** answered or checked, the entry moves to **Closed** with the result and the date. A confirmed problem becomes a task of the feature or an entry in `tech-debt.md`, with a link. Decided to live with it: moved to **Accepted** with who decided and why. Nothing is deleted.
- **Read it** before saying a task or feature is done, before a release, and as soon as the missing condition appears (a device, access, an answer).
- Language: the owner's.

### tracker.md: links to the tracker

The only place that knows tracker ids. Our split and the tracker's split are independent: one task may cover several cards, one card several tasks, and a PM may split a card into sub-tasks at any time.

- **A table, one row per tracker item:** the item (system and id, link), what it is called there, which of our tasks or phases it covers, estimate and actual hours, PR.
- The tracker split a card or moved to another system: only this file changes; folders and tasks stay as they are.
- No tracker: no file.
- Language: the owner's.

### feature.md and task.md

- **`feature.md`:** what the feature is: what it lets the user do and for whom, where it lives in the code (screens, modules), what is deliberately outside it, status, links to its sources (its own `client-materials/`, `research/`), and its tasks in order with their statuses and dependencies.
- **`task.md`:** the change and why (the problem, where it came from), the estimate line `Size: <size> · Risk: <risk> — <why>`, what the task covers and what not, the done criteria, status, delivery (branch, PR, merge, release), a link to its roadmap if it has one, the line `Phases: with stops` or `Phases: without stops` for an Extra Large task, and a line `Scope: scopes/<NN-scope>/` when it belongs to a scope. A Small task's `task.md` is three or four lines: what changed, why, the estimate, the status.
- **`task.md` holds one change.** No plans, no split across branches, streams or sessions, no table of sub-tasks with statuses. The plan of one big task goes to its `roadmap.md`; sub-tasks with their own statuses are separate tasks.
- Language: the owner's.

## Size and risk: how a task is done

Every task gets two independent estimates when it arrives. **Size** says how much work there is, and so how the work is organised and how much can go wrong. **Risk** says what a mistake costs. The agent proposes both in one line with the reason, and the owner confirms or changes them. They are written in `task.md`: `Size: Large · Risk: Critical — changes the order amount`. The labels may be in the owner's language (`Размер:` / `Риск:`, `Розмір:` / `Ризик:`); the values are always these English words.

**Size:**
- **Small**: a fix of a line or two in an obvious place, nothing to decide.
- **Medium**: one change over a few files, within one session.
- **Large**: one change done in one phase, big enough that mistakes are likely.
- **Extra Large**: several sequential phases, planned in a roadmap.

**Risk:**
- **Safe**: a mistake shows at once and is easy to undo: texts, layout, internal tools, logs.
- **Sensitive**: a mistake spreads but can be fixed: shared types, constants and utilities, an API contract between front and back, a change reaching another repository, logic the user sees.
- **Critical**: a mistake costs money or data and cannot simply be undone: orders, balances, payments, deleting or migrating data, access, keys, security.

**Checking comes in two steps.**

1. **The self-check is part of the work, always.** Before the work is reported, the agent checks it, alone or with checker agents, as deep as the stricter of size and risk asks (the layers: `sds:review`, "Layers"):
   - by size: Small, lint and a read of the change; Medium, the agent's own check of the touched scenarios; Large and Extra Large, checker agents, one per layer, after every phase of an Extra Large task;
   - by risk: Safe adds nothing; Sensitive, every place using what changed is found and checked; Critical, the security layer too, at any size.

   Whatever it finds plainly wrong in our own work (a bug, a regression, an unfinished item of the task or the design, a broken project or owner's rule) the agent fixes without telling the owner, and checks again. Plainly broken things are never brought to the owner as findings. Only what needs his decision goes to him: behaviour that neither the task, the design nor his decisions define, a problem that is not ours, a fix outside the task.
2. **The deep review is a separate step, only on the owner's word**: he asks for it ("делай ревью"), or the agent proposes it with its price and he agrees. It runs through Workflow, all layers, and its findings that need a decision are gone through with the owner (`sds:review`).

An estimate whose self-check needs checker agents names their price (~N agents, time) together with size and risk; once the owner confirms it, that is permission for those agents, for an Extra Large task after every phase. It is not permission for a deep review.

**Changing an estimate:**
- Small · Safe needs no confirmation: the agent does it at once and states the estimate in its reply. Every other estimate waits for the owner's «Start» in the start poll.
- An estimate only grows, and only out loud: more work or a dangerous place found along the way, the agent stops, names the new estimate and waits for the owner.
- Only the owner lowers an estimate.

### How a task goes, by size

- **Small.** The owner says what to fix. The agent fixes it at once, runs the linter, writes `task.md` with the status "in review" and says in one line what it did.
- **Medium.** It starts one of two ways:
  1. the owner asks to present tasks one by one (a list, an audit, cards): each is presented with the `sds:task-presentation` skill;
  2. the owner says what the task is: the agent analyses it and proposes a solution, the recommended option first.

  Then the same either way: the owner picks the solution; the agent asks its questions, if any, and gives the estimate (size, risk, time, and the price of checker agents when the self-check needs them); the agent asks the start poll and the owner presses «Start»; the agent does the work, runs lint and build, checks the result itself (in the browser when there is an interface) and fixes what the check finds, writes the result to the task's `logbook.md` and sets "in review". The detailed plan is the agent's own; it is shown only when the owner asks.

  **Before any estimate the agent checks the task's whole scope itself**: every item of the card and the design, where each piece of data comes from and what is missing, what must change with it (other repositories, translations, docs, tests the project writes, migrations, settings), what is needed from others, what could not be checked. A part found at the end that the estimate missed is the failure to avoid. The scope goes into the task's `task.md` (what it covers and what not) and `open-questions.md`; the chat gets only the conclusion: the estimate, what the work is made of in one or two sentences, anything beyond the obvious change in one line, what needs the owner's decision. The plugin gives this rule before the answer, on every message that asks for an analysis or an estimate: the answer the owner sees is final: it is not sent back for its scope. An answer that gives hours without writing `task.md` in that turn, or runs past 900 characters without the owner asking for details, is only written to `scope-log.jsonl` in the SDS root for review.
- **Large.** Like Medium, but the self-check is done by checker agents, one per layer, and everything plainly wrong they find is fixed and checked again before "in review". The owner gets the result and only the questions that need him.
- **Extra Large.** The estimate and `task.md`, then `roadmap.md` with the phases (`sds:roadmap`), then the start poll of phase N and the owner's «Start». Each phase: its plan, the work, the self-check by checker agents and its fixes, an entry in `logbook.md`. Two modes, chosen by the owner and written in `task.md`:
  - `Phases: with stops` (the default): after every phase the agent waits for the owner's check and his «Start» in the start poll of the next phase;
  - `Phases: without stops` (an MVP): the owner chooses to do all phases in a row and checks the whole product at the end. A question that needs him and touches money, data or access is asked right after the phase that found it; the others are collected and asked together at the end. When the whole project is an MVP, the owner says so once and it is written in `product/plan.md`.

  Nothing inside a phase is split or recorded: its steps live only in its plan mode.
- **Critical** at any size adds the security layer to the self-check.
- **The deep review** comes after any of these only on the owner's word (see "Checking comes in two steps").

### Work done by agents

Whatever the size, code written by subagents or Workflow agents follows `sds:delegate`: before the dispatch the lead writes what is asked and what stays as it was into the task's `logbook.md`, every brief repeats both, a planner's list of changes to existing behaviour is checked before any implementer starts, and the lead reads each implementer's diff against the old version, reverts what nobody asked for and records a `Behaviour check:` line in the logbook before the result reaches the owner. The diff read catches changes nobody asked for; mistakes inside the new code are caught by the self-check that follows, run in layers by checker agents (`sds:review`, "Layers"), and fixed before the owner hears of the work.

### Review findings

Findings of the self-check that are plainly wrong are fixed in the work, without the owner. Findings of the deep review, and those of the self-check that need his decision, are small tasks with the same two estimates: risk says how bad, size how much work the fix takes. Small or Medium ones are fixed inside the current task; a Large or Extra Large one becomes a task of its own, with its own folder. The owner goes through those that need him one by one, from Critical to Safe, answers all of them first, and then the agent fixes every approved one, several agents in parallel. The procedure and the report: the `sds:review` skill. The result is one line in the task's `logbook.md`: `Review: 2 Critical, 3 Safe fixed; 1 Sensitive · Large moved to task 04`.

### Accepting the work

- The agent finishes a task of any size with "in review". "Done" is set only when the owner accepted the result.
- **A batch:** the owner says to do tasks one after another and look at them together. After the last one the agent gives a list of what to check in each; the owner tests them together, and all get "done" at once.
- Tasks in "in review" pile up: the agent sends them as one list, and the owner says in one message which are accepted.

## scopes/: tasks gathered by one goal

A request often brings several changes at once: an audit with twenty findings, a client's list of edits, a card with several bugs. Each change is a task in the feature it changes. The request itself is a **scope**: one place that says which of its items went where.

```
scopes/
  index.md                      every scope: status, goal, source
  01-security-audit/
    scope.md                    goal, source, done criteria, the item table
    logbook.md                      decisions about the scope as a whole, estimates given to the client, the closing entry
    open-questions.md                     open questions of the scope as a whole (its boundaries, order, deadline)
```

- **Tasks never live in a scope.** Each stays in its feature (or in `cross-cutting/`) as usual; the scope links to it, and its `task.md` links back with one line `Scope: scopes/<NN-scope>/`. A task belongs to one scope at most.
- **`scope.md` maps items, not tasks.** One row per item of the source, in the source's own numbering, and where it went:
  - a task, with its feature;
  - "covered by <task>": done earlier or by another task;
  - "moved out: who decided, when, why, where it lives now".

  An item waiting for the client's answer is still a task; its question sits in that task's `open-questions.md`. Several items join into one task only when they are one change and the owner agrees.
- **No task statuses in `scope.md`.** A task's status lives in its `task.md` (and the task list of its feature); a second copy goes stale.
- **Statuses:** planned, in work, paused, done, dropped, mirrored in `scopes/index.md`. A scope becomes done only through a closing entry in its `logbook.md`, written when every task is done or dropped, every move-out is recorded and its `open-questions.md` is empty.
- **Estimates:** each task carries its own. The scope's `logbook.md` records what was told to the client, with the date. Work done once for all tasks (a joint regression check, a deploy) is estimated in the scope's `logbook.md`.
- **Names** follow the goal (`01-security-audit`), numbered in order of creation; never a tracker id.
- Language: the owner's.

## Writing SDS files

SDS files are written only with the plugin's commands, run from the Bash tool, so the owner's chat shows one folded shell line instead of a full diff. The session context gives the exact command with the plugin's path:

- `node "${CLAUDE_PLUGIN_ROOT}/scripts/sds.mjs" write <file>`: a new file; an existing one only with `--replace`, a full rewrite;
- `append <file>`: adds the text to the end (a new logbook entry, a new open question); creates the file if it is missing;
- `edit <file> [--all]`: replaces text, like Edit. The input is one or more blocks: a line `<<<<<<< OLD`, the exact old text, a line `=======`, the new text, a line `>>>>>>> NEW`, and nothing outside the blocks. Each old text must occur once, or pass `--all`; text that itself holds a marker line is edited in a smaller piece.

The text always comes in a quoted heredoc (`<<'EOF' … EOF`), from the Bash tool: from PowerShell the commands are refused, since it breaks non-Latin text. `write` and `append` make missing folders themselves, so no `mkdir`. A new task starts with its `task.md`: other files of a task folder that has no `task.md` yet are refused; several files in one call go after it, joined with `&&`. Every command runs the checks below and writes nothing when one fails, or when no text came. Write and Edit into an SDS folder are refused with these commands as the hint. Binary client files (PDF, images, spreadsheets) are copied into `client-materials/` with `cp` or `Copy-Item`.

## What the plugin refuses

Before every write into an SDS folder the plugin checks the file and refuses the write, and the reason comes back to Claude. It refuses:

- a new task, feature or scope while `features/index.md` is missing;
- a new task or feature file under a feature the map does not name;
- a `task.md` outside `features/<feature>/tasks/<NN-task>/` or `cross-cutting/tasks/<NN-task>/`;
- a new cross-cutting `task.md` without its `Why cross-cutting:` line;
- a new `task.md` without its `Size: … · Risk: …` line;
- a new roadmap (`roadmap.md` or `roadmaps/…`) of a task whose `task.md` is not `Size: Extra Large`;
- in a `task.md`: a table that splits work by stream, group, wave, agent or session; a table of several tasks or items with statuses; a plan section longer than three lines.

It also refuses, unless the file carries a line `One change because: <why>` in the owner's language (`Одна зміна, бо: …`, `Одно изменение, потому что: …`): two or more branch names in a `task.md`, four or more item numbers in a row, a new task folder named after a source (audit, review, fixes, bugs, card, items, a date).

Only problems the write brings in count, so files written before these rules can still be edited. A refusal is a signal to re-file the work, not to reword the file past the check.

It also refuses any other Bash or PowerShell command that writes into an SDS folder (a redirect, a heredoc, `tee`, `sed -i`, a copy or move into it, `mkdir`, `rm`, a script of `python`, `node` and the like that names it): the check cannot see what such a command writes. Only the plugin's `write`, `append` and `edit` commands and binary copies into `client-materials/` pass. Reading SDS through the shell, and sending its text to files elsewhere, passes.

## What the plugin finds for every message

On every message of the owner the plugin searches the project's SDS for the message's words, widened with common work words in English (бекенд → backend) and with the other names of a word in `domain.md`, and puts the best lines, with their paths, into the agent's context. Questions about the project's history, decisions, tasks or who did what are answered from those files, opened and read, never from memory.

## tech-debt.md: found and not fixed

What you notice along the way and do not fix, because nobody asked, goes here: not into someone else's diff and not into oblivion.

- Entries `TD-NN`; numbers are never reused. Each has: **Origin** (whose code: the client's or ours), what is wrong, what it threatens in practice, how to fix it and how long that takes, when and where it was found, whether it was checked against the code.
- Open entries are ordered by what they cost, not by number. Fixed: moved to **Closed** with the commit. Decided to live with it: moved to **Accepted** with who decided and why, so nobody "fixes" it later. Nothing is deleted.
- Who pays for fixing someone else's code is the project's own rule, written in its `CLAUDE.md`.

## domain.md: the domain's words in plain language

The owner is not obliged to know the client's jargon (affiliate, broker, cap in one project; residence permit, citizenship in another), and it must be explained the same way every time, not reinvented in each session.

- **Contents:** first two or three sentences on what the product does. Then, per word: how the client and the interface say it → what it is in plain words → what it is called in code (table, model, field). Group by meaning (who is who, an object's path, money), not alphabetically.
- **Every definition is checked against the code or the client's words.** Anything unconfirmed is marked **unverified**, not written as confident text.
- **Read it** before explaining anything from the domain to the owner or writing to the client. **Add to it** as soon as a word appears in conversation or code that is not there, or a definition turns out inaccurate.

## client.md: the client's rules

Every client has their own requirements for how to work with them: how to estimate, where tasks live, what is paid, how PRs look. They must be followed the same way every time, not remembered anew in each session.

- **Contents:** who is who on the client's side (roles, no contacts); terms (what is paid and how); a task's path from appearing to closing; git and PR rules; environment (what may be run, what may not); tools (where tasks live and how to get there); habits and wishes.
- **Next to every rule: who said it, where, when, and its status**, e.g. "tech lead, chat, 2026-10-09". Not final yet: **pending agreement**. The client's fresh direct word outweighs an old document.
- **Rules the client set go here, not to memory.** Memory keeps how to work with the owner.
- **Read it** before taking a task, giving an estimate, writing to the client or opening a PR. **Add to it** as soon as the client voices a new wish or changes an old one.

## client-materials/: what the client gave

Documents, answers and links from the client are scattered across messengers, mail and drives. Here they sit next to the records they concern, and never reach the repository.

- **Where:** material about one feature (its spec, our questions and the answers, estimates, links to its originals) goes into that feature: `features/<feature>/client-materials/`, with its own `links.md`; material of a cross-cutting task goes into `cross-cutting/client-materials/`. The root `client-materials/` keeps what belongs to the whole project: terms and contract, the timesheet, the product plan, reports to the client, a shared design file, a document several features rely on. The root `links.md` ends with one pointer line per folder that has materials.
- **Contents:** documents, answers to our questions, spreadsheets, reference sites, logos, photos, as received, with the date in the file name. Binary client files (PDF, images, spreadsheets) are copied into `client-materials/` with `cp` or `Copy-Item`; Markdown only with the plugin's write commands. Plus copies of what we sent the client (questions, proposals, estimates): the client's answers often live right inside them.
- **The original stays where people work on it** (a shared document, a spreadsheet, a drive). `links.md` lists links to such originals, one line each on what it is.
- **Not here:** rules of working with the client (`client.md`), passwords and keys (only where they are kept).

## research/: gathered from outside

Research is expensive, and its result must outlive the session that produced it.

- **Contents:** facts from the world that decisions rely on: what competitors do, what regulations and documentation say, market figures, technology comparisons. Not plans and not decisions: a decision goes to a logbook with a link to the report.
- **One report per topic, dated:** `<topic>-YYYY-MM-DD.md`; sub-reports in a folder of the same name.
- **Every claim has a source and a reliability mark:** no mark means seen directly; "likely"; "unverified"; "estimate".
- **A report is never rewritten after the fact.** What surfaced later or proved wrong goes to a logbook; where a logbook and a report disagree, the logbook wins.
- Sub-reports written by agents may be in English.

## product/: what we build and in what order

The product level, above features. A feature says what one part of the product is and what work went into it; `product/` says what the product should be overall and which stages it is built in.

- **`vision.md`**: what the product is for and for whom, what counts as done, what we deliberately do not do. Changes rarely, only when the idea itself changes.
- **`plan.md`**: the product's stages: what each includes, in what order, which one we are on, what is still undecided. Each stage lists its features and tasks, which live in `features/`, and links to them.
- **No duplicates:** stack and commands live in the project's `CLAUDE.md`, reasons in the logbooks, prices and agreements with the client in `client.md` and the logbooks. The plan links to them.
- Not yet agreed with the client or the owner: **pending agreement**.

## releases.md: what is deployed where

- A row for every deploy or rollback, right after it: date, tag, what went in (PR, commit), migrations applied for the first time. One table per server, newest on top, the current tag marked.
- Only *what is where*. *Why* goes to a logbook.

## runbooks/: procedures for servers

- One file per server: access, deploy and rollback, how to check its state, manual database work, the traps of this particular server.
- Procedures only: the history of events goes to a logbook. **No passwords or keys**, only where they are kept.
- A procedure changed or a new one was worked out: update the file the same day.
