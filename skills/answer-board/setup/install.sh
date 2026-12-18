#!/bin/zsh
# Installs two login items for the answer board:
#   com.grind.answer-board           keeps the board server running (127.0.0.1 only)
#   com.grind.answer-board-reminder  at 12:00 and 22:00, a notification and the board opened in the browser
#
#   zsh install.sh <workspace> [data dir] [port] [browser bundle id]
#
# The data dir defaults to ~/Library/Application Support/Grind/answer-board, on the Mac's own disk:
# a login item cannot read an external drive. Seed files (questions.json, config.json) are copied there from
# <workspace>/answer-board/ only when the data dir has none yet, so answers are never overwritten.
set -euo pipefail
WS="${1:?workspace folder}"
DATA="${2:-$HOME/Library/Application Support/Grind/answer-board}"
PORT="${3:-8795}"
BROWSER="${4:-company.thebrowser.Browser}"
SKILL="$(cd "$(dirname "$0")/.." && pwd)"
NODE="$(command -v node)"
LA="$HOME/Library/LaunchAgents"
mkdir -p "$DATA" "$LA" "$HOME/Library/Logs/answer-board"
for f in questions.json config.json; do
  [ -f "$DATA/$f" ] || { [ -f "$WS/answer-board/$f" ] && cp "$WS/answer-board/$f" "$DATA/$f"; } || true
done

cat > "$LA/com.grind.answer-board.plist" <<EOF
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict>
  <key>Label</key><string>com.grind.answer-board</string>
  <key>ProgramArguments</key><array>
    <string>$NODE</string><string>$SKILL/scripts/serve.mjs</string>
    <string>--workspace</string><string>$DATA</string>
    <string>--dir</string><string>$DATA</string>
    <string>--port</string><string>$PORT</string>
  </array>
  <key>RunAtLoad</key><true/>
  <key>KeepAlive</key><true/>
  <key>ThrottleInterval</key><integer>30</integer>
  <key>StandardOutPath</key><string>$HOME/Library/Logs/answer-board/server.log</string>
  <key>StandardErrorPath</key><string>$HOME/Library/Logs/answer-board/server.log</string>
</dict></plist>
EOF

cat > "$LA/com.grind.answer-board-reminder.plist" <<EOF
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict>
  <key>Label</key><string>com.grind.answer-board-reminder</string>
  <key>ProgramArguments</key><array>
    <string>/bin/zsh</string><string>-c</string>
    <string>/usr/bin/osascript -e 'display notification "Questions are waiting on the answer board." with title "Answer board" sound name "Glass"'; /usr/bin/open -b $BROWSER http://127.0.0.1:$PORT/</string>
  </array>
  <key>StartCalendarInterval</key><array>
    <dict><key>Hour</key><integer>12</integer><key>Minute</key><integer>0</integer></dict>
    <dict><key>Hour</key><integer>22</integer><key>Minute</key><integer>0</integer></dict>
  </array>
</dict></plist>
EOF

for job in com.grind.answer-board com.grind.answer-board-reminder; do
  launchctl bootout "gui/$(id -u)/$job" 2>/dev/null || true
  launchctl bootstrap "gui/$(id -u)" "$LA/$job.plist"
done
sleep 2
if curl -s "http://127.0.0.1:$PORT/api/state" >/dev/null; then
  echo "Answer board is running: http://127.0.0.1:$PORT  (reminders at 12:00 and 22:00)"
else
  echo "The server did not answer yet; see ~/Library/Logs/answer-board/server.log"
fi
