---
name: review
description: The owner's rules for any code review and for going through its findings - a review only reports, every finding comes with a ready solution and its own size and risk, findings are gone through with the owner one by one from Critical to Safe, then the approved ones are fixed. Use whenever the owner asks for a review ("ревью", "review", "перевір код", "проверь код"), after the work of a Large or Extra Large task or of any Critical task, and when going through review findings with the owner.
---

# Review

## A review only reports

A review is finding and reporting. Nothing found is fixed during the review, not even a Critical one-liner. Fixing starts only after the owner has answered on the findings, or on a separate explicit request ("fix it").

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

Look at types, error handling, naming, duplication, needless complexity and breaks of the project's code rules. The report follows the owner's rule of short answers: the main point first, then two or three sentences per finding; details when the owner asks about one.

## Going through the findings

1. Findings in order of risk: Critical first, then Sensitive, then Safe.
2. Each finding is its own question (AskUserQuestion). The question text is the whole finding in the format of sds:task-presentation: the title "N/M — name", then "The problem", "Consequences" and "How to do it", ending with "What do we do?"; clear without the agent's context (the SDS rule given with every message of the owner). The options are really different solutions, at least "fix" and "leave as is", the recommended one first, each with a description of what exactly changes. The next question only after the previous one is answered. An answer applies to exactly that finding.
3. The owner answers all findings first. Then the agent fixes every approved one, with several agents in parallel where the fixes are independent.
4. After the fixes: lint and build, if the project has them.
5. The result goes to the task's `logbook.md` in one line, with the findings left as they are and why: `Review: 2 Critical, 3 Safe fixed; 1 Sensitive · Large moved to task 04; 1 Safe left (the owner: not worth it)`.

This applies to a review of the agent's own work, of someone else's code, and to a multi-agent review alike.

In an Extra Large task without stops, Critical findings are gone through right after the phase that found them; Sensitive and Safe ones are collected and gone through together at the end (sds:roadmap).
