---
name: task-presentation
description: The owner's exact format for presenting a task ("презентуй задачу", "презентация задачи", "present the task") and for every question to the owner, and the order of work after it. Use whenever the owner asks to present a task, a phase or the next item of a list, an audit or a set of cards, for every review finding shown to the owner, and before any question to the owner.
---

# Presenting a task

A presentation is a poll (AskUserQuestion), never text: text with a presentation or a question mark is hidden from the owner and sent back. The plugin reads the poll and shows the owner its own clean version; a poll it cannot read is not shown, and you get a note why.

The question text is plain text: no Markdown (no `**`, `#`, backticks), no lists, no tables. A title, then three sections; each heading on its own line, then one paragraph of connected text (one or two sentences).

**Language.** The section names, the closing lines and the buttons are in the plugin's language (`/sds:language`; the order-of-work rule given with every message of the owner names the exact words). The text of the sections is in the same language.

| Plugin language | Section names | Closing line of a task / a finding | Buttons |
|---|---|---|---|
| en (default) | The problem / Consequences (What it gives) / How to do it | Take it? / What do we do? | Take it · Skip it; Start · Don't start; Leave as is |
| uk | Проблема / Наслідки (Що дає) / Як зробити | Беремо? / Що робимо? | Беремо · Не беремо; Починати · Не починати; Залишити як є |
| ru | Проблема / Последствия (Что даёт) / Как сделать | Берём? / Что делаем? | Берём · Не берём; Начинать · Не начинать; Оставить как есть |

## A task

```
3/8 — Copying only one's own broker

The problem
The «Copy» button on the «Brokers» page copies any broker's trades, because the server does not check who owns the broker.

Consequences
Any user can copy another person's broker and see their closed positions.

How to do it
I recommend checking the owner on the server before copying. Simpler is to hide the button, but a request sent around the app still goes through.

Take it?
```

Give a task poll any two options (Claude Code takes no poll with fewer): the plugin puts «Take it» / «Skip it». Several tasks: one poll after another, never all in one answer.

## A review finding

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

## A question

Any other question to the owner (about a taken task, a choice, a setup step): the three sections without a title, the last line the question itself; options with descriptions, the recommended first. One decision per poll.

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

The owner presses «Take it» → your questions, one poll each → the estimate in text (size, risk, time, and the Workflow price when a review is due; sds:rules, "Size and risk") → the start poll: one line «Start?» and any two options, the plugin puts «Start» / «Don't start»; an estimate Small · Safe needs no start poll → the work, as its size says. Words the owner types move nothing: if he writes "go" or "start" in text, ask the start poll.

A task the owner describes himself is not presented: the agent analyses it and proposes a solution, the recommended option first; the rest goes the same way.
