---
name: delegate
description: How the lead agent hands code work to subagents or Workflow agents and controls it - the brief that keeps everything not asked for as it was, the check of the plan before any implementer starts, each implementer's list of behaviour changes, and the lead's own read of every diff against the old version before the result goes to the owner. Use before dispatching any agent that will change code (Agent, Workflow, a planner whose plan implementers follow), when writing such a brief, and when an implementer reports back.
---

# Delegating code work to agents

An implementer agent does not see the conversation, the owner's decisions or the old behaviour the owner relies on. Left to itself it rebuilds a component the way it thinks best, and working behaviour changes on the way: a request goes out at another moment, an error is shown twice, a field disappears from a request. Nobody asked for it, and nobody notices until the owner finds it. Research on coding agents shows the same: without stated boundaries agents act outside the task in a notable share of runs, and their own summaries leave such changes out.

The lead agent owns the result. An agent's change the owner did not ask for is the lead's change: it is reported as "I changed X, before it was Y", never as the agent's choice.

## 1. Before the brief: what stays as it was

Before any implementer starts, the lead reads the current code of every component and service the work touches, and writes two lists:

- **Changes asked for**: each item of the task, the design and the owner's decisions, with its source (task.md, the design frame, a logbook entry with its date).
- **Kept as it was**: the behaviour of the touched code that the task does not mention, in observable terms: which requests go out and when, what their bodies hold, what happens after success and after an error (messages, toasts, refreshes), what is stored, initial values, empty states, what is hidden and how. Format: `WHEN <condition> THEN it keeps <current behaviour>`.

Both lists go into the task's `logbook.md` (an entry "Brief for agents") before the dispatch, so they survive compaction and the reviewers get them too.

## 2. The brief

Every brief to an agent that may change code carries the text of `implementer-brief.md` (next to this skill), filled in. Rules for the brief:

- It repeats the boundaries in its own text. A subagent does not read this conversation, and built-in agents such as Explore and Plan do not read CLAUDE.md: a reference to "the rules" is not enough.
- No words that hand the agent the decision about what the code should be: "redesign", "rebuild", "rework", "improve", "make it better", "as you see fit", "you own this code", "be ambitious". Research by Anthropic measured such framing multiplying unrequested rewrites, and a "no drive-by refactors" line next to it did not stop them. Write "extend the existing component, change the least code that does the item".
- Components that share state or a service go to one implementer, one after another, not to several in parallel.
- An agent's report must list its behaviour changes (section "Behaviour changes"; for a Workflow agent with a schema, a `behaviourChanges` array). An empty list is an answer too, and is checked against the diff.
- An agent that finds an item cannot be done without changing kept behaviour does not change it: it stops and returns the question.

## 3. A planner's plan is checked before implementers start

When a planner agent writes the plan, the plan has a section "Changes to existing behaviour": one row per change, `component · now (file, method) · after · source item`. The lead reads that section and the plan's steps before dispatching anyone:

- a row without a source item is struck out of the plan and becomes a question to the owner;
- an empty section for work that rewrites existing components is a reason to re-read the plan, not a sign that all is well;
- an unclear point is marked `[NEEDS CLARIFICATION: question]` by the planner and decided by the owner, not by the planner.

## 4. After each implementer: the lead reads the diff

Not the report: the diff. For each implementer, before the next step (the next implementer, an integrator, the review, the answer to the owner):

1. `git diff --stat` against the state before the agent, then the diff of every existing file it changed. New files matter less here; existing files are where working behaviour is lost.
2. Every removed or changed line of old logic (`-` lines, removed methods and template blocks, changed request bodies, subscriptions, refreshes, error handling, storage, defaults) is traced to an item of "Changes asked for". No item: the change is reverted at once, without asking: it was never asked for. A change that looks needed becomes a question to the owner, not code.
3. The agent's "Behaviour changes" list is compared with what the diff shows; a change the list does not name is treated as unasked.

Then the lead appends to the task's `logbook.md` one entry with a line starting `Behaviour check:` that says what was read and what was reverted, e.g. `Behaviour check: 14 existing files read against HEAD; 2 unasked changes reverted (instant tick, second error toast); 1 question to the owner (new task completion)`. The plugin reminds the lead of this line with every message of the owner while agents' code edits are not yet checked.

## 5. What reaches the owner

Only after the check. The report says what was built, what was reverted as unasked, and the questions; never a change the owner did not ask for presented as a neutral finding.
