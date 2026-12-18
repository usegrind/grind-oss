#!/bin/zsh
# One scheduled run. Installed by "npm run runs -- install", which copies this file, watch.py and catalogue.json to
# ~/Library/Application Support/grind/runs/ and writes config.json beside them (your workspace folder, the board's data
# folder, the Claude program, the model). Nothing here is switched on until you install it.
#
#   run.sh [--apply]   an application run          run.sh --search    a search run
#   run.sh --linkedin  a LinkedIn Jobs run         run.sh --wrapup    the end-of-day run
#   run.sh --feeds     job feeds (a script: no Claude, no browser)
#   run.sh --sites     the job sites you added yourself (search only; no site on means Claude is not started)
#   run.sh --bookmarks the X bookmark folders you named (read only; off or no folder means Claude is not started)
#   run.sh --test      start Claude, list the browser's tabs, print one line, do nothing else
#   run.sh --queued    the next run watch.py queued (a retry, or a run held back by a limit)
#
# launchd starts this script through the Grind app when it is installed ("Grind --run <kind>": no window, and macOS
# asks for what a run needs in Grind's name), or as a plain background job when the work folder is somewhere any job
# can read. Only a folder in Documents, on the Desktop or on another drive, with no app, still goes through Terminal.
#
# One run of a kind at a time: a start that finds a live run of its own kind is dropped, with one "dropped" line in
# runs.log and no start line, so nothing retries it. The queue holds one line per kind.
#
# Never silent:
#   - where a Terminal window is used, closing it does not stop a run: this script ignores the hang-up, and every step it starts runs
#     in its own session away from the window. If Terminal asks to terminate the processes, the run carries on;
#   - every run writes a "start" and an "end" line to ~/Library/Logs/grind/runs.log. watch.py (every 5 minutes) sees a
#     run that started and never ended, or failed, tells you, and starts it again 10 minutes later, up to 6 times;
#   - every ending, an error or a stop included, sends a notification with the reason;
#   - a run that could not reach the browser, or was asked to wait, ends with exit 3 and is retried the same way.
HERE="${0:A:h}"
CFG="$HERE/config.json"
cfg() { python3 -c 'import json,sys
try: v=json.load(open(sys.argv[1])).get(sys.argv[2])
except Exception: v=None
print("" if v is None else v)' "$CFG" "$1" 2>/dev/null; }
if [ "$1" = "--queued" ]; then
  Q="$HERE/launch-queue"
  LINE="$(head -n 1 "$Q" 2>/dev/null)"
  # Take this line off, and with it every later line for the same kind and every repeat of another kind.
  [ -s "$Q" ] && awk -v f="${LINE%% *}" 'NR>1 && $1!=f && !seen[$1]++' "$Q" > "$Q.tmp" && mv "$Q.tmp" "$Q"
  [ -s "$Q" ] && (sleep 5; launchctl kickstart "gui/$(id -u)/com.grind.run.launch" >/dev/null 2>&1) &!
  [ -z "$LINE" ] && exit 0
  FLAG="${LINE%% *}"; R="${LINE##* }"
  [ "$R" != "$FLAG" ] && [ "$R" != 0 ] && export RETRY="$R"
  set -- "$FLAG"
fi
KIND="${1:---apply}"
case "$KIND" in --apply|--search|--feeds|--linkedin|--sites|--bookmarks|--wrapup|--test) ;; *) print -r -- "run.sh: unknown kind of run: $KIND"; exit 2 ;; esac
WS="$(cfg workspace)"
BOARD="$(cfg board)"; [ -n "$BOARD" ] || BOARD="$WS/answer-board"
INBOX="$(cfg inbox)"; [ -n "$INBOX" ] || INBOX="$WS/inbox"
CLAUDE="$(cfg claude)"; [ -x "$CLAUDE" ] || CLAUDE="$(command -v claude 2>/dev/null)"; [ -x "$CLAUDE" ] || CLAUDE="$HOME/.local/bin/claude"
# The kit's own tests (GRIND_DRY) use a stand-in for Claude. A test that would start the real one stops here instead.
if [ -n "$GRIND_DRY" ] && [ "${CLAUDE:t}" != "claude-stub" ]; then print -r -- "run.sh: test mode, and the configured Claude is not the stand-in ($CLAUDE). Nothing was started." >&2; exit 97; fi
RUN_MODEL="${RUN_MODEL:-$(cfg model)}"; [ -n "$RUN_MODEL" ] || RUN_MODEL="claude-opus-5-5"
SKILLS="$WS/skills"
LOGS="${GRIND_HOME:-$HOME}/Library/Logs/grind"; mkdir -p "$LOGS"   # GRIND_HOME and GRIND_DRY are for the kit's own tests
STAMP="$(date +%Y-%m-%d-%H%M)"
LOG="$LOGS/run-$STAMP-${KIND#--}.log"
RUNS="$LOGS/runs.log"
# What the Mac's Notification Centre is shown also goes into the board's Activity log, so it can be read after the banner has gone. Same shape as the board's
# own notify.mjs: newest first, 300 kept. A feed that cannot be written never stops a run.
feed() { python3 -c 'import json,os,sys,datetime as dt
p=os.path.join(sys.argv[1],"activity.json")
try: f=json.load(open(p))
except Exception: f=[]
f.insert(0,{"at":dt.datetime.now(dt.timezone.utc).strftime("%Y-%m-%dT%H:%M:%S.000Z"),"kind":"info","text":sys.argv[2][:400]})
t=p+".tmp-"+str(os.getpid()); open(t,"w").write(json.dumps(f[:300],indent=2)+"\n"); os.replace(t,p)' "$1" "$2" >/dev/null 2>&1; }
notify() { [ -d "$BOARD" ] && feed "$BOARD" "$1"; [ -n "$GRIND_DRY" ] && return; osascript -e "display notification \"$1\" with title \"Grind\" sound name \"Glass\"" >/dev/null 2>&1; }
record() { print -r -- "$(date '+%Y-%m-%d %H:%M:%S') $1 kind=$KIND pid=$$ log=$LOG${2:+ $2}" >> "$RUNS"; }
trap '' HUP
DONE=0; WHY=""; HELD=""
# A run that has to wait (exit 3) writes why in its log (WHY), where watch.py reads it for what it tells you. QUIET: the
# Activity log only, no sound; QUIET=log: not even that, when the same thing was already said.
finish() { [ $DONE = 1 ] && return; DONE=1; [ "$1" = 3 ] && [ -n "$WHY" ] && print -r -- "$(date +%H:%M:%S) deferred${HELD:+ ($HELD)}: $WHY" >> "$LOG"; [ "$(cat "$LOCK" 2>/dev/null)" = "$$" ] && rm -f "$LOCK"; record end "exit=$1"; if [ "$QUIET" = log ]; then :; elif [ -n "$QUIET" ]; then [ -d "$BOARD" ] && feed "$BOARD" "$2"; else notify "$2"; fi; [[ "$TTY_NOW" == /dev/* ]] && nohup zsh -c "sleep 4; $(typeset -f term); TTY_NOW=$TTY_NOW; term 'close w'" >/dev/null 2>&1 &!; }
trap 'finish 143 "Run ($KIND, $STAMP) was stopped before it finished. Log: $LOG"; exit 143' TERM INT
mkdir -p "$HERE/locks"; LOCK="$HERE/locks/${KIND#--}.pid"
HOLDER="$(cat "$LOCK" 2>/dev/null)"
if [ -n "$HOLDER" ] && [ "$HOLDER" != "$$" ] && kill -0 "$HOLDER" 2>/dev/null && ps -p "$HOLDER" -o command= | grep -q "run.sh"; then
  print -r -- "$(date '+%Y-%m-%d %H:%M:%S') dropped kind=$KIND pid=$$ reason=a run of this kind is already going (pid $HOLDER)" >> "$RUNS"
  exit 0
fi
print -r -- $$ > "$LOCK"
record start "${RETRY:+retry=$RETRY}"
# This run's own Terminal window is labelled, and closed once the run is over. It is found by this shell's terminal, so
# windows you type in are never touched.
TTY_NOW="$(tty 2>/dev/null)"
term() { [[ "$TTY_NOW" == /dev/* ]] || return; osascript -e 'with timeout of 30 seconds' -e 'tell application "Terminal"' -e 'repeat with w in windows' -e 'repeat with t in tabs of w' -e "if tty of t is \"$TTY_NOW\" then $1" -e 'end repeat' -e 'end repeat' -e 'end tell' -e 'end timeout' >/dev/null 2>&1; }
term 'set custom title of t to "Grind run (safe to close)"'
[[ "$TTY_NOW" == /dev/* ]] && print -r -- "Grind run ($KIND). Safe to close: if Terminal asks to terminate the processes, click Terminate. The run carries on in the background and sends a notification when it ends."
# Starts a step in its own session, with no terminal, so closing the window cannot hang it up.
detach() { python3 -c 'import os,sys; os.setsid(); os.execvp(sys.argv[1], sys.argv[1:])' "$@" < /dev/null; }
# Back-to-back application runs (a choice on the board's Settings page). watch.py starts the next application run soon
# after one ends, when this one sent something and the day's number is not reached. It may not be able to read the
# workspace folder, so the count is written beside it here: today's submissions before and after the run.
sent_today() { python3 -c 'import csv,sys,datetime
d=datetime.date.today().isoformat()
try: print(sum(1 for r in csv.DictReader(open(sys.argv[1], newline="", encoding="utf-8")) if (r.get("date_sent") or "")[:10]==d))
except Exception: print("")' "$WS/profile/outcomes.csv" 2>/dev/null; }
# Roles in the queue an Apply run may still take: the entries with status "new".
roles_left() { python3 -c 'import json,sys
try: print(sum(1 for r in json.load(open(sys.argv[1], encoding="utf-8")).get("roles", []) if str(r.get("status") or "")=="new"))
except Exception: print("")' "$WS/applications/_search/x-queue.json" 2>/dev/null; }
# How many roles this run dealt with: those whose status is not "new" now and is not what it was when the run began. Role
# by role, not two totals: a run also turns answered roles back to "new" and adds ones it found, and either would hide it.
QUEUE_BEFORE="$HERE/queue-before.json"
roles_dealt() { python3 -c 'import json,sys
def load(p):
    d = {}
    for r in json.load(open(p, encoding="utf-8")).get("roles", []):
        url = str(r.get("posting_url") or r.get("url") or "").strip()
        d[url or (r.get("company"), r.get("title"))] = str(r.get("status") or "")
    return d
try: was, now = load(sys.argv[1]), load(sys.argv[2])
except Exception: print(0); sys.exit()
print(sum(1 for k, v in now.items() if v not in ("", "new") and v != was.get(k)))' "$QUEUE_BEFORE" "$WS/applications/_search/x-queue.json" 2>/dev/null; }
queue_before() { local q="$WS/applications/_search/x-queue.json"; rm -f "$QUEUE_BEFORE"; if [ -f "$q" ]; then cp "$q" "$QUEUE_BEFORE" 2>/dev/null; else print -r -- '{"roles": []}' > "$QUEUE_BEFORE"; fi; }
# Stopped because the browser could not be reached: the watcher starts this run again.
browser_gone() { grep -qiE "RUN-STOPPED: browser|RUN-STOPPED: chrome|extension is not connected|Chrome (is|was) not (reachable|connected)|Chrome wasn't connected" <(tail -15 "$LOG"); }
record_sent() {   # record_sent <exit status of the run>
  [ "$KIND" = "--apply" ] || return 0
  local after cap; after="$(sent_today)"; [ -n "$SENT_BEFORE" ] && [ -n "$after" ] || return 0
  cap="${GOAL:-$(python3 -c 'import json,sys
try: print(int(json.load(open(sys.argv[1]))["pacing"]["daily_cap"]))
except Exception: print(60)' "$WS/profile/config.json" 2>/dev/null)}"
  local left moved stopped; left="$(roles_left)"; moved="$(roles_dealt)"; rm -f "$QUEUE_BEFORE"
  stopped=false; browser_gone && stopped=true
  print -r -- "{\"ended\": $(date +%s), \"status\": $1, \"sent\": $((after - SENT_BEFORE)), \"today\": $after, \"cap\": ${cap:-60}, \"low\": ${LOW:-0}, \"left\": ${left:-0}, \"moved\": ${moved:-0}, \"stopped\": $stopped}" > "$HERE/last-apply.json.new" && mv "$HERE/last-apply.json.new" "$HERE/last-apply.json"
  print -r -- "sent this run: $((after - SENT_BEFORE)); today: $after of ${cap:-60}" >> "$LOG"
}
# One setting from the board's Settings page: setting <dotted.key> <default>. Prints True, False or the value.
setting() { python3 -c 'import json,sys
try:
    v=json.load(open(sys.argv[1]))
    for k in sys.argv[2].split("."): v=v[k]
    print(v)
except Exception: print(sys.argv[3])' "$BOARD/settings.json" "$1" "$2" 2>/dev/null; }

[ -n "$WS" ] && [ -d "$WS" ] || { finish 1 "Run ($KIND) skipped: the workspace folder was not found (${WS:-not set}). Run \"npm run runs -- install\" again from the folder."; exit 1; }
cd "$WS" || { finish 1 "Run ($KIND) skipped: the workspace folder could not be opened. Allow Grind (or Terminal, if your runs use it) to read it in System Settings, Privacy and Security."; exit 1; }

# The Claude account this run uses, written to the log so the watcher knows whose limit a failure was. Someone with two
# accounts has two limits; a limit on one does not hold runs on the other.
ACCOUNT="$("$CLAUDE" auth status 2>/dev/null | python3 -c 'import sys,json; print(json.load(sys.stdin).get("email",""))' 2>/dev/null)"
print -r -- "account: ${ACCOUNT:-unknown}" >> "$LOG"
print -r -- "kind: $KIND  model: $RUN_MODEL  workspace: $WS" >> "$LOG"

# Settings on the board: a kind of run turned off there does not start. No settings file, or no entry, means on (the
# installer only schedules the kinds you chose).
case "$KIND" in --apply) SET_KIND=apply ;; --search|--feeds) SET_KIND=search ;; --linkedin) SET_KIND=linkedin ;; --sites) SET_KIND=sites ;; --wrapup) SET_KIND=skipped ;; *) SET_KIND="" ;; esac
if [ -n "$SET_KIND" ] && [ "$(setting "runs.$SET_KIND" True)" = "False" ]; then
  print -r -- "Not started: $SET_KIND runs are turned off in Settings on the board." >> "$LOG"
  finish 0 "Run ($KIND) not started: $SET_KIND runs are off in Settings."; exit 0
fi
MAIL_ON="$(setting mail.reading False)"

# X bookmarks: off until you turn it on (Settings, or npm run bookmarks -- on). This run reads the folders you named.
# With the reading off, paused by an earlier run, or no folder named, the run ends here and Claude is not started.
FOLDER_LINES=""
if [ "$KIND" = "--bookmarks" ]; then
  FOLDER_LINES="$(node "$WS/kit/runs/bookmarks.mjs" next --board "$BOARD" 2>>"$LOG" | python3 -c 'import json,sys
for f in json.load(sys.stdin): print("  - " + json.dumps(f, ensure_ascii=False))' 2>/dev/null)"
  if [ -z "$FOLDER_LINES" ]; then
    print -r -- "Not started: X bookmarks reading is off, or no folder is named. Settings on the board, or: npm run bookmarks -- guide" >> "$LOG"
    finish 0 "Bookmark Reader not started: the reading is off in Settings, or no folder is named."; exit 0
  fi
  print -r -- "x-folders: ${FOLDER_LINES//$'\n'/;}" >> "$LOG"
fi

# Job sites: this run reads the sites you added that are on, at most a few a run, least recently read first. With none
# on, the run ends here and Claude is not started.
SITES_JSON=""; SITE_LINES=""; SITE_IDS=()
if [ "$KIND" = "--sites" ]; then
  SITES_JSON="$(node "$WS/kit/runs/sites.mjs" next --board "$BOARD" 2>>"$LOG")"
  SITE_LINES="$(print -r -- "$SITES_JSON" | python3 -c 'import json,sys
for s in json.load(sys.stdin): print("  - %s (site id %s): %s" % (s["name"], s["id"], s["url"]))' 2>/dev/null)"
  SITE_IDS=(${(f)"$(print -r -- "$SITES_JSON" | python3 -c 'import json,sys
for s in json.load(sys.stdin): print(s["id"])' 2>/dev/null)"})
  if [ -z "$SITE_LINES" ]; then
    print -r -- "Not started: no job site is on. Add one on the board's Settings page, or with: npm run sites -- add" >> "$LOG"
    finish 0 "Site Reader not started: no job site is on in Settings."; exit 0
  fi
  print -r -- "job-sites: ${SITE_IDS[*]}" >> "$LOG"
fi

# A 5-hour usage limit the watcher saw is still in force: wait it out (up to 25 minutes) rather than start a run that
# dies in seconds. Further away: the log carries the limit line, so the watcher starts this kind again when it resets.
# limit-until holds the reset time on its first line and the account on its second. Only a 5-hour limit holds a run: a
# reset further off is a weekly limit or a stale file, and is ignored, because you may clear a weekly limit yourself
# (another account, an upgrade) long before its date.
if [ "$KIND" != "--feeds" ] && [ "$KIND" != "--test" ] && [ -s "$HERE/limit-until" ]; then
  LIMIT_ACCOUNT="$(sed -n 2p "$HERE/limit-until" 2>/dev/null)"
  if [ -n "$LIMIT_ACCOUNT" ] && [ -n "$ACCOUNT" ] && [ "$LIMIT_ACCOUNT" != "$ACCOUNT" ]; then
    print -r -- "$(date +%H:%M:%S) the usage limit is on another account; this run starts" >> "$LOG"
    UNTIL=0; KEEP_LIMIT=1
  else
    UNTIL="$(python3 -c 'import sys,datetime as dt; t=dt.datetime.strptime(open(sys.argv[1]).readline().strip(),"%Y-%m-%d %H:%M"); print(int((t-dt.datetime.now()).total_seconds()))' "$HERE/limit-until" 2>/dev/null || echo 0)"
  fi
  if [ "$UNTIL" -gt 18900 ]; then
    print -r -- "$(date +%H:%M:%S) limit-until is more than 5 hours off (a weekly limit or a stale file); not held by it" >> "$LOG"
    UNTIL=0
  fi
  if [ "$UNTIL" -gt 1500 ]; then
    WHEN="$(python3 -c 'import sys,datetime as dt; t=dt.datetime.strptime(open(sys.argv[1]).readline().strip(),"%Y-%m-%d %H:%M"); print(t.strftime("%b %-d at %-I:%M") + t.strftime("%p").lower())' "$HERE/limit-until")"
    # The date goes in the line, or the watcher reads it as the next such hour.
    print -r -- "Not started: you've hit your usage limit · resets $WHEN. The watcher starts this run again then." >> "$LOG"
    finish 1 "Run ($KIND, $STAMP) not started: Claude's usage limit is in force until $WHEN. It starts again then."; exit 1
  elif [ "$UNTIL" -gt 0 ]; then
    print -r -- "$(date +%H:%M:%S) waiting $UNTIL s for Claude's usage limit to reset" >> "$LOG"; sleep "$UNTIL"; sleep 90
  fi
  [ -n "$KEEP_LIMIT" ] || rm -f "$HERE/limit-until"
fi

# Mail (only when mail reading is on in Settings): clear rejections are logged before the run, even when the run is
# then deferred, and careers pages named in verified company mail become sources. Nothing is opened or sent here.
if [ "$KIND" != "--test" ] && [ "$MAIL_ON" = "True" ]; then
  detach python3 "$SKILLS/job-applications/scripts/auto-intake.py" --workspace "$WS" --inbox "$INBOX" >> "$LOG" 2>&1
  detach python3 "$SKILLS/job-applications/scripts/mail-leads.py" --workspace "$WS" --inbox "$INBOX" >> "$LOG" 2>&1
fi

# Job feeds: a script, so no Claude session, no browser and no waiting for other runs.
if [ "$KIND" = "--feeds" ]; then
  detach npm run -s discover -- --write-boards >> "$LOG" 2>&1
  STATUS=$?
  LEADS="$(grep -oE '[0-9]+ (leads|roles)' "$LOG" | tail -1)"
  # Prepared ahead (19 Nov 2026): the best new roles get their posting saved and a provisional score by rule, so Apply
  # starts at the CV and form. No Claude, no browser; a failure here never fails the Feed Reader.
  [ $STATUS -eq 0 ] && { [ -f "$WS/skills/job-applications/scripts/prepare-ahead.mjs" ] && detach npm run -s prepare-ahead -- --write >> "$LOG" 2>&1 || print -r -- "prepare-ahead failed; the feeds were read" >> "$LOG"; }
  PREP="$(grep -oE 'prepare-ahead: [0-9]+ prepared' "$LOG" | tail -1 | grep -oE '[0-9]+')"
  # Closed jobs leave the board: the postings behind the open cards are asked, the ones past their day first, and the
  # board is drawn again. No Claude, no browser; it never fails the run.
  CP="$SKILLS/job-applications/scripts/closed-postings.mjs"
  [ -f "$CP" ] && { detach node "$CP" --workspace "$WS" --dir "$BOARD" --write >> "$LOG" 2>&1 && detach node "$SKILLS/answer-board/scripts/intake.mjs" --workspace "$WS" --dir "$BOARD" --sync >> "$LOG" 2>&1 || print -r -- "closed-postings failed; the feeds were read" >> "$LOG"; }
  GONE="$(grep -oE '[0-9]+ role\(s\) marked expired' "$LOG" | tail -1 | grep -oE '^[1-9][0-9]*')"
  if [ $STATUS -ne 0 ]; then finish $STATUS "Feed Reader failed (exit $STATUS). Log: $LOG"; else finish 0 "Feed Reader read the feeds${LEADS:+: $LEADS}${PREP:+; $PREP prepared ahead}${GONE:+; $GONE closed, taken off the board}."; fi
  exit $STATUS
fi

# Which kinds need the browser comes from the catalogue; a missing catalogue means every kind does.
NEEDS_BROWSER="$(python3 -c 'import json,sys
try: print(next(k for k in json.load(open(sys.argv[1]))["kinds"] if k["flag"]==sys.argv[2])["browser"])
except Exception: print(True)' "$HERE/catalogue.json" "$KIND" 2>/dev/null)"
[ "$KIND" = "--test" ] && NEEDS_BROWSER=True
# Which agent does the run (the board's Settings, each run's sheet; the person's choice, 17 Nov 2026). Claude, unless the
# person chose Codex for a kind that needs no browser and Codex is on this Mac.
RUN_ID="$(python3 -c 'import json,sys
try: k=next(k for k in json.load(open(sys.argv[1]))["kinds"] if k["flag"]==sys.argv[2]); print(k.get("setting") or k["id"])
except Exception: print("")' "$HERE/catalogue.json" "$KIND" 2>/dev/null)"   # the board's name for the run (Day Wrap-up is "skipped")
RUN_AGENT="$(setting "runAgents.${RUN_ID:-none}" claude)"
# Low-power mode (the board's Settings page, runs.lowPower; what it changes is in catalogue.json and in prompts/apply.md,
# section 10b). LOW is how many applications this run may finish, or empty when the mode is off; LOW_MODEL the lighter
# model for this kind, or empty. Only a heavier model is replaced, so a lighter one chosen at install stays.
LOW=""; LOW_MODEL=""; LEAN_ARGS=()
read -r LOW LOW_MODEL <<< "$(python3 -c 'import json,sys
def load(p):
    try: return json.load(open(p))
    except Exception: return {}
cat, cfg, runs, flag = load(sys.argv[1]).get("low_power") or {}, load(sys.argv[2]), load(sys.argv[3]).get("runs") or {}, sys.argv[4].lstrip("-")
on = runs["lowPower"] if isinstance(runs.get("lowPower"), bool) else (cat.get("on_by_default") or {}).get(cfg.get("plan")) is True
if cat and on:
    n = runs.get("perApplyRun"); n = n if type(n) is int and n in (cat.get("per_apply_run") or []) else cat.get("default_per_run", 2)
    print(n, cat.get("model", "") if flag in (cat.get("kinds") or []) else "")' "$HERE/catalogue.json" "$CFG" "$BOARD/settings.json" "$KIND" 2>/dev/null)"
if [ -n "$LOW" ]; then
  [ -n "$LOW_MODEL" ] && case "$RUN_MODEL" in *opus*|*fable*) RUN_MODEL="$LOW_MODEL" ;; esac
  # The folder's own CLAUDE.md, skills and settings still load; the person's plugins, hooks and connectors do not. The
  # browser comes with --chrome either way (checked 13 Dec 2026: 25,600 tokens at the start instead of 51,500).
  # kit/install.sh links Grind's skills into the person's own ~/.claude, which such a run does not read, so they are
  # linked in this folder too. If one cannot be, the person's own level is read after all: no run goes without a skill.
  LEAN_ARGS=(--setting-sources project,local --strict-mcp-config)
  mkdir -p "$WS/.claude/skills" 2>/dev/null
  SKILL_FILES=("$WS"/skills/*/SKILL.md(N) "$WS"/skills/*/*/SKILL.md(N)); [ ${#SKILL_FILES} -gt 0 ] || LEAN_ARGS=(--strict-mcp-config)
  for f in "${SKILL_FILES[@]}"; do
    d="${f:h}"; t="$WS/.claude/skills/${d:t}"; [ -e "$t" ] || { [ -L "$t" ] && rm -f "$t"; ln -s "../../${d#$WS/}" "$t" 2>/dev/null; }
    [ -f "$t/SKILL.md" ] || { LEAN_ARGS=(--strict-mcp-config); print -r -- "low power: ${d:t} could not be linked in .claude/skills, so this run also reads your own Claude settings" >> "$LOG"; }
  done
  print -r -- "low power: on, at most $LOW applications in an Apply run, model $RUN_MODEL" >> "$LOG"
fi
CODEX="${GRIND_CODEX:-$(cfg codex)}"; for c in "$(command -v codex 2>/dev/null)" "$HOME/.local/share/fnm/aliases/default/bin/codex" /opt/homebrew/bin/codex /usr/local/bin/codex; do [ -x "$CODEX" ] || CODEX="$c"; done; [ -x "$CODEX" ] || CODEX=""

# Runs share your Claude plan, your files and the browser, so a run that starts while another is still going waits
# for it: every 30 seconds for up to 20 minutes, then it ends with exit 3 and the watcher starts it again later.
other_run() { python3 - "$RUNS" "$$" <<'PY'
import os, re, sys
runs, me = sys.argv[1], sys.argv[2]
open_runs = {}
for line in open(runs).readlines()[-80:]:
    m = re.search(r" (start|end) kind=(\S+) pid=(\d+)", line)
    if m and m.group(3) != me and m.group(2) != "--feeds":
        if m.group(1) == "start": open_runs[m.group(3)] = True
        else: open_runs.pop(m.group(3), None)
def alive(p):
    try: os.kill(int(p), 0); return True
    except OSError: return False
sys.exit(0 if any(alive(p) for p in open_runs) else 1)
PY
}
if [ "$KIND" != "--test" ]; then
  for i in {1..40}; do other_run || break; sleep 30; done
  if other_run; then WHY="another run was still going after 20 minutes"; finish 3 "Run ($KIND) deferred: another run was still going after 20 minutes. It will start again in about 10 minutes."; exit 3; fi
fi
# A chat session that uses the browser writes an end time (epoch seconds) to pause-until; a run that needs the browser
# is deferred until then and retried by the watcher, so two sessions never share it.
PAUSE="$HERE/pause-until"
if [ "$KIND" != "--test" ] && [ "$NEEDS_BROWSER" = "True" ] && [ -f "$PAUSE" ] && [ "$(date +%s)" -lt "$(cat "$PAUSE" 2>/dev/null || echo 0)" ]; then
  if [ "$(sed -n 2p "$HERE/hold" 2>/dev/null)" = interview ] && [ "$(sed -n 1p "$HERE/hold" 2>/dev/null)" = "$(cat "$PAUSE")" ]; then   # the interview's own hold: quiet
    QUIET=1; finish 3 "Run ($KIND) waits for your interview, until $(date -r "$(cat "$PAUSE")" +%H:%M). It starts again after it; nothing is lost."; exit 3
  fi
  WHY="a chat session was using the browser until $(date -r "$(cat "$PAUSE")" +%H:%M)"; finish 3 "Run ($KIND) deferred: a chat session is using the browser until $(date -r "$(cat "$PAUSE")" +%H:%M). It will start again in about 10 minutes."; exit 3
fi
# An interview on the board with a time: no tab opens while you are on a call or sharing your screen. A run that needs
# the browser and would still be going half an hour before it starts does not start: it puts a hold on until half an
# hour after the interview's hour and ends quietly; the watcher keeps it, with no retry spent, and starts it after.
iv_hold() { local cur="$(cat "$HERE/pause-until" 2>/dev/null)"; { [[ "$cur" == <-> ]] && [ "$cur" -ge "$1" ]; } || print -r -- "$1" > "$HERE/pause-until"; print -r -- "$1"$'\n'"interview" > "$HERE/hold"; }
case "$KIND" in --act) IV_LEAD=30 ;; --apply|--queued) IV_LEAD=45 ;; --linkedin) IV_LEAD=75 ;; *) IV_LEAD=60 ;; esac
IV_ON="$([ "$KIND" != "--test" ] && [ "$NEEDS_BROWSER" = "True" ] && node "$SKILLS/answer-board/scripts/calendar.mjs" --busy --dir "$BOARD" --lead "$IV_LEAD" 2>/dev/null)"
if [ -n "$IV_ON" ]; then iv_hold "${IV_ON%%$'\t'*}"; QUIET=1; finish 3 "Run ($KIND) waits for your interview with ${IV_ON#*$'\t'}. It starts again after it; nothing is lost."; exit 3; fi

# The browser the person chose for runs (the board's Settings, Browsers). The run does not start while Claude is seen
# connected in another browser and not in the chosen one: the watcher tries again about every 10 minutes. You are told
# once for each slot: the first try says it, its retries only write it in their own log. No choice, a chosen browser
# that is gone, or nothing seen, stops nothing. The tidying of tabs is told the browser too (GRIND_BROWSER): it goes
# where the run works, also when profile/config.json still names a browser that can no longer be used.
RUN_IN=""; RUN_LOST=""; unset GRIND_BROWSER; BROWSER_SAYS="$([ "$KIND" != "--test" ] && [ "$NEEDS_BROWSER" = "True" ] && node "$SKILLS/answer-board/scripts/browsers.mjs" --runs --dir "$BOARD" 2>/dev/null)"
case "$BROWSER_SAYS" in
  go$'\t'*) RUN_IN="$(print -r -- "$BROWSER_SAYS" | cut -f2)"; export GRIND_BROWSER="$RUN_IN" ;;
  gone$'\t'*) RUN_LOST="$(print -r -- "$BROWSER_SAYS" | cut -f2)"; RUN_AT="$(print -r -- "$BROWSER_SAYS" | cut -f3)"; [ -n "$RUN_AT" ] && export GRIND_BROWSER="${RUN_AT%%, *}" ;;
  stop$'\t'*) TOLD="$HERE/browser-told$KIND"; if [ -n "$RETRY" ] && [ -n "$(find "$TOLD" -mmin -180 2>/dev/null)" ]; then QUIET=log; else : > "$TOLD"; fi
    HELD=browser; WHY="$(print -r -- "$BROWSER_SAYS" | cut -f3)"; finish 3 "Run ($KIND) waits: $WHY. It tries again every 10 minutes for about an hour."; exit 3 ;;
esac

# Tabs: before and after a browser run, tabs on postings already applied to, second tabs on one posting and blank tabs
# beside job tabs are closed, in every window of the browser the run works in (else the one named in profile/config.json). Never the tab in front.
SWEEP_TABS() { [ -z "$GRIND_DRY" ] && [ "$NEEDS_BROWSER" = "True" ] && [ "$KIND" != "--test" ] && detach python3 "$SKILLS/job-applications/scripts/tab-sweep.py" --workspace "$WS" --close >> "$LOG" 2>&1; }
SWEEP_TABS
# Nothing left behind: before an application or end-of-day run, every role decided on but not sent gets a queue status
# the run acts on. Report: applications/_search/<today>-leftovers.md.
if [ "$KIND" = "--apply" ] || [ "$KIND" = "--wrapup" ]; then
  detach node "$SKILLS/job-applications/scripts/leftovers.mjs" --workspace "$WS" --write --notify >> "$LOG" 2>&1
fi

# Checks that need no judgement run here, not inside Claude: the gate, the coverage map and the lessons re-ranking,
# written to applications/_search/<today>-prerun.md and <today>-coverage.json for the run to read. Fewer minutes and
# less usage per run, and nothing lost when a run stops on a limit.
if [ "$KIND" != "--test" ]; then
  mkdir -p "$WS/applications/_search"
  PRE="$WS/applications/_search/$(date +%F)-prerun.md"; COV="$WS/applications/_search/$(date +%F)-coverage.json"
  { print -r -- "# Pre-run checks, $(date '+%F %H:%M') ($KIND). Written by the run script; the run reads this instead of running the commands."
    for A in search submit auto-submit; do print -r -- ""; print -r -- "## Gate: $A (npm run gate -- --action $A)"; detach npm run -s gate -- --action $A 2>&1; print -r -- "exit: $?"; done
    print -r -- ""; print -r -- "## Coverage (npm run coverage -- --json, saved as $(basename "$COV"))"
    detach npm run -s coverage -- --json > "$COV.tmp" 2>/dev/null && mv "$COV.tmp" "$COV" && print -r -- "saved" || print -r -- "coverage failed: run npm run coverage -- --json yourself"
    print -r -- ""; print -r -- "## Lessons (npm run lessons)"; detach npm run -s lessons 2>&1
  } > "$PRE.tmp" 2>&1 && mv "$PRE.tmp" "$PRE"
fi

FILE=""
[ "$KIND" = "--apply" ] && FILE=kit/runs/prompts/apply.md
[ "$KIND" = "--search" ] && FILE=kit/runs/prompts/search.md
[ "$KIND" = "--linkedin" ] && FILE=kit/runs/prompts/linkedin.md
[ "$KIND" = "--sites" ] && FILE=kit/runs/prompts/sites.md
[ "$KIND" = "--bookmarks" ] && FILE=kit/runs/prompts/bookmarks.md
[ "$KIND" = "--wrapup" ] && FILE=kit/runs/prompts/wrap-up.md
# A run on Codex follows its own instructions (it may write only to its own folder); a kind without them stays on Claude.
if [ "$RUN_AGENT" = "codex" ]; then
  # A quote or backslash in a path would bend Codex's permission rules (they are written as TOML strings): stay on Claude.
  if [ -n "$FILE" ] && [ -f "$WS/${FILE%.md}-codex.md" ] && [ "$NEEDS_BROWSER" != "True" ] && [ -n "$CODEX" ] && [[ "$WS$HOME$HERE" != *[\"\\]* ]] && "$CODEX" --version > /dev/null 2>&1; then FILE="${FILE%.md}-codex.md"
  else print -r -- "agent: Codex was chosen, but this run needs the browser, has no Codex instructions, Codex does not start on this Mac, or a folder name has a quote or backslash; Claude runs it" >> "$LOG"; RUN_AGENT=claude; fi
fi
PROMPT=""
if [ -n "$FILE" ]; then
  for try in 1 2 3; do
    PROMPT="$(cat "$WS/$FILE" 2>>"$LOG")"
    [ -n "$PROMPT" ] && break
    print -r -- "$(date +%H:%M:%S) could not read $FILE (try $try)" >> "$LOG"
    sleep 20
  done
  # A copy of each set of instructions is kept beside this script, refreshed on every good read, so a drive that
  # is slow to wake runs the last good instructions instead of failing.
  CACHE="$HERE/prompts/${FILE:t}"
  if [ -n "$PROMPT" ]; then mkdir -p "$HERE/prompts"; print -r -- "$PROMPT" > "$CACHE"
  elif [ -s "$CACHE" ]; then PROMPT="$(cat "$CACHE")"; print -r -- "$(date +%H:%M:%S) could not read $FILE; using the saved copy" >> "$LOG"; fi
fi
[ "$KIND" = "--test" ] && PROMPT="Test of a scheduled run. Call the browser tool that lists the open tabs, then print one line: 'Browser OK, N tabs'. Do nothing else."
if [ -z "$PROMPT" ]; then finish 2 "Run ($KIND) failed: its instructions ($FILE) could not be read after 3 tries. It will be retried every 10 minutes."; exit 2; fi

# What you chose on the board's Settings page is told to the run, and wins over the numbers in its instructions.
if [ "$KIND" != "--test" ]; then
  GOAL="$(setting dailyGoal "")"; case "$GOAL" in ''|*[!0-9]*) GOAL="" ;; esac
  [ -n "$GOAL" ] && { [ "$GOAL" -lt 5 ] || [ "$GOAL" -gt 120 ]; } && GOAL=""
  onoff() { [ "$(setting "$1" False)" = "True" ] && print -r -- "ON" || print -r -- "OFF"; }
  PROMPT="$PROMPT

## Settings for this run (from the board's Settings page; these win over anything above)
- Daily cap: ${GOAL:-the pacing.daily_cap in profile/config.json} submissions per calendar day across all runs.
- Mail reading: $([ "$MAIL_ON" = "True" ] && print -r -- "ON" || print -r -- "OFF. Skip every step that reads the inbox folder; never open the mailbox.")
- LinkedIn connection invites: $(onoff linkedin.invites)
- LinkedIn hiring-team messages: $(onoff linkedin.messages)
- LinkedIn Easy Apply: $(onoff linkedin.easyApply)
A LinkedIn action that is OFF is never done in this run, whatever else these instructions say."
  [ -n "$LOW" ] && PROMPT="$PROMPT
- Low-power mode: ON, at most $LOW $([ "$LOW" = 1 ] && print -r -- application || print -r -- applications) in an Apply run. $(case "$KIND" in --apply) print -r -- 'Follow `kit/runs/prompts/apply.md`, section 10b: it replaces the steps it names.' ;; --wrapup) print -r -- 'What it changes for this run is at the top of your steps.' ;; *) print -r -- 'It changes none of the steps of this run.' ;; esac)"
  [ -n "$RUN_IN" ] && PROMPT="$PROMPT
- Browser: $RUN_IN, the person's choice. When the browser tools offer more than one browser, pick $RUN_IN and work in no other."
  [ -n "$RUN_LOST" ] && PROMPT="$PROMPT
- Browser: $RUN_LOST, the person's choice, cannot be used now (it is gone, or Claude's extension is not in it). Work where Claude is connected${RUN_AT:+ ($RUN_AT)}, whatever profile/config.json names."
  [ -n "$SITE_LINES" ] && PROMPT="$PROMPT
- Job sites for this run (read these and no other job site):
$SITE_LINES"
  [ -n "$FOLDER_LINES" ] && PROMPT="$PROMPT
- X bookmark folders for this run (read these and nothing else on X):
$FOLDER_LINES"
  print -r -- "settings: cap=${GOAL:-config} mail=$MAIL_ON invites=$(onoff linkedin.invites) messages=$(onoff linkedin.messages) easy-apply=$(onoff linkedin.easyApply)" >> "$LOG"
fi

# What a run may do. Pages, postings and mail are read by Claude, and any of them may try to give it orders, so a run
# cannot run code of its own making: only the kit's own scripts (npm run, and node or python3 on files under kit/, skills/
# and scripts/), two fixed uses of curl, and a few read-only shell commands. It may not change Grind's own files, so it
# cannot plant a script there and then run it. What it writes is the person's work: applications, profile, data, the board.
ALLOWED=(Read Write Edit Glob Grep Skill ToolSearch WebSearch WebFetch 'Bash(npm run *)' 'Bash(node kit/*)' 'Bash(node skills/*)' 'Bash(node scripts/*)' 'Bash(python3 skills/*)' 'Bash(curl -sIL *)' 'Bash(curl -s https://rdap.org/domain/*)' 'Bash(cp *)' 'Bash(mkdir *)' 'Bash(ls *)' 'Bash(cat *)' 'Bash(grep *)' 'Bash(sed -n *)' 'Bash(date *)' 'Bash(sleep *)' 'Bash(echo *)')
# Edit(...) rules cover every tool that changes a file; Claude ignores Write(...) rules here and says so, so none is listed.
DENIED=('Edit(kit/**)' 'Edit(skills/**)' 'Edit(scripts/**)' 'Edit(package.json)' 'Edit(CLAUDE.md)' 'Bash(cp * kit/*)' 'Bash(cp * skills/*)' 'Bash(cp * scripts/*)' 'Bash(node -e *)' 'Bash(node --eval *)' 'Bash(node -p *)' 'Bash(python3 -c *)')
BROWSER_ARGS=()
if [ "$NEEDS_BROWSER" = "True" ]; then ALLOWED+=(mcp__claude-in-chrome); BROWSER_ARGS=(--chrome); fi
# Its own session, with no terminal. Every run is fixed to one model, so changing the model in a chat never changes
# the runs.
# How the run is paid for (the board's Settings page, Claude). On the plan, no API key is passed on, whatever the shell
# holds, so nothing is billed by surprise. Pay per use: the person's own key is read from the Keychain for this one
# command, and the run stops when it has spent the cap. With pay per use chosen but no key found, the run uses the plan.
PAY_KEY=""; PAY_ARGS=()
if [ "$RUN_AGENT" != "codex" ] && [ "$KIND" != "--test" ] && [ "$(setting claude.billing plan)" = "api" ]; then
  PAY_KEY="$(/usr/bin/security find-generic-password -s "${GRIND_KEY_SERVICE:-Grind Source Anthropic API key}" -a grind -w 2>/dev/null)"
  case "$PAY_KEY" in sk-ant-*) ;; *) PAY_KEY=""; print -r -- "pay: pay per use is chosen but no key is in the Keychain; this run uses the plan" >> "$LOG" ;; esac
fi
# Everything above this line in the log is the start-up's own; what Claude prints comes after it (finished_log in watch.py).
print -r -- "$(date +%H:%M:%S) the work starts" >> "$LOG"
if [ "$RUN_AGENT" = "codex" ]; then
  # Codex cannot change this folder, and cannot read the person's home folder, other drives or the workspace's private/
  # folder (grind #1474, 19 Nov 2026: with the network on, a page could otherwise talk it into reading home files or
  # Keychain items and sending them out). Its permission profile (read-only base) denies the home folder, /Volumes and the temp folders
  # (the board keeps chat replies there), lets it read the workspace (except private/), and write only a new folder of its own: not even the shared temp folders. Keychain reads fail
  # under it (checked: the security tool and Python both refused). It writes what it found there, and a kit script checks
  # each entry and adds it (17 Nov 2026: Codex writes only to its own folder). On the person's own ChatGPT sign-in, never a key.
  # Nobody is there to approve anything, so it never waits for approval; and the model is not shown the permission notes,
  # which made it refuse to read the workspace when /Volumes was denied around it (the sandbox still enforces every rule).
  CXDIR="$HERE/codex/$STAMP"; rm -rf "$CXDIR"; mkdir -p "$CXDIR"
  CMODEL="$(setting codex.model gpt-6-luna)"; case "$CMODEL" in gpt-6-luna|gpt-5.6-terra|gpt-5.6-luna) ;; *) CMODEL=gpt-6-luna ;; esac
  CXREAL="$(cd "$CXDIR" && pwd -P)"; mkdir -p "$CXREAL/tmp"   # its own temp folder: the shared ones are denied to it
  CXFS="{\"$HOME\"=\"deny\",\"/Volumes\"=\"deny\",\"/private/var/folders\"=\"deny\",\"/private/tmp\"=\"deny\",\"$WS\"=\"read\",\"$WS/private\"=\"deny\",\"$CXREAL\"=\"write\"}"
  print -r -- "agent: Codex ($CMODEL); it writes only to $CXDIR, then the kit imports what it found" >> "$LOG"
  detach /usr/bin/env -u OPENAI_API_KEY -u ANTHROPIC_API_KEY TMPDIR="$CXREAL/tmp/" TMPPREFIX="$CXREAL/tmp/zsh" "$CODEX" exec -m "$CMODEL" --ignore-user-config -c 'approval_policy="never"' -c 'include_permissions_instructions=false' -c "shell_environment_policy.set={TMPDIR=\"$CXREAL/tmp/\",TMPPREFIX=\"$CXREAL/tmp/zsh\"}" -c 'default_permissions="grind-scout"' -c 'permissions.grind-scout.extends=":read-only"' -c "permissions.grind-scout.filesystem=$CXFS" -c 'permissions.grind-scout.network.enabled=true' --skip-git-repo-check --ephemeral --disable computer_use --disable browser_use --disable apps --disable plugins --disable hooks --disable image_generation -C "$CXDIR" -- "$PROMPT
The workspace (read only for you) is: $WS
Your own folder, the only place you may write: $CXDIR" >> "$LOG" 2>&1
  STATUS=$?
  [ $STATUS -eq 0 ] && { node "$WS/kit/runs/import-roles.mjs" --from "$CXDIR" --workspace "$WS" >> "$LOG" 2>&1 || STATUS=$?; }
  find "$HERE/codex" -mindepth 1 -maxdepth 1 -mtime +7 -exec rm -rf {} + 2>/dev/null   # a week of Codex folders is kept for checking
elif [ -n "$PAY_KEY" ]; then
  CAP="$(setting claude.budget 2)"; case "$CAP" in 1|2|5|10|20) ;; *) CAP=2 ;; esac
  PAY_ARGS=(--max-budget-usd "$CAP"); print -r -- "pay: per use, capped at \$$CAP for this run" >> "$LOG"
  SENT_BEFORE=""; [ "$KIND" = "--apply" ] && { SENT_BEFORE="$(sent_today)"; queue_before; }
  ANTHROPIC_API_KEY="$PAY_KEY" detach "$CLAUDE" -p --model "$RUN_MODEL" "${LEAN_ARGS[@]}" "${BROWSER_ARGS[@]}" "${PAY_ARGS[@]}" --allowedTools "${ALLOWED[@]}" --disallowedTools "${DENIED[@]}" -- "$PROMPT" >> "$LOG" 2>&1
  STATUS=$?; record_sent $STATUS
else
  unset ANTHROPIC_API_KEY
  SENT_BEFORE=""; [ "$KIND" = "--apply" ] && { SENT_BEFORE="$(sent_today)"; queue_before; }
  detach "$CLAUDE" -p --model "$RUN_MODEL" "${LEAN_ARGS[@]}" "${BROWSER_ARGS[@]}" --allowedTools "${ALLOWED[@]}" --disallowedTools "${DENIED[@]}" -- "$PROMPT" >> "$LOG" 2>&1
  STATUS=$?; record_sent $STATUS
fi
PAY_KEY=""
SUMMARY="$(tail -5 "$LOG" | tr '\n' ' ' | tr -d '"' | cut -c1-220)"
if [ "$KIND" != "--test" ]; then
  # The board is refreshed here after every run, not inside Claude: role status, logos, and each space's data.
  B="$SKILLS/answer-board/scripts"
  mkdir -p "$BOARD/context" && install -m 600 "$WS/profile/facts.md" "$WS/profile/proof.md" "$BOARD/context/" >> "$LOG" 2>&1
  detach node "$B/intake.mjs" --workspace "$WS" --dir "$BOARD" --sync >> "$LOG" 2>&1
  [ -n "$GRIND_DRY" ] || detach node "$B/fetch-logos.mjs" --dir "$BOARD" >> "$LOG" 2>&1
  for S in leads interviews resume voice; do detach node "$B/$S.mjs" --workspace "$WS" --dir "$BOARD" --write >> "$LOG" 2>&1; done
  SWEEP_TABS
fi
# The browser could not be reached: the run stops at once by its instructions; exit 3 asks the watcher for a retry.
if [ $STATUS -eq 0 ] && grep -q "RUN-STOPPED: interview" <(tail -60 "$LOG"); then   # stopped before its next form for an interview
  IV_ON="$(node "$SKILLS/answer-board/scripts/calendar.mjs" --busy --dir "$BOARD" 2>/dev/null)"; [ -n "$IV_ON" ] && iv_hold "${IV_ON%%$'\t'*}"
  QUIET=1; finish 3 "Run ($KIND) stopped before its next form for your interview${IV_ON:+ with ${IV_ON#*$'\t'}}. It starts again after it."; exit 3
fi
if [ $STATUS -eq 0 ] && browser_gone; then
  WHY="it could not reach the browser"; finish 3 "Run ($KIND, $STAMP) could not reach the browser and stopped; nothing was sent. It will start again in about 10 minutes${RETRY:+ (attempt $((RETRY + 1)))}."
  exit 3
fi
# A job sites run that ended cleanly: its sites are marked read, so the next run takes the ones that have waited longest.
[ $STATUS -eq 0 ] && [ ${#SITE_IDS[@]} -gt 0 ] && node "$WS/kit/runs/sites.mjs" read "${SITE_IDS[@]}" --board "$BOARD" >> "$LOG" 2>&1
if [ $STATUS -ne 0 ]; then
  finish $STATUS "Run ($KIND, $STAMP) failed (exit $STATUS): ${SUMMARY:-no output}. Log: $LOG"
else
  finish 0 "${SUMMARY:-Run ($KIND) finished with no summary. Log: $LOG}"
fi
exit $STATUS
