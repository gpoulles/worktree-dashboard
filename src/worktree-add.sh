#!/usr/bin/env bash
# Usage: worktree-add.sh <name> <branch> <worktrees-path> [remote]
#
# When <remote> is given (e.g. "origin"), <branch> is treated as a branch that
# already exists on that remote — it is fetched and checked out into the new
# worktree (used to pull down a peer review). Otherwise the branch is checked
# out locally if it exists, or created fresh from HEAD.
set -euo pipefail

NAME="$1"
BRANCH="$2"
WORKTREES_PATH="${3:-.claude/worktrees}"
REMOTE="${4:-}"

WORKTREE_PATH="$WORKTREES_PATH/$NAME"

if [[ -d "$WORKTREE_PATH" ]]; then
  echo "Error: worktree '$NAME' already exists at $WORKTREE_PATH" >&2
  exit 1
fi

mkdir -p "$WORKTREES_PATH"

if [[ -n "$REMOTE" ]]; then
  # Check out an existing branch from a remote (e.g. an ADO peer review).
  if ! git fetch "$REMOTE" "$BRANCH"; then
    echo "Error: could not fetch branch '$BRANCH' from '$REMOTE'" >&2
    exit 1
  fi
  if git show-ref --verify --quiet "refs/heads/$BRANCH"; then
    # Local branch already exists — add a worktree for it.
    git worktree add "$WORKTREE_PATH" "$BRANCH"
  else
    # Create a local branch tracking the remote branch.
    git worktree add --track -b "$BRANCH" "$WORKTREE_PATH" "$REMOTE/$BRANCH"
  fi
elif git show-ref --verify --quiet "refs/heads/$BRANCH"; then
  git worktree add "$WORKTREE_PATH" "$BRANCH"
else
  git worktree add -b "$BRANCH" "$WORKTREE_PATH"
fi

echo "Created worktree '$NAME' at $WORKTREE_PATH (branch: $BRANCH)"
