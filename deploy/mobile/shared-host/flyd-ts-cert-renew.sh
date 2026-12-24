#!/usr/bin/env bash
# Renews the certificate when it has 30 days or less left, then reloads Caddy if it changed.
set -euo pipefail
host="${FLYD_HOSTS//\"/}"
crt="/etc/flyd/ts-cert/$host.crt"
before="$(sha256sum "$crt" 2>/dev/null || true)"
/usr/bin/node /usr/local/sbin/flyd-ts-cert "$host"
[ "$(sha256sum "$crt" 2>/dev/null || true)" = "$before" ] || systemctl reload caddy
