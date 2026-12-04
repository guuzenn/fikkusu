#!/usr/bin/env bash
# Forced command for the `deployer` SSH key (see infra/install.sh). Whatever the client asks
# to run arrives in $SSH_ORIGINAL_COMMAND; only these shapes are allowed through:
#
#   deploy <prod|staging|naitowocchi> <sha>
#   rollback <prod|staging|naitowocchi>
#
# Arguments are validated again by deploy.sh/rollback.sh, which run as root via a sudoers
# rule that names exactly these two scripts. sudo's env_reset drops any FIKKUSU_* overrides.
set -euo pipefail

INFRA_DIR=/opt/fikkusu/infra

read -r -a args <<<"${SSH_ORIGINAL_COMMAND:-}"

case "${args[0]:-}:${#args[@]}" in
  deploy:3) exec sudo -n "$INFRA_DIR/deploy.sh" "${args[1]}" "${args[2]}" ;;
  rollback:2) exec sudo -n "$INFRA_DIR/rollback.sh" "${args[1]}" ;;
  *)
    echo "allowed commands: 'deploy <target> <sha>' or 'rollback <target>'" >&2
    exit 64
    ;;
esac
