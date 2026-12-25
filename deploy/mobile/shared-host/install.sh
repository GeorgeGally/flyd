#!/usr/bin/env bash
# Publishes an installed Flyd phone service (install-tailnet-host.sh --no-serve) through a
# host's existing Caddy, for tailnet devices only, and walls it off from the host's other
# services. Re-runnable. Run from a copy of this repository, after the Flyd installer:
#   sudo bash deploy/mobile/shared-host/install.sh
# Caddy's config is backed up first and restored if the new one does not validate; the
# reload is graceful, so the other sites keep serving.
set -euo pipefail
here="$(cd "$(dirname "$0")" && pwd)"
[ "$(id -u)" = 0 ] || { echo "Run with sudo." >&2; exit 1; }
[ -f /etc/flyd/mobile.env ] && id flyd >/dev/null 2>&1 || { echo "Install Flyd first: install-tailnet-host.sh --no-serve." >&2; exit 1; }
[ -f /etc/caddy/Caddyfile ] && command -v caddy >/dev/null || { echo "This host has no Caddy; publish 127.0.0.1:4819 with its own proxy." >&2; exit 1; }
origin="$(sed -n 's/^FLYD_MOBILE_ORIGIN=//p' /etc/flyd/mobile.env | tail -1)"
host="${origin#https://}"
case "$host" in *.ts.net) ;; *) echo "FLYD_MOBILE_ORIGIN must be this machine's https://<name>.<tailnet>.ts.net." >&2; exit 1 ;; esac

# 1. The guard: Flyd may not open connections to this machine's own services.
uid="$(id -u flyd)"
sed "s/FLYD_UID/$uid/g" "$here/flyd-guard.nft" > /etc/flyd/flyd-guard.nft.new
nft -c -f /etc/flyd/flyd-guard.nft.new
mv /etc/flyd/flyd-guard.nft.new /etc/flyd/flyd-guard.nft && chmod 0644 /etc/flyd/flyd-guard.nft
install -m 0644 "$here/flyd-guard.service" /etc/systemd/system/flyd-guard.service
install -d -m 0755 /etc/systemd/system/flyd-mobile.service.d
install -m 0644 "$here/hardening.conf" /etc/systemd/system/flyd-mobile.service.d/shared-host.conf
systemctl daemon-reload
systemctl enable flyd-guard >/dev/null
systemctl restart flyd-guard
systemctl restart flyd-mobile

# 2. Nightly backups.
install -m 0755 "$here/flyd-backup.sh" /usr/local/sbin/flyd-backup
install -m 0644 "$here/flyd-backup.service" "$here/flyd-backup.timer" /etc/systemd/system/
systemctl daemon-reload
systemctl enable --now flyd-backup.timer >/dev/null

# 3. The *.ts.net certificate, from our own ACME client (ts-cert.mjs says why not
# `tailscale cert`), renewed daily. Caddy may read the certificate, never mobile.env.
acme_client_version="5.4.0"
chmod 0711 /etc/flyd
if [ "$(/usr/bin/node -p 'require("/opt/flyd/ts-cert/node_modules/acme-client/package.json").version' 2>/dev/null || true)" != "$acme_client_version" ]; then
  tmp="$(mktemp -d)"; chown flyd:flyd "$tmp"
  runuser -u flyd -- env HOME="$tmp" PATH=/usr/bin:/bin npm install --prefix "$tmp/ts-cert" --no-audit --no-fund --ignore-scripts --save-exact "acme-client@$acme_client_version" </dev/null
  rm -rf /opt/flyd/ts-cert && mv "$tmp/ts-cert" /opt/flyd/ts-cert && rm -rf "$tmp"
  chown -R root:root /opt/flyd/ts-cert && chmod -R a+rX,go-w /opt/flyd/ts-cert
fi
install -m 0755 "$here/ts-cert.mjs" /usr/local/sbin/flyd-ts-cert
install -m 0755 "$here/flyd-ts-cert-renew.sh" /usr/local/sbin/flyd-ts-cert-renew
install -m 0644 "$here/flyd-ts-cert.service" "$here/flyd-ts-cert.timer" /etc/systemd/system/
systemctl daemon-reload
FLYD_HOSTS="$host" /usr/local/sbin/flyd-ts-cert-renew
systemctl enable --now flyd-ts-cert.timer >/dev/null

# 4. Caddy: back up, put the site in (or refresh it between its markers), validate, reload.
backup="/root/backups/caddy-pre-flyd-$(date -u +%Y%m%dT%H%M%SZ)"
install -d -m 0700 "$backup" && cp -a /etc/caddy/. "$backup/"
changed=""
if grep -q '^# >>> flyd' /etc/caddy/Caddyfile; then
  awk -v block="$here/Caddyfile.flyd" '
    /^# >>> flyd/ { while ((getline line < block) > 0) print line; skip = 1; next }
    /^# <<< flyd/ { skip = 0; next }
    !skip' /etc/caddy/Caddyfile > /etc/caddy/Caddyfile.new
  cmp -s /etc/caddy/Caddyfile.new /etc/caddy/Caddyfile || changed=1
  mv /etc/caddy/Caddyfile.new /etc/caddy/Caddyfile
elif grep -q '{\$FLYD_HOSTS}' /etc/caddy/Caddyfile; then
  echo "/etc/caddy/Caddyfile has a Flyd site without the '# >>> flyd' markers; replace it with Caddyfile.flyd by hand." >&2; exit 1
else
  { echo; cat "$here/Caddyfile.flyd"; } >> /etc/caddy/Caddyfile; changed=1
fi
chmod 0644 /etc/caddy/Caddyfile
if ! grep -q '^FLYD_HOSTS=' /etc/caddy/hosts.env; then
  echo "FLYD_HOSTS=\"$host\"" >> /etc/caddy/hosts.env; changed=1
fi
if ! runuser -u caddy -- test -r "/etc/flyd/ts-cert/$host.crt" || ! runuser -u caddy -- test -r "/etc/flyd/ts-cert/$host.key"; then
  cp -a "$backup/." /etc/caddy/
  echo "Caddy cannot read the certificate in /etc/flyd/ts-cert; the old config is back and Caddy was not reloaded." >&2; exit 1
fi
if ! (set -a; . /etc/caddy/hosts.env; set +a; caddy validate --config /etc/caddy/Caddyfile --adapter caddyfile >/dev/null 2>&1); then
  cp -a "$backup/." /etc/caddy/
  echo "The new Caddy config did not validate; the old one is back and Caddy was not reloaded." >&2; exit 1
fi
[ -n "$changed" ] && systemctl reload caddy
echo "Flyd is published at $origin for tailnet devices only. Caddy's previous config: $backup"
