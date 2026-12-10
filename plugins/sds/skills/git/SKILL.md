---
name: git
description: The owner's git rules for any repository - checks before changing repository state, commit and branch format with the task's ticket prefix taken from SDS (Trello card id, Jira key or none), pulling with a merge and never a rebase, first push, pull and merge requests. Use before any git command that changes a repository (commit, push, pull, merge, branch, stash, tag…), before writing a commit message or a branch name, and when a push is rejected.
---

# Git

Permission comes from the owner's rules: every operation that changes a repository only on the owner's explicit word in the current message, and only the operation named. This skill is how to do it.

## Before changing anything
- `git status`, `git stash list`, `git branch --show-current`. Unexpected changes or untracked files: stop and ask, they may be someone's unsaved work.
- Only your own working folder: nothing that changes state in another repository or worktree.
- Secrets, keys and `.env*` files never go into a commit.

## Commit
- In English, conventional commits: `<type>[<ticket>]: <what was done>`; type is `feat`, `fix`, `refactor`, `chore`, `docs`, `test` or `perf`.
- The ticket depends on the project, looked up in this order:
  1. the project's own rule: the git section of its SDS `client.md`, or its `CLAUDE.md`; it wins over everything below;
  2. the task's tracker, from `tracker.md` of its feature in SDS: Trello, the card id from the link `trello.com/c/<id>` (`feat[MvCfL6lS]: resend a closed expert request`); Jira, the issue key (`fix[ARCP-2291]: …`);
  3. no tracker (the owner's own projects): no brackets, `feat: …`.

  Ticket unknown: ask, never make one up.
- A few meaningful commits per piece of work, not one per small step.

## Branch
- `feature/<ticket>-<short-name>`, `fix/<ticket>-<short-name>`; without a tracker, `feature/<short-name>`.
- Which branch to start from and where the pull request goes: the project's `client.md` (for example, from `dev` and into `dev`, never `main`).
- The first push of a new branch: `git push --set-upstream origin <branch>`.

## The remote branch moved ahead
- **Never rebase**, `git pull --rebase` included. Only a merge: `git pull` or `git merge origin/<branch>`, an operation of its own that needs the owner's permission too.
- A merge conflict: stop and show the owner the files and what clashes; do not resolve it alone.
- Never rewrite pushed history: no `--amend` of a pushed commit, no `push --force` without the owner's direct order.

## Pull and merge requests
- GitLab: the owner's `gitlab-mr` skill when it is installed; GitHub: `gh pr create`.
- Title and description in English; the description follows the project's rule (for example, only "what changed" and "how it was checked").

## After
- `git status` is clean, temporary artefacts removed.
