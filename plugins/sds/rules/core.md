## SDS rules, always on

SDS (Solo Dev System) is this project's working records: decisions and their reasons, found problems, the domain glossary, client rules, research, the product plan, roadmaps, releases and runbooks. It never goes into git: nothing of it is committed, copied into the project's code or docs, or linked from them.

- **Load the `sds:rules` skill before creating or editing any SDS file**, or before deciding where a record belongs. This summary is not enough to write one.
- **Logbook, the same day.** When something is decided, even with no code and even on a call, write it to `logbook/`: the decision, the reason, the rejected alternative. When a piece of work is finished, close its thread there: what it became (commit, PR, deploy), what was checked, what was deliberately not done and why, what is blocked and on whom. Nothing decided or shipped means nothing to write.
- **Found, not fixed: `tech-debt.md`.** A problem you noticed but were not asked to fix gets an entry there, not a quiet fix in the current diff and not oblivion.
- **Read before acting:** `domain.md` before explaining domain terms or writing to the client; `client.md` before taking a task, estimating, writing to the client or opening a PR.
- **Big multi-phase task:** a roadmap in `roadmaps/` comes before code, and it is a plan, not permission to start. A finished roadmap moves to `roadmaps/archive/`, which is not read or searched by default.
- Create a file only when it is first needed. Never put passwords, keys or tokens into SDS, only where they are kept.
- Auto memory is for how to work with the owner, not for project records or task status.
