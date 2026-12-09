#!/usr/bin/env python3
"""Delete worktrees and local branches that are merged. Dry run unless --apply."""

import argparse
import json
import os
import shutil
import subprocess
import sys


def run(args, cwd, check=True):
    result = subprocess.run(args, cwd=cwd, capture_output=True, text=True)
    if check and result.returncode != 0:
        raise RuntimeError(f"{' '.join(args)}\n{result.stderr.strip()}")
    return result


def git(repo, *args, check=True):
    return run(["git", *args], repo, check).stdout.strip()


def default_branch(repo):
    ref = git(repo, "symbolic-ref", "--short", "refs/remotes/origin/HEAD", check=False)
    return ref.split("/", 1)[1] if ref else "main"


def worktrees(repo):
    result, path = {}, None
    for line in git(repo, "worktree", "list", "--porcelain").splitlines():
        if line.startswith("worktree "):
            path = line.split(" ", 1)[1]
        elif line.startswith("branch refs/heads/"):
            result[line.removeprefix("branch refs/heads/")] = path
    return result


def local_branches(repo):
    out = git(repo, "for-each-ref", "--format=%(refname:short) %(objectname)", "refs/heads")
    return dict(line.split(" ", 1) for line in out.splitlines() if line)


def ancestor_merged(repo, base):
    out = git(repo, "branch", "--format=%(refname:short)", "--merged", f"origin/{base}")
    return set(out.splitlines())


def merged_prs(repo, limit):
    if not shutil.which("gh"):
        return {}
    result = run(
        ["gh", "pr", "list", "--state", "merged", "--author", "@me", "--limit", str(limit),
         "--json", "headRefName,headRefOid,number,url"],
        repo, check=False,
    )
    if result.returncode != 0:
        print(f"warn: gh pr list failed, using git ancestry only\n{result.stderr.strip()}", file=sys.stderr)
        return {}
    prs = {}
    for pr in json.loads(result.stdout):
        prs.setdefault(pr["headRefName"], pr)
    return prs


def is_ancestor(repo, sha, of):
    return run(["git", "merge-base", "--is-ancestor", sha, of], repo, check=False).returncode == 0


def is_dirty(path):
    return bool(git(path, "status", "--porcelain", check=False))


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("repo", nargs="?", default=os.getcwd())
    parser.add_argument("--apply", action="store_true", help="actually delete")
    parser.add_argument("--force", action="store_true", help="also remove dirty worktrees")
    parser.add_argument("--limit", type=int, default=500, help="merged PRs to check")
    parser.add_argument("--no-fetch", action="store_true")
    args = parser.parse_args()

    repo = git(args.repo, "rev-parse", "--show-toplevel")
    main_wt = git(repo, "worktree", "list", "--porcelain").splitlines()[0].split(" ", 1)[1]
    cwd = os.path.realpath(os.getcwd())

    if not args.no_fetch:
        git(main_wt, "fetch", "--prune", "origin", check=False)
    git(main_wt, "worktree", "prune")

    base = default_branch(main_wt)
    wts = worktrees(main_wt)
    branches = local_branches(main_wt)
    merged = ancestor_merged(main_wt, base)
    prs = merged_prs(main_wt, args.limit)

    remove, skip = [], []
    for branch, sha in sorted(branches.items()):
        if branch == base:
            continue
        path = wts.get(branch)
        reason = None
        if branch in merged and path and branch not in prs:
            skip.append((branch, path, "worktree has no commits and no merged PR (maybe new)"))
            continue
        if branch in merged:
            reason = f"merged into origin/{base}"
        elif branch in prs:
            pr = prs[branch]
            if sha == pr["headRefOid"] or is_ancestor(main_wt, sha, pr["headRefOid"]):
                reason = f"PR #{pr['number']} merged"
            else:
                skip.append((branch, path, f"PR #{pr['number']} merged but branch has newer commits"))
                continue
        if not reason:
            continue
        if path and os.path.realpath(path) == os.path.realpath(main_wt):
            skip.append((branch, path, "checked out in main worktree"))
        elif path and (cwd + "/").startswith(os.path.realpath(path) + "/"):
            skip.append((branch, path, "current directory is inside this worktree"))
        elif path and not args.force and is_dirty(path):
            skip.append((branch, path, "worktree has uncommitted changes (use --force)"))
        else:
            remove.append((branch, path, reason))

    print(f"repo: {main_wt}  base: origin/{base}")
    print(f"\n{'Removing' if args.apply else 'Would remove'} ({len(remove)}):")
    for branch, path, reason in remove:
        print(f"  - {branch}  [{reason}]" + (f"  worktree: {path}" if path else ""))
    if skip:
        print(f"\nSkipped ({len(skip)}):")
        for branch, path, reason in skip:
            print(f"  - {branch}  [{reason}]" + (f"  worktree: {path}" if path else ""))

    if not args.apply:
        print("\nDry run. Re-run with --apply to delete.")
        return

    failed = []
    for branch, path, _ in remove:
        if path:
            cmd = ["git", "worktree", "remove", path] + (["--force"] if args.force else [])
            result = run(cmd, main_wt, check=False)
            if result.returncode != 0:
                failed.append((branch, result.stderr.strip()))
                continue
        result = run(["git", "branch", "-D", branch], main_wt, check=False)
        if result.returncode != 0:
            failed.append((branch, result.stderr.strip()))
    git(main_wt, "worktree", "prune")

    print(f"\nDone: {len(remove) - len(failed)} removed, {len(failed)} failed.")
    for branch, err in failed:
        print(f"  ! {branch}: {err}")


if __name__ == "__main__":
    main()
