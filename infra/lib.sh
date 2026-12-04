#!/usr/bin/env bash
# Shared helpers for deploy.sh and rollback.sh. Sourced, not executed.
#
# Targets ("env" below): prod and staging run the shop, naitowocchi runs the webhook service.
#
# State lives in $STATE_DIR:
#   <env>.current   SHA that is running and passed its health check
#   <env>.history   one "<utc-time> <sha>" line per healthy activation, oldest first
#   <env>.bad       SHAs that were rolled back away from; rollback never returns to these

set -euo pipefail

FIKKUSU_ROOT=${FIKKUSU_ROOT:-/opt/fikkusu}
STATE_DIR=${FIKKUSU_STATE_DIR:-$FIKKUSU_ROOT/state}
COMPOSE_FILE=${FIKKUSU_COMPOSE_FILE:-$FIKKUSU_ROOT/infra/docker-compose.yml}
SHOP_IMAGE=${FIKKUSU_SHOP_IMAGE:-ghcr.io/guuzenn/fikkusu-shop}
NAITOWOCCHI_IMAGE=${FIKKUSU_NAITOWOCCHI_IMAGE:-ghcr.io/guuzenn/fikkusu-naitowocchi}
HEALTH_TIMEOUT=${FIKKUSU_HEALTH_TIMEOUT:-60}
HEALTH_INTERVAL=${FIKKUSU_HEALTH_INTERVAL:-2}

log() { printf '%s %s\n' "$(date -u +%Y-%m-%dT%H:%M:%SZ)" "$*" >&2; }
die() {
  log "ERROR: $*"
  exit 1
}

validate_env() {
  case "${1:-}" in
    prod | staging | naitowocchi) ;;
    *) die "target must be 'prod', 'staging' or 'naitowocchi', got '${1:-}'" ;;
  esac
}

validate_sha() {
  [[ "${1:-}" =~ ^[0-9a-f]{40}$ ]] || die "expected a full 40-character commit SHA, got '${1:-}'"
}

port_for() {
  case "$1" in
    prod) echo 4100 ;;
    staging) echo 4101 ;;
    naitowocchi) echo 4200 ;;
  esac
}

service_for() {
  case "$1" in
    prod) echo app-prod ;;
    staging) echo app-staging ;;
    naitowocchi) echo naitowocchi ;;
  esac
}

image_for() {
  if [[ $1 == naitowocchi ]]; then echo "$NAITOWOCCHI_IMAGE"; else echo "$SHOP_IMAGE"; fi
}

current_sha() { cat "$STATE_DIR/$1.current" 2>/dev/null || true; }

# Serialises every deploy/rollback on this host. Waits up to 5 minutes for the previous one.
take_lock() {
  mkdir -p "$STATE_DIR"
  exec 9>"$STATE_DIR/.lock"
  flock -w 300 9 || die "another deploy or rollback is still running"
}

# Starts one service. The others keep whatever SHA they are on; their variables are only
# filled in so the compose file interpolates cleanly, and --no-deps leaves them alone.
compose_up() {
  local env=$1 sha=$2 prod_sha staging_sha naitowocchi_sha
  prod_sha=$(current_sha prod)
  staging_sha=$(current_sha staging)
  naitowocchi_sha=$(current_sha naitowocchi)
  case "$env" in
    prod) prod_sha=$sha ;;
    staging) staging_sha=$sha ;;
    naitowocchi) naitowocchi_sha=$sha ;;
  esac
  PROD_SHA=${prod_sha:-none} STAGING_SHA=${staging_sha:-none} \
    NAITOWOCCHI_SHA=${naitowocchi_sha:-none} \
    docker compose -f "$COMPOSE_FILE" up -d --no-deps "$(service_for "$env")"
}

# Healthy means /healthz answers 200 *and* reports the SHA we just started, so an old
# container that is still answering cannot pass for the new one.
wait_healthy() {
  local env=$1 sha=$2 port deadline body
  port=$(port_for "$env")
  deadline=$((SECONDS + HEALTH_TIMEOUT))
  while ((SECONDS < deadline)); do
    if body=$(curl -fsS --max-time 3 "http://127.0.0.1:$port/healthz" 2>/dev/null) &&
      [[ $body == *"\"release\":\"$sha\""* ]]; then
      return 0
    fi
    sleep "$HEALTH_INTERVAL"
  done
  return 1
}

# Pull, start and health-check one SHA. Returns non-zero instead of exiting so callers can
# roll back. (set -e does not apply inside an `if` condition, hence the explicit checks.)
activate() {
  local env=$1 sha=$2 image
  image="$(image_for "$env"):$sha"
  log "[$env] pulling $image"
  docker pull --quiet "$image" >/dev/null || {
    log "[$env] pull failed"
    return 1
  }
  log "[$env] starting $sha"
  compose_up "$env" "$sha" || {
    log "[$env] docker compose up failed"
    return 1
  }
  log "[$env] waiting up to ${HEALTH_TIMEOUT}s for /healthz to report $sha"
  wait_healthy "$env" "$sha" || {
    log "[$env] $sha did not become healthy"
    return 1
  }
}

record_healthy() {
  local env=$1 sha=$2
  echo "$sha" >"$STATE_DIR/$env.current.tmp"
  mv "$STATE_DIR/$env.current.tmp" "$STATE_DIR/$env.current"
  echo "$(date -u +%Y-%m-%dT%H:%M:%SZ) $sha" >>"$STATE_DIR/$env.history"
}

mark_bad() {
  local env=$1 sha=$2
  [[ -n $sha ]] && echo "$sha" >>"$STATE_DIR/$env.bad"
  return 0
}

# Most recent healthy SHA that is neither $current nor marked bad.
last_good_sha() {
  local env=$1 current=$2
  [[ -f "$STATE_DIR/$env.history" ]] || return 0
  awk '{print $2}' "$STATE_DIR/$env.history" |
    grep -vxF -e "$current" -f <(cat "$STATE_DIR/$env.bad" 2>/dev/null || true) |
    tail -n 1 || true
}
