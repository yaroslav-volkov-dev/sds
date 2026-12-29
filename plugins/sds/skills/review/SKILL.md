---
name: review
description: The owner's rules for checking code - two steps - the self-check, part of every work, in layers (task completeness, bugs, regressions in code and in behaviour against the old version, security, clean code) chosen by size and risk, whose plainly wrong findings the agent fixes without the owner; and the deep review through Workflow, only on the owner's word, which only reports and whose findings that need a decision are gone through with him one by one from Critical to Safe. Use after the work of any task (self-check), whenever the owner asks for a review ("ревью", "review", "перевір код", "проверь код"), and when going through review findings with the owner.
---

# Review

## Two steps: the self-check and the deep review

- **The self-check is part of the work** (sds:rules, "Checking comes in two steps"). It runs after the implementers, by the lead or by checker agents that did not write the code, in the layers below. Whatever it finds plainly wrong in our own work (a bug, a regression, an unfinished item of the task or the design, a broken project or owner's rule) is fixed without telling the owner and checked again. It never reaches the owner as a list of findings. Only what needs his decision does: behaviour that neither the task, the design nor his decisions define, a problem that is not ours, a fix outside the task; each as one question, the way "Going through the findings" says.
- **The deep review is a separate step, only on the owner's word**: he says "делай ревью", or the agent proposes it with its price and he agrees. Everything below about a review that only reports and findings gone through with the owner is about the deep review.

## A deep review only reports

A deep review is finding and reporting. Nothing found is fixed during it, not even a Critical one-liner. Fixing starts only after the owner has answered on the findings that need him, or on a separate explicit request ("fix it"). Plain bugs of our own work that it finds are listed in one line and fixed with the approved ones.

## A review is never folded into the writing

The agents that wrote the code do not check it, in either step, and nothing is fixed while checking: the check finishes first, then the fixes, then the check of the fixes.

## Layers

Both steps run in layers. Each layer has its own question and its own reviewer, so one does not crowd out another: a reviewer told to look at everything looks at the obvious.

**First, the machine checks**, run by the lead, not by reviewers: type check (tsc or the project's equivalent), lint, build, the tests the project has. Their failures are findings of their own; a reviewer is never asked to find what a compiler finds.

| Layer | The question | How |
|---|---|---|
| 1. Completeness | Is every item of the task, the design and the owner's decisions done, and done as asked? | Item by item against task.md, the design and the logbook; a missing or misunderstood item is a finding. |
| 2. Bugs | Does the new code do what it means to? | Logic, states, errors, races, data edge cases in the changed code and its callers. |
| 3a. Regressions in code | Did anything that worked before change without being asked? | Every changed existing file against the base version, side by side, with the table below. |
| 3b. Regressions in behaviour | Does the app still behave as before where nothing was asked? | The same scenarios run on the base build and on the new one (browser, emulator, API calls, network log); a difference that no item asks for is a finding. |
| 4. Security | Can it leak or break data, money or access? | Auth and access checks, input handling, secrets, personal data, what the server trusts from the client. |
| 5. Clean code | Is it built the way the project and the owner's code rules say? | Architecture and placement, duplication, existing patterns and helpers reused, typing (no any or casts), naming, dead code, comments the rules forbid. Not bugs. |

**Which layers in the self-check, by size and risk:**
- Small: lint and a read of the change.
- Medium: the lead's own check of layers 1, 2, 3a and 3b on the scenarios the change touches.
- Large and Extra Large: layers 1, 2, 3a, 3b and 5, each by its own checker agent; layer 4 when the risk is Sensitive or Critical, or the change touches access, payments, personal data or secrets.
- Critical at any size: all layers.

The deep review runs all layers through Workflow. The owner may ask for any layer on its own ("ревью на чистоту кода").

**Layer 3a's table is the answer, not a list of problems.** One row for every changed existing file and every kind of behaviour it touches (requests and their bodies, what happens after success and after an error, messages, refreshes, storage, defaults, empty states, hidden elements): `what · before (file:line in base) · after (file:line now) · changed? · which item asks for it, or UNASKED`. "No findings" without the full table is not accepted, and the review is run again. Every UNASKED row is a finding; its first line says "we changed this, before it was X".

**Layer 3b's scenarios** are written by the lead from the task's "Kept as it was" list (sds:delegate) and the touched screens: the action, what is expected, and the evidence (network log, screenshot for the lead, command output). Run on both builds; "done" only when the differences are the asked ones.

**Reviewer briefs** are built from `reviewer-brief.md` next to this skill. Reviewers get the task's records, the base and the diff, and never the implementers' reports or the plan's reasons ("this is safe because…"): such claims make reviewers miss problems. They report everything they find, without "only high severity" or "be conservative"; the lead sorts it.

**After the reviewers**, one more agent tries to refute each finding against the code (one agent per layer's findings, not per finding). What survives is merged into one list by risk. In the self-check the plainly wrong ones are fixed at once and only those that need the owner go to him; in the deep review the list is reported and gone through with the owner as below.

## What the owner has already decided is no finding

- **Reviewers get the decisions.** The brief of every reviewer, Workflow agents included, gives the paths of the SDS records of the task and its feature: `task.md`, `logbook.md`, `open-questions.md`, the research their logbooks link to, `tech-debt.md`. The reviewer reads them first and does not report what the owner has decided; only code that breaks a decision is a finding, with the decision and its date.
- **Checked before shown.** Before going through the findings, the agent searches SDS for the subject of each one. A finding already decided is not shown; the report names such findings in one line: `2 dropped: decided 2026-12-15, logbook of task 03`.

## A finding is a small task

Every finding gets the two estimates of a task (sds:rules, "Size and risk"):

- **Risk: how bad it is.** Critical: it costs money or data. Sensitive: it spreads but can be fixed. Safe: cosmetic, seen at once.
- **Size: how much work its fix takes.** A finding sized Small or Medium is fixed inside the current task. A finding sized Large or Extra Large becomes a task of its own, with its own folder.

Every finding comes with a ready solution:

- what exactly to do: a solution, not a direction ("wrap the call in try/catch and show a warning with the exception text");
- why this option, in one sentence; a rejected alternative with its reason;
- the size and risk;
- when it is best left alone, say so: "I suggest leaving it as is, because …".

The report follows the owner's rule of short answers: the main point first, then two or three sentences per finding; details when the owner asks about one.

## Going through the findings

1. Findings in order of risk: Critical first, then Sensitive, then Safe.
2. Each finding is its own poll (AskUserQuestion), never text: text with a finding or a question mark is hidden from the owner and sent back. The question text is the whole finding in the format of sds:task-presentation, "A review finding": the title "N/M — name", the line "Task: what the task is and what the review checked", then "The problem", "Consequences" and "How to do it", ending with "What do we do?"; plain text, clear without the agent's context. The options are really different solutions, the recommended one first, each with a description of what exactly changes, and "Leave as is" last. The next poll only after the previous one is answered. An answer applies to exactly that finding.
3. The owner answers all findings first. Then the agent fixes every approved one, with several agents in parallel where the fixes are independent.
4. After the fixes: lint and build, if the project has them.
5. The result goes to the task's `logbook.md` in one line, with the findings left as they are and why: `Review: 2 Critical, 3 Safe fixed; 1 Sensitive · Large moved to task 04; 1 Safe left (the owner: not worth it)`.

This applies to the deep review of the agent's own work, of someone else's code, and to a multi-agent review alike, and to the few self-check findings that need the owner.

Every finding shown to the owner starts "The problem" with its origin: "was like this before us" (git blame of the base), or "we brought it in: <what we changed that caused it>".

In an Extra Large task without stops, findings that need the owner and touch money, data or access are gone through right after the phase that found them; the others are collected and gone through together at the end (sds:roadmap).
