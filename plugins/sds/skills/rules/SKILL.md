---
name: rules
description: Full rules of SDS (Solo Dev System), a project's working records kept outside its repository - logbook, tech-debt.md, domain.md, client.md, client-materials, research, product, roadmaps, releases.md, runbooks. Load before creating or editing any file in a project's SDS folder, before deciding where a decision, found problem, plan, client material or other project record belongs, and before writing a roadmap.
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
| `logbook/` | decisions, their reasons, and how each thread of work ended | every project | English |
| `tech-debt.md` | found and not fixed | every project | English |
| `domain.md` | the domain's words in plain language | every project | owner's |
| `client.md` | how the client wants to be worked with | there is a client | owner's |
| `client-materials/` | everything the client gave, and copies of what we sent | the client sent something | as received |
| `research/` | facts gathered from outside that decisions rely on | research was done | owner's |
| `product/` | what the product is for and its plan by stages | there is a product, not a one-off task | owner's |
| `roadmaps/` | plans of big tasks; finished ones in `roadmaps/archive/` | such a task is taken into work | owner's choice |
| `releases.md` | what was deployed where and when | we deploy ourselves | English |
| `runbooks/` | procedures, one file per server | we run servers ourselves | English |

"Owner's" is the language the owner speaks with Claude: those files exist to explain things to the owner.

**Not in SDS:**
- Claude Code auto memory: how to work with the owner and short references, no task status. The plugin keeps it in `~/.claude/memory/<key>/`.
- Tasks and their state: they live in the project's tracker.
- General technical knowledge not tied to the project, skills, Claude Code settings.

**A legacy SDS inside a repository** is never committed. If `.claude/` is not ignored (team repositories sometimes commit it for shared settings), `.claude/sds/` must be in `.git/info/exclude`; check with `git check-ignore -v .claude/sds/x`. That is local and needs no commit. Editing `.gitignore` needs the owner's permission to commit. New SDS folders are never created inside repositories.

## logbook/: write the decision while the reason is still known

Git says *what* changed and rarely *why*: a commit is written while the reason is obvious, so the reason is what gets left out. Half of the reasons never live in code at all: they were agreed with the client on a call or decided weeks before the first line.

- **Write as soon as something is decided**, the same day, even if no code follows. Three to five lines: the decision, the reason, the rejected alternative. Decisions without a commit evaporate first, so they deserve the discipline most.
- **Write when something is finished**: a task, a phase, a fix, a one-off request. The entry closes the thread: what it became (commit, PR, merge, deploy tag), what was checked, what was **deliberately** not done and why, what is blocked and on whom. Without it a deliberate omission reads as an oversight, and the next person "fixes" it.
- Nothing decided and nothing shipped, nothing written. The logbook follows the work, not the calendar.
- **One file per thread of work**, named after the thing in the product (`status-mapping.md`, `lead-delivery.md`), not per PR and not per roadmap. Entries oldest first, each headed `## YYYY-MM-DD — <title>`, so the whole project's history is one search by date.
- **Not here:** how the code works (the code's job), task lists (roadmap and tracker), addresses, keys, passwords, client data.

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

Documents, answers and links from the client are scattered across messengers, mail and drives. Here they sit in one place, next to the rest of the project's records, and never reach the repository.

- **Contents:** documents, answers to our questions, spreadsheets, reference sites, logos, photos, as received, with the date in the file name. Plus copies of what we sent the client (questions, proposals, estimates): the client's answers often live right inside them.
- **The original stays where people work on it** (a shared document, a spreadsheet, a drive). `links.md` lists links to such originals, one line each on what it is.
- **Not here:** rules of working with the client (`client.md`), passwords and keys (only where they are kept).

## research/: gathered from outside

Research is expensive, and its result must outlive the session that produced it.

- **Contents:** facts from the world that decisions rely on: what competitors do, what regulations and documentation say, market figures, technology comparisons. Not plans and not decisions: a decision goes to the logbook with a link to the report.
- **One report per topic, dated:** `<topic>-YYYY-MM-DD.md`; sub-reports in a folder of the same name.
- **Every claim has a source and a reliability mark:** no mark means seen directly; "likely"; "unverified"; "estimate".
- **A report is never rewritten after the fact.** What surfaced later or proved wrong goes to the logbook; where the logbook and a report disagree, the logbook wins.
- Sub-reports written by agents may be in English.

## product/: what we build and in what order

The product level, not a single task. A roadmap says how to do one big task in several passes; `product/` says what the product should be overall and which stages it is built in.

- **`vision.md`**: what the product is for and for whom, what counts as done, what we deliberately do not do. Changes rarely, only when the idea itself changes.
- **`plan.md`**: the product's stages: what each includes, in what order, which one we are on, what is still undecided. When a big part of a stage is taken up, a roadmap grows from it in `roadmaps/`, and the plan links to it.
- **No duplicates:** stack and commands live in the project's `CLAUDE.md`, reasons in the logbook, prices and agreements with the client in `client.md` and the logbook. The plan links to them.
- Not yet agreed with the client or the owner: **pending agreement**.

## releases.md: what is deployed where

- A row for every deploy or rollback, right after it: date, tag, what went in (PR, commit), migrations applied for the first time. One table per server, newest on top, the current tag marked.
- Only *what is where*. *Why* goes to the logbook.

## runbooks/: procedures for servers

- One file per server: access, deploy and rollback, how to check its state, manual database work, the traps of this particular server.
- Procedures only: the history of events goes to the logbook. **No passwords or keys**, only where they are kept.
- A procedure changed or a new one was worked out: update the file the same day.

## roadmaps/: plans of big tasks

**When one is needed:** a big task made of sequential, interdependent phases, each implemented through its own plan mode. Plan first, do not jump into code. Signs: a feature spanning days or weeks; several screens or layers; phases where the next relies on the previous ("first the API, then the list, then the form").

- **A roadmap serves exactly one big task from the tracker**, split into numbered phases. Each phase is a shippable unit (its own commit or PR) and its own plan mode.
- **File:** `roadmaps/<topic>-<YYYY-MM-DD>.md`. Contents: metadata, locked decisions, cross-cutting rules, the phases (each with where it plugs into the code, tests, risk, who does it), a file map, what is reused. If a roadmap-writing skill is installed, use its format.
- **It appears when the task is taken into work** and lives while the task is being done. No task in work, no roadmap.
- **When the task is finished**, move the roadmap to `roadmaps/archive/` and carry its decisions into the logbook. The archive is history: do not read or search it by default (leave it out of searches of the SDS); open it only when the owner asks or a logbook entry points to it.
- **A product stage is never a roadmap.** Stages live in `product/plan.md`, tasks in the tracker. A scope covering several tracker cards is a plan, not a roadmap.
- A small task needs no roadmap.
- **A roadmap is a plan, not permission to implement.** After writing it, wait for the owner's explicit "start phase N".
