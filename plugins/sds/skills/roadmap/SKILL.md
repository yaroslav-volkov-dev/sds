---
name: roadmap
description: Write the execution roadmap of an Extra Large SDS task - one task of several sequential, interdependent phases, each implemented through its own plan mode and self-checked by checker agents. Use when the owner asks for a roadmap ("сделай роадмап", "план выполнения", "make a roadmap"), or when a task estimated Extra Large needs its phases before any code is written. Not for Small, Medium or Large tasks, single-file changes, or product stage plans.
---

# Roadmap: the execution plan of one Extra Large task

A roadmap is not a list of features per quarter. It is a detailed, verified plan of **one task estimated Extra Large** (sds:rules, "Size and risk"), broken into numbered phases. Each phase is a shippable unit of its own (its own commit, or several, in the task's one branch and PR; lint and build green after the phase) and is implemented through its own plan mode.

## When

- **Only for an Extra Large task.** Its `task.md` says `Size: Extra Large`; the plugin refuses a roadmap of any other task. A smaller task is done without phases. If a task turns out bigger than estimated, the new size is agreed with the owner and the `Size` line changed first.
- **One task, not a feature.** Parts that could be done separately, in another order, with their own estimate and result (separate PRs or releases, different repositories) are separate tasks: they go to the feature's task list, each with its own folder, not into one roadmap.

## Hard rules

- **A plan, not permission to implement.** Finish the roadmap and stop. Wait for the owner to say to start phase N.
- **Every phase is shippable on its own**: its own commit (or several) in the task's one branch and PR; lint and build green after the phase.
- **Every phase ends with the self-check by checker agents** (sds:review): what is plainly wrong is fixed without the owner, only what needs his decision goes to him. A deep review through Workflow only on his word. The phase mode decides what happens next:
  - `Phases: with stops` (the default): after each phase the agent waits for the owner's check and "start the next phase";
  - `Phases: without stops` (an MVP): the agent goes through all phases in a row; questions that need the owner and touch money, data or access are asked right after the phase that found them, the others together at the end.
  The mode is a line in `task.md`, so another session continuing the task knows it.
- **Nothing inside a phase is split or recorded.** The steps of a phase live only in its plan mode. A phase too big for one plan becomes two phases, not sub-phases.
- **Verify before you cite.** Every file path and insertion point in the roadmap is checked to exist (Glob, Grep, ls). Anything unverified is marked as an assumption.
- **A plan of action, not a register.** Decisions with their reasons go to the task's `logbook.md`; unanswered questions and things that cannot be checked go to its `open-questions.md`. The roadmap only links to those entries and says which phase each open question blocks: once the task is done, nobody reads its roadmap again.
- **Phase estimates sum to the stated total.**
- **Where:** `roadmap.md` in the task's folder, or `roadmaps/<topic>-<YYYY-MM-DD>.md` when the task gets more than one plan over time.
- Language: the owner's choice.

## Sections, in order

1. **Title**: `# <Task> — Roadmap`.
2. **Metadata**: `Created:`, `Updated:` (with the reason of each update), `Goal:`, `Dependencies:` (backend, design, contracts, with status), `Out of scope:`, `Estimate:` (a range in working days and what shortens or lengthens it).
3. **Relies on**: links to the decisions in `logbook.md` (one line each; the reasoning stays there) and to the `open-questions.md` entries with the phase each one blocks. Write new decisions and open questions into those files first, then link them here.
4. **Rules for every phase**: architecture rules, what must stay green, tests (only where the project already writes them), interface language.
5. **Numbered phases**, `## Phase N — Title (~Xd)`, each with:
   - **Goal**: one line.
   - **Scope**: what is in, and pointedly what is out.
   - **Approach**: how, concretely.
   - **Insertion points**: real, verified file paths.
   - **Reuse and new code**: what exists already and what is new.
   - **Risk**: Safe, Sensitive or Critical, and the risky part.
   - **Done when**: the checks that mean the phase is done.
6. **File map**: a tree of new files and the existing files that change.
7. **Reuse inventory**: need, what is reused, verified path.
8. Optional: **Deliberately untouched**, with the reason.

## Skeleton

```markdown
# <Task> — Roadmap

**Created:** <YYYY-MM-DD>
**Goal:** <the outcome in one paragraph>
**Dependencies:** <backend, design, contracts: done / pending>
**Out of scope:** <what this roadmap deliberately leaves out>
**Estimate:** ~<lo>–<hi> working days; ~<n> if <condition>.

## Relies on
- Decisions: <logbook.md entry date — title>, …
- Open: OPEN-<NN> <one line> — blocks Phase <n>.

## Rules for every phase
- <architecture, what stays green, tests, interface language>

---

## Phase 1 — <…> (~Xd)
**Goal:** …
**Scope:** … **Out:** …
**Approach:** …
**Insertion points:** `path/to/file.ts` …
**Reuse:** … **New:** …
**Risk:** Sensitive — <the risky part>.
**Done when:** … · … · lint and build green.

---

## File map
<tree of new and changed files>

## Reuse inventory (verified <YYYY-MM-DD>)
| Need | Reuse | Path |
|---|---|---|
```

## Process

1. **Read the source fully** (spec, contract, design). Extract the real requirements, not the headline.
2. **Survey the code**: what is reused and what is new. Read-only search agents are fine here; a multi-agent Workflow is not.
3. **Verify every path** you cite; drop or mark the ones that do not resolve.
4. **Order phases by dependency**: unblocking first, then data and API, then the interface on top of them, polish last.
5. **Write decisions and open questions** into the task's `logbook.md` and `open-questions.md`, then write the roadmap.
6. **Stop.** Give the owner the phases and the estimate, and wait for the owner to say to start phase N.
