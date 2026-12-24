#!/usr/bin/env bash
# Installs or updates Flyd mobile on a systemd host and publishes it to the tailnet only.
# Run from a copy of this repository:
#   sudo bash deploy/mobile/install-tailnet-host.sh [--label "your PC"] [--timezone Area/City] [--seed DIR]
#     [--models FILE] [--codex] [--no-serve]
# --seed DIR    memory made by export-memory-seed.sh (or the four Markdown files), copied once
# --models FILE the host's models.json, copied once
# --codex       installs the Codex CLI for the service, so models.json can route text to the
#               ChatGPT plan; sign it in with `sudo flyd-mobile-admin codex login`
# --no-serve    leaves publishing to the host's own HTTPS proxy (see shared-host/) instead of
#               Tailscale Serve, for a host whose 443 already belongs to a web server
set -euo pipefail
umask 022

label="your PC"; zone=""; seed=""; models=""; codex=""; serve=1
while [ $# -gt 0 ]; do
  case "$1" in
    --label) label="$2"; shift 2 ;;
    --timezone) zone="$2"; shift 2 ;;
    --seed) seed="$2"; shift 2 ;;
    --models) models="$2"; shift 2 ;;
    --codex) codex=1; shift ;;
    --no-serve) serve=""; shift ;;
    *) echo "Unknown option $1" >&2; exit 2 ;;
  esac
done
[ "$(id -u)" = 0 ] || { echo "Run with sudo." >&2; exit 1; }
repo="$(cd "$(dirname "$0")/../.." && pwd)"
port=4819
codex_version="0.162.0"
# Flyd's memory, as export-memory-seed.sh writes it. Nothing else in a seed folder is copied.
seed_files="USER.md SOUL.md TASTE.md MEMORY.md memory-archive.md memory-sources.json memory-superseded.json memory-undo.json memory-vetoes.json memory-review-pointers.json people-documents.json projects.json interests.json taste-state.json intelligence.sqlite"
seed_dirs="memory knowledge wiki raw"
if [ -n "$seed" ]; then
  found=""
  for file in $seed_files; do [ -f "$seed/$file" ] && found=1; done
  [ -n "$found" ] || { echo "No seed file ($seed_files) in $seed. Nothing was changed." >&2; exit 1; }
fi
if [ -n "$models" ] && [ ! -f "$models" ]; then echo "No models file at $models. Nothing was changed." >&2; exit 1; fi

# Refuse to take over a Serve or Funnel entry someone else set up, before changing anything.
serving="$(tailscale serve status --json)"
if [ -n "$serve" ] && [ "$(printf '%s' "$serving" | tr -d '[:space:]')" != "{}" ] && ! printf '%s' "$serving" | grep -q "127.0.0.1:$port"; then
  echo "Tailscale Serve already publishes something else on this host. Nothing was changed." >&2; exit 1
fi
if printf '%s' "$serving" | tr -d '[:space:]' | grep -q '"AllowFunnel":{[^}]*true'; then
  echo "Tailscale Funnel is on for this host. Turn it off first. Nothing was changed." >&2; exit 1
fi

if [ ! -x /usr/bin/node ] || [ ! -x /usr/bin/npm ]; then
  { apt-get update && apt-get install -y nodejs npm build-essential python3; } </dev/null
fi
[ "$(/usr/bin/node -p 'process.versions.node.split(".")[0]')" -ge 22 ] || { echo "Flyd needs Node 22 or newer at /usr/bin/node." >&2; exit 1; }
if [ -n "$models" ]; then
  /usr/bin/node -e 'JSON.parse(require("fs").readFileSync(process.argv[1], "utf8"))' "$models" 2>/dev/null \
    || { echo "$models is not valid JSON. Stopped before installing Flyd." >&2; exit 1; }
fi
id flyd >/dev/null 2>&1 || useradd --system --user-group --home-dir /var/lib/flyd --shell /usr/sbin/nologin flyd
install -d -o flyd -g flyd -m 0700 /var/lib/flyd /var/lib/flyd/.flyd
install -d -m 0700 /etc/flyd
install -d -m 0755 /opt/flyd /opt/flyd/releases

# Build as the unprivileged user: package install scripts must not run as root.
build="$(mktemp -d)"; trap 'rm -rf "$build"' EXIT
cp -R "$repo/cli" "$build/cli"
rm -rf "$build/cli/node_modules" "$build/cli/dist" "$build/cli/vendor/rounds-ui/node_modules"
chown -R flyd:flyd "$build"
# Ubuntu's npm 9 rejects the file: override in package.json, so build with a pinned npm 10.
# `hash -r` makes bash pick it up. No standard input: it may carry the model key.
runuser -u flyd -- env HOME="$build" PATH="$build/npm/node_modules/.bin:/usr/bin:/bin" bash -c 'cd "$HOME" && npm install --prefix "$HOME/npm" --no-audit --no-fund npm@10.9.9 && hash -r && cd cli && npm ci --no-audit --no-fund && npm run build' </dev/null
release="/opt/flyd/releases/$(date -u +%Y%m%d%H%M%S)"
install -d -m 0755 "$release"
mv "$build/cli" "$release/cli"
chown -R root:root "$release"
chmod -R a+rX,go-w "$release"
ln -sfn "$release" /opt/flyd/current

origin="https://$(tailscale status --json | /usr/bin/node -e 'let s="";process.stdin.on("data",d=>s+=d).on("end",()=>console.log(JSON.parse(s).Self.DNSName.replace(/\.$/,"")))')"
if [ ! -f /etc/flyd/mobile.env ]; then
  read -rsp "OpenCode Go API key (typed here only, not shown): " key; echo
  [ -n "$key" ] || { echo "A model key is required." >&2; exit 1; }
  (umask 077; cat > /etc/flyd/mobile.env <<ENV
FLYD_MOBILE_ORIGIN=$origin
FLYD_MOBILE_PORT=$port
FLYD_MOBILE_HOST_LABEL="$label"
FLYD_MOBILE_ACCOUNTS=0
FLYD_MOBILE_VOICE=0
OPENCODE_API_KEY=$key
TZ=${zone:-$(timedatectl show -p Timezone --value)}
ENV
  )
fi

# A one-time copy of these files only: never overwrite what the phone has since learned.
if [ -n "$seed" ]; then
  for file in $seed_files; do
    target="/var/lib/flyd/.flyd/$file"
    if [ -f "$seed/$file" ] && [ ! -L "$seed/$file" ] && [ ! -e "$target" ]; then install -o flyd -g flyd -m 0600 "$seed/$file" "$target"; fi
  done
  for folder in $seed_dirs; do
    target="/var/lib/flyd/.flyd/$folder"
    if [ -d "$seed/$folder" ] && [ ! -L "$seed/$folder" ] && [ ! -e "$target" ]; then
      cp -R --no-dereference "$seed/$folder" "$target"
      find "$target" -type l -delete
      chown -R flyd:flyd "$target"; chmod -R u+rwX,go-rwx "$target"
    fi
  done
fi
if [ -n "$models" ] && [ ! -e /var/lib/flyd/.flyd/models.json ]; then
  install -o flyd -g flyd -m 0600 "$models" /var/lib/flyd/.flyd/models.json
fi

# The Codex CLI, built as the service user like Flyd, outside the release so an update keeps it.
if [ -n "$codex" ]; then
  if [ "$(/opt/flyd/codex/bin/codex --version 2>/dev/null || true)" != "codex-cli $codex_version" ]; then
    tmp="$(mktemp -d)"; chown flyd:flyd "$tmp"
    runuser -u flyd -- env HOME="$tmp" PATH=/usr/bin:/bin npm install --prefix "$tmp/codex" --no-audit --no-fund "@openai/codex@$codex_version" </dev/null
    rm -rf /opt/flyd/codex.new && mv "$tmp/codex" /opt/flyd/codex.new && rm -rf "$tmp"
    install -d -m 0755 /opt/flyd/codex.new/bin
    ln -sfn ../node_modules/.bin/codex /opt/flyd/codex.new/bin/codex
    chown -R root:root /opt/flyd/codex.new && chmod -R a+rX,go-w /opt/flyd/codex.new
    rm -rf /opt/flyd/codex && mv /opt/flyd/codex.new /opt/flyd/codex
  fi
  install -d -o flyd -g flyd -m 0700 /var/lib/flyd/.codex
  grep -q '^FLYD_CODEX_BIN=' /etc/flyd/mobile.env || echo "FLYD_CODEX_BIN=/opt/flyd/codex/bin/codex" >> /etc/flyd/mobile.env
  grep -q '^CODEX_HOME=' /etc/flyd/mobile.env || echo "CODEX_HOME=/var/lib/flyd/.codex" >> /etc/flyd/mobile.env
fi

install -m 0644 "$repo/deploy/mobile/flyd-mobile.service" /etc/systemd/system/flyd-mobile.service
cat > /usr/local/bin/flyd-mobile-admin <<'ADMIN'
#!/usr/bin/env bash
# sudo flyd-mobile-admin pair [minutes]|revoke|whatsapp connect|codex login|codex status
case "$*" in
  pair|revoke|"pair "[1-9]|"pair "[1-5][0-9]|"pair 60") entry=dist/mobile/entry.js ;;
  "whatsapp connect") entry=dist/entry.js ;;
  "codex login") exec runuser -u flyd -- env HOME=/var/lib/flyd CODEX_HOME=/var/lib/flyd/.codex /opt/flyd/codex/bin/codex login --device-auth ;;
  "codex status") exec runuser -u flyd -- env HOME=/var/lib/flyd CODEX_HOME=/var/lib/flyd/.codex /opt/flyd/codex/bin/codex login status ;;
  *) echo "Usage: sudo flyd-mobile-admin pair [minutes]|revoke|whatsapp connect|codex login|codex status" >&2; exit 2 ;;
esac
cd /opt/flyd/current/cli && exec runuser -u flyd -- env HOME=/var/lib/flyd /usr/bin/node "$entry" "$@"
ADMIN
chmod 0755 /usr/local/bin/flyd-mobile-admin
systemctl daemon-reload
systemctl enable flyd-mobile >/dev/null
systemctl restart flyd-mobile

host="${origin#https://}"
for _ in $(seq 1 30); do
  curl -fsS -H "Host: $host" "http://127.0.0.1:$port/healthz" >/dev/null 2>&1 && break
  sleep 1
done
curl -fsS -H "Host: $host" "http://127.0.0.1:$port/healthz" >/dev/null || { journalctl -u flyd-mobile -n 30 --no-pager >&2; exit 1; }

if [ -n "$serve" ]; then
  tailscale serve --bg --https=443 "http://127.0.0.1:$port"
  echo "Flyd is at $origin (tailnet only). For a one-use pairing code: sudo flyd-mobile-admin pair"
else
  echo "Flyd answers on 127.0.0.1:$port for $origin. Publish it with this host's proxy (deploy/mobile/shared-host/), then: sudo flyd-mobile-admin pair"
fi
