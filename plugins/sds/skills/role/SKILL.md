---
name: role
description: Record what this repository is in its SDS (Solo Dev System) project - "mobile app", "backend", "web cabinet" - so sessions in the project's other repositories see where it lives. Use when the owner names a repository's role, when the SDS session context says this repository has no role yet, or when a project gets another repository.
argument-hint: "[role]"
allowed-tools:
  - Bash(node "${CLAUDE_PLUGIN_ROOT}/scripts/sds.mjs" *)
---

# Give this repository a role in its SDS project

Speak the owner's language and keep it short.

1. **Role given with the command:** `$ARGUMENTS`. If empty, ask one question with AskUserQuestion: "What is this repository in the project?", suggesting two or three roles from the repository name and its code (for example "mobile app", "backend", "web cabinet"); the owner may type another.

2. **Run:**

   ```
   node "${CLAUDE_PLUGIN_ROOT}/scripts/sds.mjs" role "<role>"
   ```

   On exit code 1, quote the one-line error and stop. "Not linked" means `/sds:link` comes first.

3. **Report** in one line. Sessions in every repository of the project list it from the next session on; its path updates by itself after a move.
