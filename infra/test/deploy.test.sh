#!/usr/bin/env bash
# Exercises deploy.sh, rollback.sh and ssh-gate.sh against stubbed docker/curl/flock/sudo.
# No Docker, network or root needed. Run: bash infra/test/deploy.test.sh
set -uo pipefail

INFRA=$(cd "$(dirname "$0")/.." && pwd)
WORK=$(mktemp -d)
trap 'rm -rf "$WORK"' EXIT

export STUB_DIR=$WORK/stub
export FIKKUSU_STATE_DIR=$WORK/state
export FIKKUSU_COMPOSE_FILE=$INFRA/docker-compose.yml
export FIKKUSU_HEALTH_TIMEOUT=1
export FIKKUSU_HEALTH_INTERVAL=0.1
mkdir -p "$STUB_DIR/bin"
export PATH=$STUB_DIR/bin:$PATH

# docker: records pulls, and `compose up app-<env>` "starts" the SHA from PROD_SHA/STAGING_SHA.
cat >"$STUB_DIR/bin/docker" <<'EOF'
#!/usr/bin/env bash
echo "docker $*" >>"$STUB_DIR/calls"
case "$1" in
  pull)
    sha=${3##*:}
    grep -qxF "$sha" "$STUB_DIR/fail-pull" 2>/dev/null && exit 1
    exit 0 ;;
  compose)
    service=${!#}
    env=${service#app-}
    case "$env" in
      prod) sha=$PROD_SHA ;;
      staging) sha=$STAGING_SHA ;;
      naitowocchi) sha=$NAITOWOCCHI_SHA ;;
    esac
    echo "$sha" >"$STUB_DIR/running-$env"
    echo "compose $env prod=$PROD_SHA staging=$STAGING_SHA naitowocchi=$NAITOWOCCHI_SHA" >>"$STUB_DIR/calls"
    exit 0 ;;
esac
exit 1
EOF

# curl: answers /healthz for whatever SHA is "running" on that port, unless marked unhealthy.
cat >"$STUB_DIR/bin/curl" <<'EOF'
#!/usr/bin/env bash
url=${!#}
case "$url" in
  *:4100/*) env=prod ;;
  *:4101/*) env=staging ;;
  *:4200/*) env=naitowocchi ;;
  *) exit 7 ;;
esac
sha=$(cat "$STUB_DIR/running-$env" 2>/dev/null) || exit 7
grep -qxF "$sha" "$STUB_DIR/unhealthy" 2>/dev/null && exit 22
printf '{"status":"ok","release":"%s","environment":"%s"}' "$sha" "$env"
EOF

printf '#!/usr/bin/env bash\nexit 0\n' >"$STUB_DIR/bin/flock"
printf '#!/usr/bin/env bash\necho "sudo $*"\n' >"$STUB_DIR/bin/sudo"
chmod +x "$STUB_DIR/bin/"*

A=$(printf 'a%.0s' {1..40})
B=$(printf 'b%.0s' {1..40})
C=$(printf 'c%.0s' {1..40})
D=$(printf 'd%.0s' {1..40})
S=$(printf '5%.0s' {1..40})

failures=0
pass() { echo "ok   - $1"; }
fail() {
  echo "FAIL - $1"
  failures=$((failures + 1))
}
expect_eq() {
  if [[ "$2" == "$3" ]]; then pass "$1"; else fail "$1 (expected '$3', got '$2')"; fi
}
# expect_ok <description> <command...>: passes when the command succeeds.
expect_ok() {
  local desc=$1
  shift
  if "$@"; then pass "$desc"; else fail "$desc"; fi
}
deploy() { bash "$INFRA/deploy.sh" "$@" 2>>"$WORK/log"; }
rollback() { bash "$INFRA/rollback.sh" "$@" 2>>"$WORK/log"; }
running() { cat "$STUB_DIR/running-$1" 2>/dev/null; }
current() { cat "$FIKKUSU_STATE_DIR/$1.current" 2>/dev/null; }

deploy prod "$A"
expect_eq "first deploy succeeds" "$?" 0
expect_eq "first deploy is running" "$(running prod)" "$A"

deploy prod "$B"
expect_eq "second deploy succeeds" "$?" 0
expect_eq "current is B" "$(current prod)" "$B"

: >"$STUB_DIR/calls"
deploy prod "$B"
expect_eq "re-deploying a healthy SHA is a no-op" "$?" 0
expect_eq "no-op does not pull" "$(grep -c pull "$STUB_DIR/calls")" 0

echo "$C" >"$STUB_DIR/unhealthy"
deploy prod "$C"
expect_eq "unhealthy deploy exits non-zero" "$?" 1
expect_eq "unhealthy deploy restores B" "$(running prod)" "$B"
expect_eq "current stays B" "$(current prod)" "$B"
expect_ok "log says what was restored" grep -q "restored $B" "$WORK/log"

echo "$D" >"$STUB_DIR/fail-pull"
deploy prod "$D"
expect_eq "failed pull exits non-zero" "$?" 1
expect_eq "failed pull leaves B running" "$(running prod)" "$B"

rollback prod
expect_eq "rollback succeeds" "$?" 0
expect_eq "rollback goes to A" "$(running prod)" "$A"
expect_eq "rollback updates current" "$(current prod)" "$A"

rollback prod
expect_eq "second rollback refuses (B and C are bad)" "$?" 1
expect_eq "refused rollback keeps A" "$(running prod)" "$A"

deploy staging "$S"
expect_eq "staging deploy succeeds" "$?" 0
expect_ok "staging deploy passes prod's current SHA through untouched" \
  grep -q "compose staging prod=$A staging=$S naitowocchi=none" "$STUB_DIR/calls"
expect_eq "prod still on A" "$(running prod)" "$A"

N=$(printf 'e%.0s' {1..40})
: >"$STUB_DIR/calls"
deploy naitowocchi "$N"
expect_eq "naitowocchi deploy succeeds" "$?" 0
expect_ok "naitowocchi pulls its own image" \
  grep -q "docker pull --quiet ghcr.io/guuzenn/fikkusu-naitowocchi:$N" "$STUB_DIR/calls"
expect_ok "naitowocchi deploy leaves the shops on their SHAs" \
  grep -q "compose naitowocchi prod=$A staging=$S naitowocchi=$N" "$STUB_DIR/calls"
expect_eq "prod still on A after naitowocchi deploy" "$(running prod)" "$A"

: >"$STUB_DIR/calls"
deploy prod "abc123"
expect_eq "short SHA rejected" "$?" 1
deploy qa "$A"
expect_eq "unknown env rejected" "$?" 1
deploy prod "$(printf 'A%.0s' {1..40})"
expect_eq "uppercase SHA rejected" "$?" 1
expect_eq "rejected input never reaches docker" "$(wc -l <"$STUB_DIR/calls" | tr -d ' ')" 0

gate() { SSH_ORIGINAL_COMMAND="$1" bash "$INFRA/ssh-gate.sh" 2>/dev/null; }
expect_eq "gate passes deploy" "$(gate "deploy prod $A")" "sudo -n /opt/fikkusu/infra/deploy.sh prod $A"
expect_eq "gate passes rollback" "$(gate 'rollback staging')" "sudo -n /opt/fikkusu/infra/rollback.sh staging"
gate "deploy prod $A; rm -rf /" >/dev/null
expect_eq "gate rejects extra words" "$?" 64
gate "bash" >/dev/null
expect_eq "gate rejects other commands" "$?" 64
gate "" >/dev/null
expect_eq "gate rejects an empty command" "$?" 64

echo
if ((failures > 0)); then
  echo "$failures check(s) failed. Script log:"
  cat "$WORK/log"
  exit 1
fi
echo "all checks passed"
