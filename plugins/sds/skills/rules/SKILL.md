---
name: rules
description: Full rules of SDS (Solo Dev System), a project's working records kept outside its repository - a map of the product's features with their tasks, logs, roadmaps, open items and tracker links, scopes (tasks from several features gathered by one goal, with the plan of parallel work), plus tech-debt.md, domain.md, client.md, client-materials, research, product, releases.md, runbooks. Load before creating or editing any file in a project's SDS folder, before deciding where a decision, task, found problem, open question, plan, client material or other project record belongs, and before writing a roadmap.
---

# SDS rules

SDS (Solo Dev System) is how one developer runs projects with AI agents: the owner directs, agents do the work. Each project keeps its working records in one SDS folder that follows these rules.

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
| `features/` | the map of the product's features (`index.md`) and the work on each: tasks, logs, roadmaps, open items, tracker links | the map: when the SDS starts, before the first task is filed; a feature's own file: with its first task | see below |
| `cross-cutting/` | tasks that apply one mechanism across the whole product rather than change one feature, laid out like a feature | such a task appears | see below |
| `scopes/` | tasks from different features gathered by one goal (an audit, a client's list of edits): which item of the source went to which task, and how the work is split across parallel sessions | a request brings several changes | owner's |
| `log.md` | decisions about the project as a whole, not tied to one feature | such a decision is made | English |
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

**Older SDS folders** may still have `logbook/` and `roadmaps/` from the previous layout. Keep reading them as they are; they move into `features/` only when the owner asks. New work always goes into `features/`. SDS folders started before the feature map may also hold "features" named after one card or one bug: those are tasks. They are regrouped under the map when the owner asks; new tasks go under the map from the start.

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
    log.md                      decisions about the feature as a whole
    tracker.md                  links to tracker items (only if there is a tracker)
    open.md                     open items of the feature as a whole
    client-materials/           what the client gave about this feature and copies of what we sent, with its own links.md
    tasks/
      01-local-pushes/          a task: one change to the feature
        task.md                 the change and why, what it covers, done criteria, status, delivery (branch, PR), its scope if any
        log.md                  decisions and results of this task
        roadmap.md              the execution plan, if the task is big
        open.md                 open questions and what could not be checked
```

- **The map comes first.** `features/index.md` is the map of the product: every feature, one line on what it is and where it lives (screens, modules), its status. A project that already has code gets its map before the first task is filed: go through the app's screens and navigation, the backend's modules and the tracker's cards, group them the way the user sees the product, and show the map to the owner. A new product starts its map with its first feature. The map lists features before they have files: a feature gets its own file or folder with its first task. Each row names the feature's folder (`water/`), so a task can be filed against it and the plugin's write check can find it. No map, no task: the plugin refuses a new task, feature or scope while `features/index.md` is missing.
- **Filing a task: find its feature on the map first.** A fix goes to the feature whose behaviour it changes; a task that grew out of another one usually goes to the same feature. A new feature only when the product gains a capability it did not have, and it goes on the map first. Two features fit equally well: ask the owner, naming both.
- **A state is not a feature.** What many features have or can be in (working offline, the theme, analytics, system bars and insets, adapting to the device) is not a part of the product the user sees and never becomes a feature. A fix visible in one place goes to that place's feature even when the change sits in shared code; the task says so. Work that changes the whole product and has no single place is a task in `cross-cutting/` (below); a decision about the project as a whole that is not a task goes to the root `log.md`.
- **`cross-cutting/`: tasks of the whole product.** Laid out like a feature at the SDS root: `index.md` lists the tasks with their statuses, `tracker.md` links the cards, `tasks/<NN-task>/` holds each task with the same files as a feature's task, `client-materials/` holds what the client gave about these tasks. Examples: system bars and insets on every screen, keyboard handling for all inputs, one access check for all routes.
  - A cross-cutting task is **one mechanism applied everywhere**, and its `task.md` names it in one line: `Why cross-cutting: <the mechanism>`, written in the owner's language (`Чому наскрізна: …`, `Почему сквозная: …`).
  - **It is never a basket.** Independent fixes that happen to be many (an audit's findings, a client's list) are tasks of the features they change, gathered in a scope (`scopes/`, below).
- **A file or folder appears when it is first needed.** A small feature is one file `features/<feature>.md` with the same sections; it becomes a folder when it grows. A task is a line in `feature.md` until it needs its own log, plan or open items; then it gets a folder.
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
- **Statuses.** Feature: idea (not in the product yet), in work (one of its tasks is in work), paused, done (in the product, nothing of it in work or open), dropped. Task: planned, in work, in review, done, dropped. The status sits at the top of `feature.md` and `task.md` and is mirrored in `features/index.md` (feature) and in the task list of `feature.md` (task).
- **No archive.** A feature with nothing in work keeps the status "done" where it is: the next task about it goes into the same feature and puts it back "in work". Nothing is moved.
- **Read before work:** `features/index.md`, then the feature and the task being worked on. Features and tasks that are done or dropped are not read by default; open them when the work returns to them or a log points there.
- **Done means nothing is left open.** A task is done only when its `open.md` has no open entries; a feature is done only when all its tasks are done or dropped and its own `open.md` is empty. See `open.md` below.

### log.md: write the decision while the reason is still known

Git says *what* changed and rarely *why*: a commit is written while the reason is obvious, so the reason is what gets left out. Half of the reasons never live in code at all: they were agreed with the client on a call or decided weeks before the first line.

- **Where:** in the log of the task the decision concerns; a decision about the whole feature (its split, its architecture) in the feature's `log.md`; a decision about the project as a whole, tied to no feature, in `log.md` at the SDS root.
- **Write as soon as something is decided**, the same day, even if no code follows. Three to five lines: the decision, the reason, the rejected alternative. Decisions without a commit evaporate first, so they deserve the discipline most.
- **Write when something is finished**: a task, a phase, a fix, a one-off request. The entry closes the thread: what it became (commit, PR, merge, deploy tag), what was checked, what was **deliberately** not done and why, what is blocked and on whom. Without it a deliberate omission reads as an oversight, and the next person "fixes" it.
- Nothing decided and nothing shipped, nothing written. The log follows the work, not the calendar.
- Entries oldest first, each headed `## YYYY-MM-DD — <title>`, so the whole project's history is still one search by date across all logs.
- **Not here:** how the code works (the code's job), task lists (`feature.md`), open questions (`open.md`), addresses, keys, passwords, client data.
- Language: English.

### roadmap.md: the plan of one task

**When one is needed:** a big task made of sequential, interdependent phases, each implemented through its own plan mode. Plan first, do not jump into code. Signs: work spanning days; several screens or layers; phases where the next relies on the previous ("first the API, then the list, then the form").

- **A roadmap belongs to exactly one task** and lives in its folder: `roadmap.md`, or `roadmaps/<topic>-<YYYY-MM-DD>.md` when the task has more than one plan over time. Contents: metadata, locked decisions, cross-cutting rules, the phases (each with where it plugs into the code, tests, risk, who does it), a file map, what is reused. If a roadmap-writing skill is installed, use its format.
- **A roadmap is a plan of action, not a register.** What could not be checked, what is still unclear, what is decided goes to `open.md` and `log.md`, never into the roadmap: when the task is done, nobody reads its roadmap any more.
- **A plan over several tasks is not a roadmap.** The split of a feature into tasks, their order and dependencies is the task list of `feature.md`. How a scope's tasks are split across parallel sessions is the scope's `plan.md`. Product stages live in `product/plan.md`.
- A small task needs no roadmap.
- **A roadmap is a plan, not permission to implement.** After writing it, wait for the owner's explicit "start phase N".
- Language: the owner's choice.

### open.md: what is still open

Questions nobody has answered yet and things that could not be checked (no device, no access, no second account, no data) must not get lost in a log or a plan. They live here until they are closed.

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
- **`task.md`:** the change and why (the problem, where it came from), what the task covers and what not, the done criteria, status, delivery (branch, PR, merge, release), a link to its roadmap if it has one, and a line `Scope: scopes/<NN-scope>/` when it belongs to a scope.
- **`task.md` holds one change.** No plans, no split across branches, streams or sessions, no table of sub-tasks with statuses. The plan of one big task goes to its `roadmap.md`; the split of a scope's tasks goes to the scope's `plan.md`; sub-tasks with their own statuses are separate tasks.
- Language: the owner's.

## scopes/: tasks gathered by one goal

A request often brings several changes at once: an audit with twenty findings, a client's list of edits, a card with several bugs. Each change is a task in the feature it changes. The request itself is a **scope**: one place that says which of its items went where, and how the work on them is split.

```
scopes/
  index.md                      every scope: status, goal, source
  01-security-audit/
    scope.md                    goal, source, done criteria, the item table
    log.md                      decisions about the scope as a whole, estimates given to the client, the closing entry
    open.md                     open items of the scope as a whole (its boundaries, order, deadline)
    plan.md                     how its tasks are split across parallel sessions, while such work runs
    plans/<NN>-<YYYY-MM-DD>.md  earlier splits, frozen
```

- **Tasks never live in a scope.** Each stays in its feature (or in `cross-cutting/`) as usual; the scope links to it, and its `task.md` links back with one line `Scope: scopes/<NN-scope>/`. A task belongs to one scope at most.
- **`scope.md` maps items, not tasks.** One row per item of the source, in the source's own numbering, and where it went:
  - a task, with its feature;
  - "covered by <task>": done earlier or by another task;
  - "moved out: who decided, when, why, where it lives now".

  An item waiting for the client's answer is still a task; its question sits in that task's `open.md`. Several items join into one task only when they are one change and the owner agrees.
- **No task statuses in `scope.md`.** A task's status lives in its `task.md` (and the task list of its feature); a second copy goes stale.
- **Statuses:** planned, in work, paused, done, dropped, mirrored in `scopes/index.md`. A scope becomes done only through a closing entry in its `log.md`, written when every task is done or dropped, every move-out is recorded and its `open.md` is empty.
- **Estimates:** each task carries its own. The scope's `log.md` records what was told to the client, with the date. Work done once for all tasks (a joint regression check, a deploy) is estimated in `plan.md`.
- **Names** follow the goal (`01-security-audit`), numbered in order of creation; never a tracker id.
- Language: the owner's.

### plan.md: parallel work

When the owner runs several sessions at once, each in its own worktree and branch, the coordinating session writes the scope's `plan.md` before they start, and the owner approves it. While the sessions run, the plan is frozen; a change is a dated amendment.

- **Header:** status (draft, approved by the owner with the date, running, merged, abandoned), repository, base commit.
- **For each stream:**
  - its branch and its tasks in order;
  - the code it owns, named by what it is (a route's method and path, a function, a file); line numbers only as hints at the base commit;
  - the files it creates;
  - where its new imports go (the exact line they follow) and the names it imports, never a name another stream imports;
  - when it is done, and the message the owner pastes into the new session.
- **Shared files** (a lockfile, a compose file, translations, a shared package) have one owner stream each, or none may touch them. Nothing is reformatted and nothing is appended at the end of a shared file.
- **Conflicts:** git reports a conflict for changes on neighbouring lines too, not only on the same lines, so streams keep untouched code between them. Before merging, each stream's diff stays inside its own code, and the coordinator runs `git merge-tree --write-tree` for every pair of committed branches and against the base.
- **Writing SDS while sessions run:** only the coordinating session writes shared files (`scopes/`, `features/index.md`, every `feature.md`, `cross-cutting/index.md`, `tech-debt.md`, `releases.md`, the root `log.md`), and edits them rather than rewriting them whole. A stream session writes only its own tasks' folders, and puts what it finds along the way in its task's log for the coordinator to move. SDS is not in git: two sessions writing one file lose an update.
- **Parallel sessions need the global SDS.** A session in another worktree sees an SDS kept inside the repository as the main checkout's folder, which is not its own; run `/sds:migrate` before parallel work.
- When the work is merged, the plan moves to `plans/` and the next split starts a new `plan.md`.

## What the plugin refuses

Before every Write or Edit into an SDS folder the plugin checks the file and refuses the write (the reason comes back to Claude, one line to the owner). It refuses:

- a new task, feature or scope while `features/index.md` is missing;
- a new task or feature file under a feature the map does not name;
- a `task.md` outside `features/<feature>/tasks/<NN-task>/` or `cross-cutting/tasks/<NN-task>/`;
- a new cross-cutting `task.md` without its `Why cross-cutting:` line;
- in a `task.md`: a table that splits work by stream, group, wave, agent or session; a table of several tasks or items with statuses; a plan section longer than three lines.

It also refuses, unless the file carries a line `One change because: <why>` in the owner's language (`Одна зміна, бо: …`, `Одно изменение, потому что: …`): two or more branch names in a `task.md`, four or more item numbers in a row, a new task folder named after a source (audit, review, fixes, bugs, card, items, a date).

Only problems the write brings in count, so files written before these rules can still be edited. A refusal is a signal to re-file the work, not to reword the file past the check.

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
- **Contents:** documents, answers to our questions, spreadsheets, reference sites, logos, photos, as received, with the date in the file name. Plus copies of what we sent the client (questions, proposals, estimates): the client's answers often live right inside them.
- **The original stays where people work on it** (a shared document, a spreadsheet, a drive). `links.md` lists links to such originals, one line each on what it is.
- **Not here:** rules of working with the client (`client.md`), passwords and keys (only where they are kept).

## research/: gathered from outside

Research is expensive, and its result must outlive the session that produced it.

- **Contents:** facts from the world that decisions rely on: what competitors do, what regulations and documentation say, market figures, technology comparisons. Not plans and not decisions: a decision goes to a log with a link to the report.
- **One report per topic, dated:** `<topic>-YYYY-MM-DD.md`; sub-reports in a folder of the same name.
- **Every claim has a source and a reliability mark:** no mark means seen directly; "likely"; "unverified"; "estimate".
- **A report is never rewritten after the fact.** What surfaced later or proved wrong goes to a log; where a log and a report disagree, the log wins.
- Sub-reports written by agents may be in English.

## product/: what we build and in what order

The product level, above features. A feature says what one part of the product is and what work went into it; `product/` says what the product should be overall and which stages it is built in.

- **`vision.md`**: what the product is for and for whom, what counts as done, what we deliberately do not do. Changes rarely, only when the idea itself changes.
- **`plan.md`**: the product's stages: what each includes, in what order, which one we are on, what is still undecided. Each stage lists its features and tasks, which live in `features/`, and links to them.
- **No duplicates:** stack and commands live in the project's `CLAUDE.md`, reasons in the logs, prices and agreements with the client in `client.md` and the logs. The plan links to them.
- Not yet agreed with the client or the owner: **pending agreement**.

## releases.md: what is deployed where

- A row for every deploy or rollback, right after it: date, tag, what went in (PR, commit), migrations applied for the first time. One table per server, newest on top, the current tag marked.
- Only *what is where*. *Why* goes to a log.

## runbooks/: procedures for servers

- One file per server: access, deploy and rollback, how to check its state, manual database work, the traps of this particular server.
- Procedures only: the history of events goes to a log. **No passwords or keys**, only where they are kept.
- A procedure changed or a new one was worked out: update the file the same day.
