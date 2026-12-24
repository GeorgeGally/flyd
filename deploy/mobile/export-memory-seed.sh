#!/usr/bin/env bash
# Copies Flyd's memory out of a Flyd home into a seed folder for install-tailnet-host.sh --seed.
# Reads only; databases are copied with SQLite's online backup, so a running Flyd is not disturbed.
#   bash deploy/mobile/export-memory-seed.sh [--from ~/.flyd] --out DIR
# The folder holds personal memory: keep it private, send it only over SSH, delete it after use.
set -euo pipefail
from="${FLYD_DIR:-$HOME/.flyd}"; out=""
while [ $# -gt 0 ]; do
  case "$1" in
    --from) from="$2"; shift 2 ;;
    --out) out="$2"; shift 2 ;;
    *) echo "Unknown option $1" >&2; exit 2 ;;
  esac
done
[ -n "$out" ] || { echo "Say where with --out DIR." >&2; exit 2; }
[ -d "$from" ] || { echo "No Flyd home at $from." >&2; exit 1; }
[ ! -e "$out" ] || { echo "$out already exists; choose a new folder." >&2; exit 1; }
command -v sqlite3 >/dev/null || { echo "sqlite3 is needed to copy databases safely." >&2; exit 1; }

# Keep these lists the same as install-tailnet-host.sh's seed_files and seed_dirs.
files="USER.md SOUL.md TASTE.md MEMORY.md memory-archive.md memory-sources.json memory-superseded.json memory-undo.json memory-vetoes.json memory-review-pointers.json people-documents.json projects.json interests.json taste-state.json"
databases="intelligence.sqlite"
dirs="memory knowledge wiki raw"

(umask 077; mkdir -p "$out")
copied=""
for file in $files; do
  if [ -f "$from/$file" ] && [ ! -L "$from/$file" ]; then cp -p "$from/$file" "$out/$file"; copied="$copied $file"; fi
done
for db in $databases; do
  if [ -f "$from/$db" ]; then
    sqlite3 "file:$from/$db?mode=ro" ".backup '$out/$db'"
    [ "$(sqlite3 "$out/$db" 'pragma integrity_check')" = "ok" ] || { echo "The copy of $db failed its integrity check." >&2; exit 1; }
    copied="$copied $db"
  fi
done
for dir in $dirs; do
  if [ -d "$from/$dir" ] && [ ! -L "$from/$dir" ]; then
    (cd "$from" && find "$dir" -type f ! -name '.*' -print0 | while IFS= read -r -d '' path; do
      mkdir -p "$out/$(dirname "$path")"; cp -p "$path" "$out/$path"
    done)
    copied="$copied $dir/"
  fi
done
chmod -R go-rwx "$out"
[ -n "$copied" ] || { echo "Nothing to copy in $from." >&2; rmdir "$out"; exit 1; }
echo "Seed written to $out:$copied"
