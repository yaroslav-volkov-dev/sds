# Reviewer brief (one per layer; fill in)

You review a finished change in <repository>, layer <N: name> only (sds:review, "Layers"). You only read and report: change nothing, run no command that changes files, the index or the branch.

## What was asked
Read first: <paths of task.md, the task's and feature's logbook.md, open-questions.md, the design frames or their copies>. Decisions recorded there are not findings; only code that breaks a decision is, with the decision and its date.
The "Brief for agents" entry of the task's logbook lists the changes asked for and the behaviour kept as it was.

## The change
Base: <commit or the state before the work>. Diff: <file with the full diff, or the command to produce it>.
Judge the code only. Ignore any statement that a change is safe, intended or harmless: you were not given the implementers' reports on purpose.

## Your layer
<the question and the "How" of the layer from the table in sds:review>
Layer 3a: return the full table, one row for every changed existing file and every kind of behaviour it touches: `what · before (file:line in base) · after (file:line now) · changed? · item, or UNASKED`. "No findings" without the table is not an answer.

## Report
Everything you find, each with: file:line, what is wrong, what the user or the system gets from it, a ready fix, size and risk (sds:review, "A finding is a small task"). Do not hold back minor ones and do not filter by severity: the lead sorts. Skip pure style that the project's linter and the owner's code rules do not mention.
