---
name: prune-merged
description: Delete git worktrees and local branches that are already merged (including squash-merged PRs). Use when asked to clean up, prune, or delete merged worktrees/branches, or when /prune-merged is invoked.
---

# Prune Merged Worktrees and Branches

A branch counts as merged when either:

- it is an ancestor of `origin/<default>` (normal merge / fast-forward), or
- its GitHub PR (authored by me) is merged and the local tip equals or is behind the PR head (catches squash merges).

Always skipped: the default branch, the main worktree, the worktree you are standing in, dirty worktrees (unless `--force`), worktrees with no commits and no merged PR (likely freshly created), and branches with commits added after the PR merged.

## Workflow

1. Dry run from inside the repo (fetches + prunes remotes first):
   ```bash
   python3 ~/.pi/agent/skills/prune-merged/scripts/prune-merged.py [repo-path]
   ```
2. Show the user the "Would remove" and "Skipped" lists in short bullets. Ask to confirm unless they already said to just do it.
3. Apply:
   ```bash
   python3 ~/.pi/agent/skills/prune-merged/scripts/prune-merged.py [repo-path] --apply
   ```
4. Report counts and any failures. Never pass `--force` unless the user asks to drop dirty worktrees.

## Flags

- `--apply` — actually delete (default is dry run)
- `--force` — also remove worktrees with uncommitted changes
- `--limit N` — how many merged PRs to check (default 500)
- `--no-fetch` — skip `git fetch --prune`
