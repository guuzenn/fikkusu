# VPS notes

The VPS (2 vCPU / 2 GB RAM) already runs **Valrify** (`valrify.app`). Nothing in this repo may
disturb it. Every container gets a `mem_limit`, and no change to the existing Nginx config is made
without showing the diff first.

## What we already know (from Valrify's `DEPLOYMENT.md`, not yet re-verified)

| Item          | Value                                                       |
| ------------- | ----------------------------------------------------------- |
| OS            | Ubuntu 24.04 x64                                            |
| Reverse proxy | **Nginx** (so fikkusu plugs into Nginx; no Caddy on 80/443) |
| Valrify web   | Next.js on `127.0.0.1:3000` (systemd)                       |
| Valrify API   | `127.0.0.1:3001` (systemd)                                  |
| Edge          | Cloudflare in front of Nginx                                |
| Deploy user   | `deploy` (Valrify's). fikkusu gets its own user, `deployer` |
| Docker        | Installed (per owner)                                       |

Planned fikkusu ports (loopback only, must be free): `127.0.0.1:4100` app-prod,
`127.0.0.1:4101` app-staging, `127.0.0.1:4200` naitowocchi.

## Inspection checklist (read-only, run on the VPS)

Paste the output of each block back into the session.

```bash
# 1. OS, CPU, memory, disk
lsb_release -ds; uname -m; nproc
free -m
df -h /

# 2. What is listening, and on which ports
sudo ss -tlnp

# 3. Reverse proxy
nginx -v 2>&1; systemctl is-active nginx
sudo nginx -T 2>/dev/null | grep -nE 'server_name|listen|proxy_pass'
ls /etc/nginx/sites-enabled/
systemctl is-active caddy 2>/dev/null || echo "caddy: not running"

# 4. Docker
docker --version; docker compose version
systemctl is-active docker
docker ps --format 'table {{.Names}}\t{{.Image}}\t{{.Ports}}\t{{.Status}}'
docker stats --no-stream

# 5. Memory actually used by the existing services
systemctl list-units --type=service --state=running --no-pager | grep -iE 'valrify|node|next'
ps -eo pid,rss,comm --sort=-rss | head -15

# 6. Firewall and TLS
sudo ufw status verbose 2>/dev/null || sudo iptables -S | head -30
sudo ls /etc/letsencrypt/live/ 2>/dev/null

# 7. Swap (important on 2 GB)
swapon --show
```

## Results

_To be filled in after the checklist is run._

- Free RAM at idle:
- Ports 4100/4101/4200 free:
- Nginx sites:
- Swap:
- Decision on memory budget (target: app-prod 256 MB, app-staging 256 MB, naitowocchi 192 MB):
