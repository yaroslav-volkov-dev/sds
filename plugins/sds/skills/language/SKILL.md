---
name: language
description: Show or choose the SDS plugin's language on this machine - en (default), uk or ru - which sets the words of the order of work («take it», «start»), the questions «Take it?» and «Start?», and the section names of a task presentation. Use when the owner asks to change or check the plugin's language, or when /sds:init finds none chosen.
argument-hint: "[en|uk|ru]"
allowed-tools:
  - Bash(node "${CLAUDE_PLUGIN_ROOT}/scripts/sds.mjs" *)
---

# The plugin's language

Speak the owner's language and keep it short.

1. **Language given with the command:** `$ARGUMENTS`. If empty, run `node "${CLAUDE_PLUGIN_ROOT}/scripts/sds.mjs" language` and tell the owner in one line which language is in force and whether it was chosen; then ask one question with AskUserQuestion, "Which language should SDS use?", options English (en), Українська (uk), Русский (ru), the one matching the owner's messages first. Stop if the owner keeps the current one.

2. **Run:**

   ```
   node "${CLAUDE_PLUGIN_ROOT}/scripts/sds.mjs" language <en|uk|ru>
   ```

   On exit code 1, quote the one-line error and stop.

3. **Report** in one line with the terms the command printed. The hooks use the new words from the owner's next message; the owner's own words are recognised in all three languages whatever is chosen.
