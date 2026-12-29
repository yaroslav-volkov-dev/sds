---
name: migrate
description: Move this project's legacy SDS from inside the repository (.claude/sds/) to the global SDS folder and link the project. Runs only when the owner calls /sds:migrate.
disable-model-invocation: true
argument-hint: "[key]"
allowed-tools:
  - Bash(node "${CLAUDE_PLUGIN_ROOT}/scripts/sds.mjs" *)
---

# Move the SDS out of the repository

The owner ran `/sds:migrate`. Speak the owner's language and keep it short.

1. **Check.** Run:

   ```
   node "${CLAUDE_PLUGIN_ROOT}/scripts/sds.mjs" status --json
   ```

   - SDS is not set up on this machine: tell the owner to run `/sds:init` first, and stop.
   - No `.claude/sds/` in this repository: say there is nothing to move, and stop.

2. **Is the folder committed?** Run `git ls-files .claude/sds` in the repository root. Any output means git tracks it: after the move, `git status` will show those files as deleted, and whether to commit that is the owner's call. Say so in the confirmation.

3. **Pick the key:** the one given with the command (`$ARGUMENTS`), else a key this project is already known by, else the repository name in lowercase kebab-case. An existing key works only if its SDS folder is empty or absent; otherwise the script refuses, so propose another.

4. **Confirm with one AskUserQuestion:** what moves (the folder and its file count), where to (`~/.claude/sds/<key>/`), and that the folder leaves the repository only after every file is verified. Options: the proposed key first, then "Cancel"; the owner may type another key into "Other". In a project with SDS the plugin shows only polls in the SDS format: write the question text as a question of sds:task-presentation ("A question": the three sections, the question as the last line).

5. **Move.** Run:

   ```
   node "${CLAUDE_PLUGIN_ROOT}/scripts/sds.mjs" migrate --key <key>
   ```

6. **Report** in two to four lines: where the SDS is now, how many files were copied and verified, that the folder is gone from the repository, the memory link. On exit code 1, quote the error, run `status --json` and say where things stand; the script removes the repository folder only after a verified copy.

7. A `.claude/sds/` line in `.git/info/exclude` or `.gitignore` is no longer needed: mention it, do not edit it.

From the next session the SDS context arrives on its own. In this session, load the `sds:rules` skill before writing any SDS file.
