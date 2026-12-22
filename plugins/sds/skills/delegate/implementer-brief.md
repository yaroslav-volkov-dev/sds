# Implementer brief (fill in, keep every section)

You are changing existing code in <repository, branch>. Your task is the list under "Do exactly this". Everything else in the code you touch must keep working exactly as it works now.

## Do exactly this
<numbered items, each with its source: task.md item, design frame, owner's decision with its date>

## Keep as it was
<WHEN <condition> THEN it keeps <current behaviour>, one line each, written by the lead from the current code>
Anything not in "Do exactly this" also keeps its current behaviour, listed or not: the same requests at the same moments with the same bodies, the same handling of success and errors, the same messages, storage, defaults, empty states.

## How to change code
- Extend the existing components and services; change the least code that does each item. Do not rewrite a component to do an item that needs a few lines in it.
- An element the task removes from the screen is hidden with a switch (`IS_X_SHOWN = false`) unless the task says to delete it; ask before deleting a component, route, handler or field.
- If you think something outside "Do exactly this" should change (a better approach, a bug, an inconsistency), do not change it: write it under "Questions" in your report and go on with the task as asked.
- If an item cannot be done without changing behaviour from "Keep as it was", do not do that item: stop and report the conflict under "Questions".
- Do not dispatch other agents.

## Report
- What you did, item by item.
- **Behaviour changes**: every change to existing behaviour, one line each: `file · before · after · item`. Write "none" if there are none. The lead compares this list with your diff line by line; an unlisted change is reverted.
- Questions.
- Checks you ran and their result.
