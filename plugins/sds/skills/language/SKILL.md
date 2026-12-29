---
name: language
description: Show or choose the SDS plugin's language on this machine - en (default), uk or ru - which sets the closing question of a presentation poll («What do we do?»), a finding's «Leave as is» button, the section names of a task presentation and the label of a review finding's task line. Use when the owner asks to change or check the plugin's language, or when /sds:init finds none chosen.
argument-hint: "[en|uk|ru]"
allowed-tools:
  - Bash(node "${CLAUDE_PLUGIN_ROOT}/scripts/sds.mjs" *)
---

# The plugin's language

Speak the owner's language and keep it short.

1. **Language given with the command:** `$ARGUMENTS`. If empty, run `node "${CLAUDE_PLUGIN_ROOT}/scripts/sds.mjs" language` and tell the owner in one line which language is in force and whether it was chosen; then ask one question with AskUserQuestion, "Which language should SDS use?", options English (en), Українська (uk), Русский (ru), the one matching the owner's messages first. Stop if the owner keeps the current one. In a project with SDS the plugin shows only polls in the SDS format: write the question text as a question of sds:task-presentation ("A question": the three sections, the question as the last line).

2. **Run:**

   ```
   node "${CLAUDE_PLUGIN_ROOT}/scripts/sds.mjs" language <en|uk|ru>
   ```

   On exit code 1, quote the one-line error and stop.

3. **Report** in one line with the terms the command printed. The hooks use the new words from the owner's next message; the closing question and «Leave as is» of every language are recognised whatever is chosen.
