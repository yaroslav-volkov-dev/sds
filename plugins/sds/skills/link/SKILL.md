---
name: link
description: Link the current project folder to its SDS (Solo Dev System) project, create a new SDS project for it, or mark it as having no SDS. Use when the SDS session context says this project is not recognised, or when the owner asks to link or set up SDS for this folder.
argument-hint: "[key]"
allowed-tools:
  - Bash(node "${CLAUDE_PLUGIN_ROOT}/scripts/sds.mjs" *)
---

# Link this project to its SDS

Speak the owner's language and keep it short.

1. **Check.** Run:

   ```
   node "${CLAUDE_PLUGIN_ROOT}/scripts/sds.mjs" status --json
   ```

   - SDS is not set up on this machine: tell the owner to run `/sds:init` first, and stop.
   - An SDS inside this repository (`.claude/sds/`): that is this project's SDS; mention `/sds:migrate` to move it out, and stop.
   - Already linked: say to which key, and stop.
   - Otherwise note the existing keys, the candidates if there are any, and why the project was not recognised (no commits, shallow clone, unknown first commit, no git). A project marked "no SDS" earlier is linked the same way.

2. **Key given with the command:** `$ARGUMENTS`. If it is an existing key, go to step 4 with it.

3. **Ask one question** with the AskUserQuestion tool, before any other work: "Which SDS project does this folder belong to?", with the reason it was not recognised in the question text. Options:
   - the existing keys, or only the candidates when there are any;
   - **New project**;
   - **No SDS here**.

   AskUserQuestion takes at most four options and adds a free-text "Other" itself. When the keys do not fit, offer the two most likely (candidates, or keys resembling the folder or repository name) and list the rest in the question text so the owner can type one.

   For **New project**, or a typed key that does not exist, ask for the key with one more AskUserQuestion: a key suggested from the repository or folder name first; the owner may type another. A key is lowercase kebab-case, 1 to 64 characters of `a-z`, `0-9` and `-`, with no dash at either end.

4. **Run exactly one:**
   - existing project: `node "${CLAUDE_PLUGIN_ROOT}/scripts/sds.mjs" link <key>`
   - new project: `node "${CLAUDE_PLUGIN_ROOT}/scripts/sds.mjs" link --new <key>`
   - no SDS: `node "${CLAUDE_PLUGIN_ROOT}/scripts/sds.mjs" ignore`

   On exit code 1, quote the one-line error and stop.

5. **Report** in one to three lines: the key, the SDS path, what happened to the memory. If memory files were set aside in `_merge-<date>/`, merge each into the memory file of the same name, update `MEMORY.md`, delete that folder, and say so. For "No SDS here": SDS stays silent in this folder from now on.

6. **Several repositories in the project** (an existing key that already has other repositories, or the owner says so): ask with AskUserQuestion what this repository is ("mobile app", "backend", ...) and run `node "${CLAUDE_PLUGIN_ROOT}/scripts/sds.mjs" role "<role>"`. In a project with SDS the plugin shows only polls in the SDS format: write the question text as a question of sds:task-presentation ("A question": the three sections, the question as the last line).

7. **A new project with existing code** (`link --new` in a repository that already has history): its SDS needs the feature map before the first task is filed. Load the `sds:rules` skill and offer the owner to build the map now ("The map comes first" there); build it on the owner's word, not on your own.

The SDS context for this project arrives with the next session. Until then, load the `sds:rules` skill before writing any SDS file.
