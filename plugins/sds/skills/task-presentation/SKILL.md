---
name: task-presentation
description: The owner's exact format for presenting a task ("презентуй задачу", "презентация задачи", "present the task") and the order of work after it. Use whenever the owner asks to present a task, a phase or the next item of a list, an audit or a set of cards, one by one, and for every review finding shown to the owner.
---

# Presenting a task

A title and three sections; each section is one paragraph of connected text (one or two sentences). No lists, no bullets, no tables, nothing else.

**Language.** The section names and the questions «Take it?» and «Start?» are written in the plugin's language (`/sds:language`; the order-of-work rule given with every message of the owner names the exact words). The text of the sections is in the same language.

| Plugin language | Section names | Questions | The owner's words |
|---|---|---|---|
| en (default) | The problem / Consequences (What it gives) / How to do it | Take it? / Start? | take it / start |
| uk | Проблема / Наслідки (Що дає) / Як зробити | Беремо? / Починати? | беремо / починай |
| ru | Проблема / Последствия (Что даёт) / Как сделать | Берём? / Начинать? | берём / начинай |

The plugin recognises the owner's words in all three languages, whatever is chosen. The example below is in English.

```
**3/8 — Copying only one's own broker**

**The problem**
What is wrong and why it is possible at all.

**Consequences** (a bug, a review finding) / **What it gives** (a feature)
What happens in practice: who, how, with what consequences.

**How to do it**
The options as text, one sentence each, the recommended one first: "I recommend … . Simpler is …, but then … . A narrower option is … ."
```

- The title is the position in the list and the task's name, never a tracker id.
- Every sentence is clear to a programmer who has not seen this code or this screen: interface parts and internal names as in "Clear without the agent's context" (the SDS rule given with every message of the owner).
- Too long: the full composition, figures of limits and prices, how the mechanism works, two sentences per option. Too short: a stub like "There are no exchange rates in the product yet".
- Not in a presentation: what is in and out of scope, the estimate, questions, requests for a branch or a stack, files and lines. Details only when the owner asks about them.
- Before sending, reread every sentence: is it needed to decide whether to take the task? If not, remove it.
- A review finding is presented the same way, as the text of a question with options (sds:review, "Going through the findings"): that choice is the one question allowed, the agent's own questions still come only after "take it". The question after a task presentation is «Take it?», in plain text, in the plugin's language.

## After the presentation

The owner says "take it" (or names one of several presented tasks: "let's start with the first", "take Binance") → the agent's questions, one decision per question, the recommended option first → the estimate (size, risk, time, and the Workflow price when a review is due; sds:rules, "Size and risk") → a separate "start" (the agent asks «Start?» in plain text if needed) → the work, as its size says.

A task the owner describes himself is not presented: the agent analyses it and proposes a solution, the recommended option first; the rest goes the same way.
