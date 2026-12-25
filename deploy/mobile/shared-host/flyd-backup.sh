#!/usr/bin/env bash
# Nightly copy of the phone Flyd's state into /var/backups/flyd, keeping the last 7.
# Databases go through SQLite's online backup, so the service keeps running.
set -euo pipefail
umask 077
state=/var/lib/flyd/.flyd
dest=/var/backups/flyd
install -d -m 0700 "$dest"
stage="$(mktemp -d)"; trap 'rm -rf "$stage"' EXIT
tar -C "$state" --exclude='*.sqlite' --exclude='*.sqlite-wal' --exclude='*.sqlite-shm' --exclude='*.sqlite3' -cf - . | tar -C "$stage" -xf -
cd "$state"
find . -type f \( -name '*.sqlite' -o -name '*.sqlite3' \) -print0 | while IFS= read -r -d '' db; do
  mkdir -p "$stage/$(dirname "$db")"
  NODE_PATH=/opt/flyd/current/cli/node_modules /usr/bin/node -e '
    const Database = require("better-sqlite3");
    const db = new Database(process.argv[1], { readonly: true, fileMustExist: true });
    db.backup(process.argv[2]).then(() => db.close()).catch((e) => { console.error(e.message); process.exit(1); });
  ' "$state/$db" "$stage/$db"
done
name="$dest/flyd-$(date -u +%Y%m%dT%H%M%SZ).tar.zst"
tar -C "$stage" -cf - . | zstd -q -19 -o "$name.part" && mv "$name.part" "$name"
ls -1t "$dest"/flyd-*.tar.zst | tail -n +8 | xargs -r rm -f
echo "backed up to $name"
