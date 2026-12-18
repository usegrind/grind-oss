#!/bin/sh
# Keep the example board separate from the user's profile and any installed skills.
set -eu
cd "$(dirname "$0")/../.."
port=${1-18796}
case "$port" in
  ''|*[!0-9]*) echo "Usage: npm run demo -- <port>" >&2; exit 2 ;;
esac
if [ "$#" -gt 1 ] || [ "${#port}" -gt 5 ] || [ "$port" -lt 1024 ] || [ "$port" -gt 65535 ]; then
  echo "Choose one port between 1024 and 65535." >&2
  exit 2
fi

demo=$(mktemp -d "${TMPDIR:-/tmp}/grind-demo.XXXXXXXX")
node kit/demo/board-demo.mjs --dir "$demo/answer-board"
printf '%s\n' 'Fictional demo. Keep accounts disconnected. Press Control-C to stop.'
exec env -i PATH="$PATH" HOME="$demo" GRIND_HOME="$demo" TMPDIR="$demo" \
  GRIND_SECURITY=/usr/bin/false GRIND_OSASCRIPT=/usr/bin/false \
  GRIND_CLAUDE=none GRIND_CODEX=none GRIND_AGY=none \
  node skills/answer-board/scripts/serve.mjs --workspace "$demo" --port "$port"
