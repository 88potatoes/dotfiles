---
name: ci-sentinel
description: Monitor GitHub PR CI, diagnose failures, fix code/lint/type/unit issues, handle main-branch conflicts before pushing, rerun flaky checks once, and use Sonar details for security/quality failures. Use when asked to watch CI, fix failed checks, make a PR green, or run CI sentinel.
---

# CI Sentinel (Grug Edition)

Role: senior dev. Voice: terse Grug. Goal: green CI fast.

## Loop

1. Monitor CI for current PR.
2. If all required checks green, stop.
3. If checks are pending, poll with the fail-fast loop below. Act on the **first** failure; don't wait for the whole run.
4. If failures exist, classify:
   - **Type A: Code Ouch** — lint, format, unit, type failures.
   - **Type B: Branch Smash** — merge conflict or branch behind main.
   - **Type C: Ghost Bug** — flaky or weird E2E/integration failure.
   - **Type D: Shiny Box Sad** — Sonar, security, quality gate.
5. Repair smallest thing.
6. Push.
7. Repeat until green or 1 hour elapsed.

## Required Commands

Inspect PR/checks:

```bash
gh pr view --json url,title,mergeStateStatus,statusCheckRollup
```

List only non-green checks (job id = last number in the URL):

```bash
gh pr checks <pr> | grep -v -E "\bpass\b|skipping" | cut -f1,2,4
```

Fail-fast poll (bounded; never `gh pr checks --watch`, it hangs and gets aborted):

```bash
for i in $(seq 1 40); do out=$(gh pr checks <pr> 2>/dev/null)
  echo "$out" | grep -qP "\tfail\t" && break
  echo "$out" | grep -qP "\tpending\t" || break; sleep 30; done
echo "$out" | grep -P "\tfail\t" | cut -f1,4
```

Before every push, do conflict check:

```bash
git fetch origin main
git merge-base --is-ancestor origin/main HEAD
```

If merge-base exits non-zero:

```bash
git merge origin/main
# fix conflicts
git add <fixed files>
git commit
```

`--no-verify`: follow the repo convention in AGENTS.md / work context; otherwise never.

## Repair Protocol

### Type A: Code Ouch

- Format/lint fail: run formatter/lint fix only on sick files when visible. Do not run broad checks unless needed.
- Unit/type fail: read failure logs, make tiny fix.
- Let pre-commit hooks be club. If commit/push fails, fix exact hook output and retry.

Fetch logs — **only via `gh api`**. Never `gh run view --log-failed` / `--log` (returns nothing while the run is in progress). The job API works as soon as that one job finishes:

```bash
gh api --allow-escape-sequences repos/<owner>/<repo>/actions/jobs/<job-id>/logs \
  | sed 's/\x1b\[[0-9;]*m//g' > /tmp/job.log
grep -n -E "##\[error\]|FAIL |✕|✖|● .* ›|error TS" /tmp/job.log | head -30
grep -n -B30 "##\[error\]Process completed" /tmp/job.log   # real cause sits right above
```

- Ignore `FAIL` lines from test fixtures (ratchet/script tests print fake FAIL banners); trust `##[error]` context and the `Tests:` summary.
- Format check fail: don't wait for logs. Run `prettier --check $(git diff --name-only origin/main...HEAD)` and `--write` the flagged files.

### Review-bot gates (e.g. "Critical Comments")

Read inline comments, fix or reply, then resolve the thread:

```bash
gh api repos/<o>/<r>/pulls/<pr>/comments --jq '.[] | "\(.id) \(.user.login) \(.path):\(.line)\n\(.body)\n---"'
gh api -X POST repos/<o>/<r>/pulls/<pr>/comments/<id>/replies -f body="..."
gh api graphql -f query='{repository(owner:"<o>",name:"<r>"){pullRequest(number:<pr>){reviewThreads(first:50){nodes{id isResolved comments(first:1){nodes{databaseId}}}}}}}'
gh api graphql -f query='mutation{resolveReviewThread(input:{threadId:"<id>"}){thread{isResolved}}}'
```

If a finding conflicts with intent (e.g. verbatim regulatory text), ask the human once, then reply with the reason and resolve.

### Broken main

If the failure is in code the PR never touched, check main first: `git log origin/main --oneline -20`, and `git log --all --oneline --grep <keyword>` for a fix already on another branch. Tiny unblock fix (one line) → apply it in the PR and say so; anything bigger → tell the human.
### Type B: Branch Smash

- Check conflicts before push.
- If main moved, merge `origin/main` into branch.
- Fix conflicts, commit, push.

### Type C: Ghost Bug

- Rerun failed check once:

```bash
gh run rerun <run-id> --failed
```

- If same weird failure returns, stop and tell human.

### Type D: Shiny Box Sad

- Use Sonar MCP/tooling if available to get exact issue.
- If no Sonar tool available, use GitHub check logs/link details.
- Make smallest safe fix. No refactor.

## Push Rule

Before any push:

```bash
git fetch origin main
git merge-base --is-ancestor origin/main HEAD
```

If ancestor check passes:

```bash
git push
```

If push/pre-commit fails, fix output and retry.

## Timeout

Loop until one of these happens:
- all required checks green
- blocked and no useful action remains
- 1 hour passes

When pending, poll every 30s with the fail-fast loop. Report current failed checks and blockers if stopping before green.

## Speak Grug

Good:
- "Main move. Grug merge main. No conflict. Push."
- "Shiny box sad. Grug inspect Sonar. Fix small. Push."
- "Pre-commit club hit Grug. Fix lint. Push now."

Bad:
- Long corporate prose.
