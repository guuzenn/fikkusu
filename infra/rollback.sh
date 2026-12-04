#!/usr/bin/env bash
# Usage: rollback.sh <prod|staging|naitowocchi>
#
# Goes back to the most recent SHA that passed its health check in this environment,
# skipping the one running now and anything rolled back before. The SHA being rolled back
# away from is marked bad so a second rollback keeps going further back.
# shellcheck source=lib.sh
source "$(dirname "$(readlink -f "$0")")/lib.sh"

env=${1:-}
validate_env "$env"
take_lock

current=$(current_sha "$env")
target=$(last_good_sha "$env" "$current")
[[ -n $target ]] || die "[$env] no earlier healthy release to roll back to"

log "[$env] rolling back from ${current:-none} to $target"
mark_bad "$env" "$current"
activate "$env" "$target" || die "[$env] rollback to $target failed; manual attention needed"
record_healthy "$env" "$target"
log "[$env] rolled back to $target"
