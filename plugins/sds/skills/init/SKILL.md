---
name: init
description: Set up SDS on this machine - create the project registry and import an older SDS index (INDEX.md). Safe to run again.
disable-model-invocation: true
allowed-tools:
  - Bash(node "${CLAUDE_PLUGIN_ROOT}/scripts/sds.mjs" *)
---

# Set up SDS on this machine

The owner ran `/sds:init`. Speak the owner's language, keep every report to a few lines, never show raw JSON.

1. **Look first.** Run:

   ```
   node "${CLAUDE_PLUGIN_ROOT}/scripts/sds.mjs" status --json
   ```

   Tell the owner in two to four lines what is already here, only the items that apply:
   - SDS is already set up on this machine (running init again changes nothing that is set up), or not yet;
   - an older SDS index, `INDEX.md`: its projects will be imported, the file renamed `INDEX.v1.md`, the SDS folders left where they are;
   - an SDS inside this repository (`.claude/sds/`): init leaves it in place, `/sds:migrate` moves it when the owner wants;
   - auto memory this project already has: it moves into the project's SDS memory once the project is linked, nothing is overwritten.

2. **Set up.** Run:

   ```
   node "${CLAUDE_PLUGIN_ROOT}/scripts/sds.mjs" init --json
   ```

   On exit code 1, quote the one-line error and stop.

3. **Report** in a few lines: the keys imported and how many repositories each has, the rows it could not read (quote each and say why), whether `INDEX.md` was renamed. Nothing to import: say SDS is ready and projects are added one at a time, each when it is first opened.

4. **Language.** Run `node "${CLAUDE_PLUGIN_ROOT}/scripts/sds.mjs" language`. If it says "not chosen yet", ask one question with AskUserQuestion: "Which language should SDS use?", options English (en), Українська (uk), Русский (ru), the one matching the owner's messages first; then run the same command with the chosen code. In a project with SDS the plugin shows only polls in the SDS format: write the question text as a question of sds:task-presentation ("A question": the three sections, the question as the last line). Already chosen: say nothing about it.

5. **This project.** Run `status --json` again (same command as in step 1) and finish with one line:
   - recognised: name the key and the SDS path; the SDS rules and the memory link arrive with the next session (or after `/clear`);
   - SDS inside the repository: remind about `/sds:migrate`, nothing else;
   - marked "no SDS": say so;
   - not recognised: load the `sds:link` skill and follow it.
