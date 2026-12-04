#!/usr/bin/env bash
# One-time VPS setup for fikkusu. Run as root from a checkout of this repo:
#
#   sudo bash infra/install.sh /path/to/deployer_ed25519.pub
#
# It only creates things that belong to fikkusu: the `deployer` user, /opt/fikkusu, and one
# sudoers file. It does not touch Nginx, Valrify, the firewall or any running service.
# Re-running it updates the installed scripts and keeps existing env files and state.
set -euo pipefail

[[ $EUID -eq 0 ]] || {
  echo "run as root" >&2
  exit 1
}
pubkey_file=${1:?usage: install.sh <deployer public key file>}
[[ -f $pubkey_file ]] || {
  echo "no such file: $pubkey_file" >&2
  exit 1
}
pubkey=$(head -n 1 "$pubkey_file")
[[ $pubkey == ssh-ed25519\ * ]] || {
  echo "expected an ssh-ed25519 public key" >&2
  exit 1
}

src=$(cd "$(dirname "$0")" && pwd)
root=/opt/fikkusu

echo "==> user 'deployer' (no password, no docker group)"
if ! id deployer &>/dev/null; then
  useradd --create-home --shell /bin/bash deployer
  passwd -l deployer >/dev/null
fi

echo "==> $root (root-owned, so deployer cannot edit what sudo runs)"
install -d -o root -g root -m 0755 "$root" "$root/infra"
install -d -o root -g root -m 0700 "$root/state" "$root/env"
for f in lib.sh deploy.sh rollback.sh ssh-gate.sh docker-compose.yml; do
  install -o root -g root -m 0755 "$src/$f" "$root/infra/$f"
done
chmod 0644 "$root/infra/docker-compose.yml" "$root/infra/lib.sh"

echo "==> env files (kept if they already exist)"
for env in prod staging; do
  file=$root/env/shop-$env.env
  if [[ ! -f $file ]]; then
    umask 077
    cat >"$file" <<EOF
COOKIE_SECRET=$(openssl rand -hex 32)
SENTRY_DSN=
FAKE_SHIPPING_MODE=ok
DEBUG_TOKEN=
EOF
    echo "    created $file"
  fi
done
file=$root/env/naitowocchi.env
if [[ ! -f $file ]]; then
  umask 077
  cat >"$file" <<EOF
# Kill switch: fix jobs only start when this is exactly "true".
NAITOWOCCHI_ENABLED=false
MAX_DISPATCHES_PER_HOUR=3
SENTRY_ENVIRONMENTS=prod,staging
SENTRY_CLIENT_SECRET=
GITHUB_REPO=guuzenn/fikkusu
GITHUB_TOKEN=
TELEGRAM_BOT_TOKEN=
TELEGRAM_CHAT_ID=
TELEGRAM_WEBHOOK_SECRET=$(openssl rand -hex 32)
TELEGRAM_ALLOWED_USER_IDS=
EOF
  echo "    created $file"
fi

echo "==> SSH key for deployer, forced to ssh-gate.sh"
install -d -o deployer -g deployer -m 0700 /home/deployer/.ssh
echo "restrict,command=\"$root/infra/ssh-gate.sh\" $pubkey" >/home/deployer/.ssh/authorized_keys
chown deployer:deployer /home/deployer/.ssh/authorized_keys
chmod 0600 /home/deployer/.ssh/authorized_keys

echo "==> sudoers: deployer may run exactly deploy.sh and rollback.sh as root"
sudoers=$(mktemp)
cat >"$sudoers" <<EOF
deployer ALL=(root) NOPASSWD: $root/infra/deploy.sh, $root/infra/rollback.sh
EOF
visudo -cf "$sudoers" >/dev/null
install -o root -g root -m 0440 "$sudoers" /etc/sudoers.d/fikkusu-deployer
rm -f "$sudoers"

echo
echo "Done. Next steps are in docs/setup.md (Phase 2)."
