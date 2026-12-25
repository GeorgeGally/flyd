# Sourced by export-memory-seed.sh and install-tailnet-host.sh: what a memory seed holds, and how it is installed.
seed_files="USER.md SOUL.md TASTE.md MEMORY.md memory-archive.md memory-sources.json memory-superseded.json memory-undo.json memory-vetoes.json memory-review-pointers.json people-documents.json projects.json interests.json taste-state.json"
seed_databases="intelligence.sqlite"
seed_dirs="memory knowledge wiki raw"

seed_has_content() {
  local f
  for f in $seed_files $seed_databases; do [ -f "$1/$f" ] && return 0; done
  return 1
}

# install_seed SEED DEST [OWNER]: copies seed files and folders that DEST does not have yet.
install_seed() {
  local seed="$1" dest="$2" owner="${3:-}" file folder target
  for file in $seed_files $seed_databases; do
    target="$dest/$file"
    if [ -f "$seed/$file" ] && [ ! -L "$seed/$file" ] && [ ! -e "$target" ]; then
      install ${owner:+-o "$owner" -g "$owner"} -m 0600 "$seed/$file" "$target"
    fi
  done
  for folder in $seed_dirs; do
    target="$dest/$folder"
    if [ -d "$seed/$folder" ] && [ ! -L "$seed/$folder" ] && [ ! -e "$target" ]; then
      cp -RP "$seed/$folder" "$target"
      find "$target" -type l -delete
      [ -z "$owner" ] || chown -R "$owner:$owner" "$target"
      chmod -R u+rwX,go-rwx "$target"
    fi
  done
}
