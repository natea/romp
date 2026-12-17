#!/bin/bash
# Puts a lane's commits into the live game. Run from the lane's worktree with everything committed:
#   tools/gauntlet/ship.sh <lane> "What changed, in words a player would use"
# Rebases on the live branch, checks, builds, plays every game for a few seconds, and only then goes live. Never pushes.
set -euo pipefail
export GIT_COMMITTER_EMAIL=118984+natea@users.noreply.github.com # this repo is public
LANE=$1 WHAT=$2 LIVE=codex/romp-gauntlet
MAIN=$(git worktree list --porcelain | head -1 | cut -d' ' -f2-) LOCK="$MAIN/.gauntlet/ship.lock"
[ "$(pwd -P)" != "$(cd "$MAIN" && pwd -P)" ] || { echo "Run this from your own worktree, not the main folder."; exit 1; }
[ -z "$(git status --porcelain --untracked-files=no)" ] || { echo "Commit first."; exit 1; }
git rebase "$LIVE" || { echo "Conflict: resolve it keeping BOTH lanes' work, 'git rebase --continue', then ship again."; exit 1; }
GOT=; for _ in $(seq 400); do mkdir "$LOCK" 2>/dev/null && { GOT=1; break; }; [ -n "$(find "$LOCK" -maxdepth 0 -mmin +8 2>/dev/null)" ] && rmdir "$LOCK" 2>/dev/null; sleep 2; done
[ -n "$GOT" ] || { echo "Another lane has held the gate too long; try again."; exit 1; }
trap 'rmdir "$LOCK" 2>/dev/null' EXIT
git rebase "$LIVE" || { echo "Conflict: resolve it keeping BOTH lanes' work, 'git rebase --continue', then ship again."; exit 1; }
bun run check && bun run build >/tmp/ship-$LANE.log 2>&1 || { tail -30 /tmp/ship-$LANE.log; echo "Not shipped: check or build failed."; exit 1; }
node tools/gauntlet/play.mjs smoke --out "/tmp/smoke-$LANE" || { echo "Not shipped: the game broke while playing. See /tmp/smoke-$LANE."; exit 1; }
git log "$LIVE..HEAD" --format=%ae%n%ce | grep -qv noreply && { echo "Not shipped: a commit carries a private email. Re-author it with the address in LOOP.md."; exit 1; }
SHA=$(git rev-parse HEAD)
git -C "$MAIN" merge --ff-only -q "$SHA"
rsync -a dist/ "$MAIN/dist/"
node tools/gauntlet/report.mjs "$LANE" "$(node -e 'console.log(JSON.stringify({ship:{sha:process.argv[1].slice(0,7),what:process.argv[2]}}))' "$SHA" "$WHAT")"
echo "LIVE: $SHA"
