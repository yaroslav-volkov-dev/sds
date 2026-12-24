---
name: status
description: Show what the SDS plugin sees for the current project - whether SDS is set up on this machine, which SDS project this folder is linked to and how it was recognised, any legacy SDS, and the memory link. Use when the owner asks about SDS status or why a project is or is not recognised.
allowed-tools:
  - Bash(node "${CLAUDE_PLUGIN_ROOT}/scripts/sds.mjs" status *)
---

# SDS status

Run:

```
node "${CLAUDE_PLUGIN_ROOT}/scripts/sds.mjs" status --json
```

Explain it in plain words, in the owner's language, in three to six short lines. No raw JSON, no field names. Cover only what applies:

- the plugin's version (from `plugin.version`), so the owner can tell whether an update arrived;
- whether SDS is set up on this machine;
- this project: linked to which key and by what (the repository's first commit, its address, or the folder path); or why it was not recognised and which keys are candidates; or that the owner chose "no SDS" here;
- an SDS still inside the repository, or an older `INDEX.md` not imported yet;
- the memory: linked to the project's SDS memory, not linked yet, or skipped and why.

End with the one next step, if there is one: `/sds:init`, `/sds:link`, `/sds:migrate`, or merging memory files set aside in `_merge-<date>/`.
