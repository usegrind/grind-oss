#!/bin/sh
# Links the kit's skills into ~/.claude/skills so Claude Code can load them, for a NEW user.
#
#   sh kit/install.sh              link every skill (a folder with SKILL.md under skills/, and one level below it)
#   sh kit/install.sh --dry        say what it would do, change nothing
#   sh kit/install.sh --uninstall  remove only the links this script made (links that point into this kit)
#
# It refuses, and links nothing at all, when any target name already exists in ~/.claude/skills and is not already
# its own link: it never overwrites or replaces another install. It never loads scheduled jobs.
set -eu

KIT_DIR="$(cd "$(dirname "$0")" && pwd)"
ROOT="$(cd "$KIT_DIR/.." && pwd)"
SRC="$ROOT/skills"
DEST="$HOME/.claude/skills"
MODE="install"
[ "${1:-}" = "--dry" ] && MODE="dry"
[ "${1:-}" = "--uninstall" ] && MODE="uninstall"

[ -d "$SRC" ] || { echo "install: no skills/ folder next to kit/ ($SRC)."; exit 2; }

LIST=""
for d in "$SRC"/*/ "$SRC"/*/*/; do
  [ -f "$d/SKILL.md" ] || continue
  d="${d%/}"
  LIST="$LIST
$(basename "$d")|$d"
done
[ -n "$LIST" ] || { echo "install: no skills found in $SRC."; exit 2; }

if [ "$MODE" = "uninstall" ]; then
  echo "$LIST" | while IFS='|' read -r name path; do
    [ -n "$name" ] || continue
    t="$DEST/$name"
    if [ -L "$t" ] && [ "$(readlink "$t")" = "$path" ]; then rm "$t"; echo "removed $t"; else echo "left alone $t (not this kit's link)"; fi
  done
  exit 0
fi

# Check everything first: any conflict means nothing is linked.
CONFLICTS=$(echo "$LIST" | while IFS='|' read -r name path; do
  [ -n "$name" ] || continue
  t="$DEST/$name"
  if [ -L "$t" ] && [ "$(readlink "$t")" = "$path" ]; then continue; fi
  if [ -e "$t" ] || [ -L "$t" ]; then echo "$t"; fi
done)
if [ -n "$CONFLICTS" ]; then
  echo "install: refused. These already exist and are not this kit's links, so nothing was linked:"
  echo "$CONFLICTS" | sed 's/^/  /'
  echo "Move or rename them yourself first if you want this kit's skills there."
  exit 1
fi

[ "$MODE" = "dry" ] || mkdir -p "$DEST"
echo "$LIST" | while IFS='|' read -r name path; do
  [ -n "$name" ] || continue
  t="$DEST/$name"
  if [ -L "$t" ]; then echo "already linked $t"; continue; fi
  if [ "$MODE" = "dry" ]; then echo "would link $t -> $path"; else ln -s "$path" "$t"; echo "linked $t -> $path"; fi
done
