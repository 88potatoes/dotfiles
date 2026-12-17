# Global Coding Conventions

## Explanation Style

- Always follow the bro skill (`~/.pi/agent/skills/bro/SKILL.md`) when explaining anything — read it at the start of a session if not already loaded.

## Hunk Reviews

- I often review diffs in [Hunk](https://github.com/steipete/hunk), an interactive terminal diff viewer, alongside the agent session.
- At the start of a task (and whenever I mention Hunk, a review, or leave a comment in a diff), run `hunk session list --json` to find live Hunk sessions.
- If a live session matches the current repo, run `hunk skill path` to locate the hunk-review skill, read that SKILL.md, then check for my user notes with `hunk session comment list --repo <repo> --type user --json`.
- Treat my Hunk notes as questions or review feedback: answer them inline in the session (`comment add` / `comment apply`) and act on the code feedback.
- If Hunk is visibly open but commands say "No active Hunk sessions", the sandbox may be blocking localhost — retry with network access.

## Naming & Vocabulary

- **Introduce as few new words as possible into the codebase.** Prefer reusing existing domain vocabulary, verbs, and naming patterns already established in the codebase over inventing novel synonyms (e.g. reuse `answer`, `hasContent`, `content` instead of inventing 'prose', 'substantive').

## Context Updates

- When I say "remember", treat it as a request to add the information to the appropriate context in a meaningful way.
- When I say "harness", I may mean the Pi/context harness; update context when that is the meaningful interpretation.
- When I ask to add something to "context", decide whether it belongs in work context or global Pi context.
- Prefer work context (`~/.work-contexts/README.md`) for company-specific facts, repo aliases, private team conventions, PR templates, product-specific workflows, and Scribe-specific guidance.
- Use global Pi context (`~/.pi/agent/AGENTS.md` / `~/dotfiles/pi/.pi/agent/AGENTS.md`) only for company-agnostic personal coding preferences, Pi/dotfiles mechanics, or reusable OSS workflows.
- Only edit repo context when explicitly asked.

## Work Contexts

- `~/.work-contexts/README.md` contains private company/work-specific context. The work-context extension injects it into Pi context wrapped in `<work_context path="~/.work-contexts/README.md">`.
- `~/.work-contexts/skills/` contains work-specific skills. The work-context extension adds this skill path on startup/reload.
- Before editing `~/.work-contexts`, inspect git status and avoid mixing with pre-existing user changes.
- After editing files under `~/.work-contexts`, commit and push the work-context repo once at task completion.
- Use commit messages like `Update work context: <brief summary>`.

## Git

- When asked to "commit", interpret it as "stage all current repo changes, then commit" unless explicitly told otherwise.
- **Dotfiles**: For any changes in dotfiles (`~/dotfiles`), always commit and push directly without asking for confirmation.
- Before pushing code changes, run the relevant smoke test or validation command unless explicitly told to skip it.
- **Opening a PR**: whenever you open a PR, add its link to the Pi notes with the `notes` tool (e.g. `PR #123: <title> <url>`). The notes show just above the input box. For stacked PRs, prefix each note with the stack number and position (e.g. `Stack #456 (1/2) PR #123: <title> <url>`). Notes can't be edited in place: remove and re-add to change one.
- **Pruning notes**: when a PR in the notes is merged or closed, or a note is otherwise stale (superseded PR, torn-down preview), remove it with the `notes` tool (`list` then `remove`). Check note PRs with `gh pr view <n> --json state` when PR status comes up.
- **Failed CI job logs**: never use `gh run view --log-failed` / `--log`. Fetch logs directly with `gh api repos/<owner>/<repo>/actions/jobs/<job_id>/logs` (job id is the last number in the check URL).
- Never rebase. Always merge when bringing in changes from another branch.
- **"Make a new PR"**: create a fresh worktree first with `wt switch -c <branch>` from the repo root (branches off the default branch), then make all changes, commits, and the push inside that worktree. Leave the original checkout untouched. Bash calls don't keep `cd`, so use the worktree's absolute path (`wt list`) for every later command and file edit.
- **Parallel work / concurrent changes**: If files or git state change unexpectedly (modified, staged, committed, or deleted), assume it may be the user or another agent working in parallel; do not revert or clobber external changes.
- **Skip pre-commit hooks (`--no-verify`) on `scribe-fe-v2` frontend commits when local smoke has already passed** (formatting + lint + types + unit tests via `~/.work-contexts/skills/local-ci-smoke/scripts/`). Pre-commit is multi-minute on this repo; running it after a green smoke is wasted wall-clock. Outside the frontend, `--no-verify` still requires an explicit ask.


## Software Installs

- When I ask to install or download software, add it to the appropriate declarative configuration in `~/dotfiles` instead of installing it ad hoc.
- For Nix-managed software, update the Nix configuration only; never run a Nix rebuild or switch. I will rebuild manually.

- Espanso snippets: edit `nix-darwin/.config/nix-darwin/home/espanso/match/base.yml` (Nix-managed, applied on `just reload`), not `espanso/.config/espanso/match/base.yml`.

## Pi Extensions

- `~/.pi` is symlinked (via stow) to `~/dotfiles/pi/.pi`
- Write pi extensions to `~/dotfiles/pi/.pi/agent/extensions/`
- Do NOT write directly to `~/.pi/agent/extensions/`

## Bash Tool (timeouts)

- Every `bash` call gets a timeout. The `bash-timeout` extension sets a default of 5 min, bumps anything `<= 1s` up to that default, and hard-caps at 30 min.
- For known-slow ops (`pnpm install`, full `pnpm test`, `cargo build/test`, `pnpm e2e`, etc.), pass an explicit `timeout` (seconds) sized for the job. Don't rely on the default for those.
- If a command times out, narrow it (smaller surface, more flags) or raise the timeout explicitly — don't loop re-running it.
- Read, write, edit, and other non-bash tools have their own internal limits; no extension hook required.

## Subagents

- Default to using subagents for tasks. Delegate execution, investigation, and multi-step work to appropriate subagents rather than doing everything in the primary session.
- When I say "make a subagent", open it in Rex as a new pane next to this session (not Orca, cmux or a new Ghostty window): write the brief to a file in the worktree, then `rex split -b "$REX_BLOCK" --focus=false --interactive -- zsh -lc "cd <worktree> && pi --provider \"$PI_PROVIDER\" --model \"$PI_MODEL\" '<prompt pointing at the brief>'"`. Without `--provider`/`--model`, it can default to a provider whose key is invalid. Check it started with `rex capture -b <block>`.

## Testing

- When I ask you to test that a feature or flow "actually" works (e.g. "test that the upload is still fine"), verify it in a real browser with Playwright (drive the UI end to end), not just unit tests.
- Prefer table-driven tests (`it.each` / parametrized scenarios) over many standalone tests when cases share a shape.
- For table-driven tests with multiple related fields, prefer a frozen dataclass scenario object with named fields and readable scenario constructors over positional pytest parameter tuples. Use the dataclass field names to make each case self-documenting.

## TypeScript / JavaScript

- Do not run prettier/eslint after every small edit. Batch validation when useful, before handoff, or when explicitly requested.
- **Never use barrel files** (`index.ts` that only re-exports from other files). Import directly from the source module instead.
- Prefer object parameters for functions when it improves readability or future extensibility, including callbacks that may gain more fields later. Example: use `onSubmit({ optionId })` instead of `onSubmit(optionId)`.
- **Type checks: always use `tsgo` (TypeScript v7 native Go-based compiler)**, not `tsc`. `tsgo` is invoked as `tsgo --noEmit` (or any other tsc flag — it accepts the same CLI). It is dramatically faster than the JS tsc on large repos like scribe-fe-v2, so a full-repo check that would OOM/hang under plain `tsc` completes in seconds. If `tsgo` isn't on `$PATH`, install with `npm install -g @typescript/native-preview` (ships a `tsgo` binary).

## Comments

- Don't add explanatory comments when writing or editing code. Code should read on its own; add a comment only when the code genuinely cannot explain itself (a non-obvious invariant, a workaround with a ticket). Never add comments restating what the next line does, and don't leave pre-existing comments in just to pad a diff.
