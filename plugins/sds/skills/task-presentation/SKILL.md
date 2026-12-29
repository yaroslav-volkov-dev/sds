---
name: task-presentation
description: The owner's exact format for presenting a task ("презентуй задачу", "презентация задачи", "present the task"), a review finding or a bug, and a question with a real fork - each a poll - and what comes after. Use whenever the owner asks to present a task, a phase or the next item of a list, an audit or a set of cards, for every review finding or bug shown to the owner, and before a question to the owner that has several real options.
---

# Presenting a task

A poll (AskUserQuestion) is for a choice the owner makes, in three cases only: a finding (a review finding, a bug, any potential error); a task presentation, once the task is fully studied (pros and cons, pitfalls, tricky questions and what it can touch in a non-obvious way are known); a question with a real fork, at any stage. Everything else is plain text: an answer to the owner's question, a report, an estimate, a yes-or-no question; never a poll to take a task or to start work. A presentation is never text: text with a presentation is hidden from the owner and sent back. The plugin reads the poll and shows the owner its own clean version; a poll it cannot read is not shown, and you get a note why.

The question text is plain text: no Markdown (no `**`, `#`, backticks), no lists, no tables. A title, then three sections; each heading on its own line, then one paragraph of connected text (one or two sentences).

**Language.** The section names, the closing line and the «Leave as is» button are in the plugin's language (`/sds:language`; the poll rule given with every message of the owner names the exact words). The text of the sections is in the same language.

| Plugin language | Section names | Closing line of a task and a finding | A finding's last button |
|---|---|---|---|
| en (default) | The problem / Consequences (What it gives) / How to do it | What do we do? | Leave as is |
| uk | Проблема / Наслідки (Що дає) / Як зробити | Що робимо? | Залишити як є |
| ru | Проблема / Последствия (Что даёт) / Как сделать | Что делаем? | Оставить как есть |

## A task

```
3/8 — Copying only one's own broker

The problem
The «Copy» button on the «Brokers» page copies any broker's trades, because the server does not check who owns the broker.

Consequences
Any user can copy another person's broker and see their closed positions.

How to do it
I recommend checking the owner on the server before copying. Simpler is to hide the button, but a request sent around the app still goes through.

What do we do?
```

Options: the ways from «How to do it», the recommended first, each with a description of what exactly is done. A task with one obvious way is not presented: say it in one or two lines of text. Several tasks: one poll after another, never all in one answer.

## A review finding or a bug

The same, with the line «Task: …» right under the title and «What do we do?» as the last line. The «Task:» line says what the task was and what the review checked, so the owner knows what this is about without remembering anything.

```
2/4 — A person with the gender «Other» is called a woman

Task: the «Basic metabolism» window now shows the person's own calculation; the review checked that change.

The problem
We brought it in: the window now shows the person's own data, and for the gender «Other» the server uses the women's formula and writes «Gender: woman».

Consequences
A person who chose «Other» in the profile sees the app call them a woman every time the window opens; the numbers themselves are right.

How to do it
I recommend writing «Gender: other (calculated with the women's formula)» for such people. The others see no change.

What do we do?
```

Options: the solutions, the recommended first, each with a description of what exactly changes on screen, and «Leave as is» last (Claude Code takes no poll with one option); the plugin keeps it last in its own words.

## A question with a fork

A question that needs the owner's answer and has really different options (during research, while clarifying a task, during the work or a review, a setup step): the three sections without a title, the last line the question itself; options with descriptions, the recommended first. One decision per poll. No fork, no poll: a yes-or-no question is a line of text, and a bug you made and found yourself, plainly a bug, is fixed without asking.

```
The problem
The plugin does not know in which language to write its questions and the section names.

Consequences
Until a language is chosen, polls and section names are in English.

How to do it
I recommend Russian, the language of your messages.

Which language should SDS use?
```

## Every sentence

- Clear to a programmer who has not seen this code or this screen: an interface element by its label, the screen it is on and what it does; an internal name (function, endpoint, role, tool) replaced by what the person sees, or explained in a phrase next to it ("Clear without the agent's context", the SDS rule given with every message of the owner).
- Too long: the full composition, figures of limits and prices, how the mechanism works, two sentences per option. Too short: a stub like "There are no exchange rates in the product yet".
- The title is the position in the list and the task's name, never a tracker id.
- Not in a presentation: what is in and out of scope, the estimate, questions, requests for a branch or a stack, files and lines. Details only when the owner asks about them.
- Before sending, reread every sentence: is it needed to decide? If not, remove it.

## After the presentation

The owner picks the way → the estimate in text (size, risk, time, and the Workflow price when a review is due; sds:rules, "Size and risk") → the work, when the owner says to do it; an estimate Small · Safe goes on at once. No poll asks to take the task or to start.

A task the owner describes himself is not presented: the agent analyses it and proposes a solution, the recommended option first; the rest goes the same way.
