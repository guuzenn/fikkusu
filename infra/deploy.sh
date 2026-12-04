#!/usr/bin/env bash
# Usage: deploy.sh <prod|staging|naitowocchi> <full-commit-sha>
#
# Pulls the image for <sha> (fikkusu-shop or fikkusu-naitowocchi), swaps the container, and
# waits for /healthz to report that SHA. If it never becomes healthy, the previous SHA is
# started again and the script exits non-zero.
# shellcheck source=lib.sh
source "$(dirname "$(readlink -f "$0")")/lib.sh"

env=${1:-}
sha=${2:-}
validate_env "$env"
validate_sha "$sha"
take_lock

previous=$(current_sha "$env")
if [[ $sha == "$previous" ]]; then
  if wait_healthy "$env" "$sha"; then
    log "[$env] $sha is already running and healthy; nothing to do"
    exit 0
  fi
  # Re-deploying the running SHA because it went unhealthy: fall back to the one before it.
  previous=$(last_good_sha "$env" "$sha")
fi

log "[$env] deploying $sha (previous: ${previous:-none})"
if activate "$env" "$sha"; then
  record_healthy "$env" "$sha"
  log "[$env] deployed $sha"
  exit 0
fi

if [[ -z $previous ]]; then
  die "[$env] deploy of $sha failed and there is no previous release to go back to"
fi

log "[$env] restoring $previous"
mark_bad "$env" "$sha"
if activate "$env" "$previous"; then
  die "[$env] deploy of $sha failed; restored $previous"
fi
die "[$env] deploy of $sha failed AND restoring $previous failed; manual attention needed"
