#!/usr/bin/env python3
"""The watcher for scheduled runs. launchd starts it every 5 minutes (installed by "npm run runs -- install").

    python3 watch.py            # one check (the launchd call)
    python3 watch.py --status   # print what it knows: runs going, a limit in force, a hold
    python3 watch.py --hold 3   # a chat session keeps the browser for up to 3 hours; runs wait, none is lost
    python3 watch.py --release  # end the hold; the held runs start one at a time

What it does on each check:

- Failed runs. run.sh writes "start" and "end" lines to ~/Library/Logs/grind/runs.log. A run that started and whose
  process is gone with no "end", or that ended with an error, gets a notification and is started again 10 minutes
  after it ended, up to 6 times. A run whose log shows the work finished is recorded as finished, not retried.
- Usage limits. When Claude's 5-hour limit stopped a run, nothing is retried into the limit: the reset time goes into
  limit-until (run.sh reads it and waits), and after the reset the latest stopped application run is started again;
  a stopped search run only within 30 minutes of the reset, because the next one covers it. A weekly limit holds
  nothing: you may clear it yourself (another account, an upgrade) long before its date, so every run still starts at
  its own time, and you get one notice a day.
- Holds. During a hold, runs that could not start are kept, without spending their retries, and started after it.
- Mail reading. The mail watcher job is switched off while mail reading is off in Settings, and on again with it.
- The board. Every notice also goes to the board's activity feed, and runs-status.json in the board's folder says
  whether a limit or a hold is in force and when runs start again.
"""
import datetime as dt, json, os, re, subprocess, sys

HERE = os.path.dirname(os.path.abspath(__file__))
HOME = os.environ.get("GRIND_HOME") or os.path.expanduser("~")   # GRIND_HOME and GRIND_DRY are for the kit's own tests
DRY = bool(os.environ.get("GRIND_DRY"))
LOGS = os.path.join(HOME, "Library/Logs/grind")
RUNS_LOG = os.path.join(LOGS, "runs.log")
WATCH = os.path.join(HERE, "watchdog.json")
HOLD = os.path.join(HERE, "hold")
HELD = os.path.join(HERE, "held.json")
PAUSE = os.path.join(HERE, "pause-until")
LIMIT_FILE = os.path.join(HERE, "limit-until")
QUEUE = os.path.join(HERE, "launch-queue")
RUN = os.path.join(HERE, "run.sh")
RELOAD = os.path.join(HERE, "reload")   # jobs to load again once their run has ended (written by the installer)
LAUNCH_JOB = "com.grind.run.launch"
MAIL_JOB = "com.grind.mail"
RETRY_WITHIN = 60      # minutes since a failure ended: older ones are not restarted
RETRY_AFTER = 10       # minutes after the failed attempt ended
RETRY_MAX = 6          # retries per run
FIVE_HOURS = dt.timedelta(hours=5, minutes=15)   # a reset further off than this is a weekly limit
# Back-to-back application runs: a choice on the board's Settings page ("When application runs start": Timed or Back
# to back, runs.backToBack; nothing set means Timed). When an application run ends well, sent at least one application
# and the day's number is not reached, the next one starts CHAIN_AFTER minutes later instead of at its next time. A
# run that sent nothing is not followed, so no usage is spent on empty runs. run.sh writes LAST_APPLY.
LAST_APPLY = os.path.join(HERE, "last-apply.json")
CHAINED = os.path.join(HERE, "chained")
# Low-power mode (runs.lowPower): an Apply run ends after one to three applications and the next one starts fresh, so no
# run carries the pages of every form before it. The follow-ups belong to a timed start: they stop at about the number a
# normal run sends (per_start in catalogue.json), at the day's number, when no role is left, or outside the person's
# hours. With back to back chosen too, they go on to the day's number, as that choice says.
RELAY = os.path.join(HERE, "relay.json")   # {"slot": the timed start they follow, "runs": how many so far}
RELAY_AFTER = 2        # minutes: the gap between two submits is kept by the run itself, by the clock
CHAIN_AFTER = 10       # minutes after an application run ended
CHAIN_WITHIN = 60      # an end older than this is left to the next timed run


def read_json(path, default):
    try:
        with open(path) as f:
            return json.load(f)
    except (OSError, ValueError):
        return default


def write_json(path, value):
    tmp = f"{path}.tmp-{os.getpid()}"
    with open(tmp, "w") as f:
        f.write(json.dumps(value, indent=1) + "\n")
    os.replace(tmp, path)


CONFIG = read_json(os.path.join(HERE, "config.json"), {})
BOARD = CONFIG.get("board") or os.path.join(CONFIG.get("workspace") or HERE, "answer-board")
CLAUDE = CONFIG.get("claude") or os.path.join(HOME, ".local/bin/claude")
NAMES = {k["flag"]: k["name"].lower().rstrip("s") for k in read_json(os.path.join(HERE, "catalogue.json"), {}).get("kinds", [])}


def say(kind):
    return NAMES.get(kind, kind.lstrip("-") + " run")


def alive(pid):
    try:
        os.kill(int(pid), 0)
        return True
    except (OSError, ValueError):
        return False


def board(text):
    """The same line goes into the board's activity feed (newest first, 300 kept). The board never stops the watcher."""
    try:
        path = os.path.join(BOARD, "activity.json")
        feed = read_json(path, [])
        feed.insert(0, {"at": dt.datetime.now(dt.timezone.utc).strftime("%Y-%m-%dT%H:%M:%S.000Z"), "kind": "info", "text": text[:400]})
        write_json(path, feed[:300])
    except Exception:
        pass


def notify(text):
    board(text)
    if DRY:
        return
    safe = text.replace("\\", "").replace('"', "'")
    subprocess.run(["/usr/bin/osascript", "-e", f'display notification "{safe}" with title "Grind" sound name "Basso"'], check=False)


def launch(flag, retry=0):
    """Queue the run and let the launch job start it the same way as a timed run, so it can read the workspace folder
    (a shell this background job opens itself may not be allowed to). One line per kind: a kind already waiting is not
    queued again, so a launcher that is slow or stuck is never handed a pile of runs to start at once."""
    def queue():
        try:
            waiting = {l.split()[0] for l in open(QUEUE) if l.strip()}
        except OSError:
            waiting = set()
        if flag not in waiting:
            with open(QUEUE, "a") as q:
                q.write(f"{flag} {int(retry)}\n")
    if DRY:
        queue()
        return
    target = f"gui/{os.getuid()}/{LAUNCH_JOB}"
    if subprocess.run(["/bin/launchctl", "print", target], capture_output=True).returncode == 0:
        queue()
        subprocess.run(["/bin/launchctl", "kickstart", target], check=False)
        return
    env = f"RETRY={int(retry)} " if retry else ""
    subprocess.run(["/usr/bin/osascript", "-e", f'with timeout of 600 seconds\ntell application "Terminal" to do script "{env}zsh \'{RUN}\' {flag}; exit"\nend timeout'], check=False)


LIMIT = re.compile(r"hit your .{0,40}?limit.{0,40}?resets (?:([A-Z][a-z]{2}) (\d{1,2}),? at )?(\d{1,2})(?::(\d\d))?\s*(am|pm)", re.I)
MONTHS = {m: i + 1 for i, m in enumerate("jan feb mar apr may jun jul aug sep oct nov dec".split())}


def limit_reset(log, ended):
    """When Claude's usage limit stopped a run, the time it resets ("resets 8:40pm" for the 5-hour limit, "resets
    Nov 7 at 7pm" for a weekly one). None otherwise."""
    try:
        tail = open(log, errors="replace").read()[-4000:]
    except OSError:
        return None
    m = LIMIT.search(tail)
    if not m:
        return None
    mon, day = m.group(1), m.group(2)
    h, mi, ap = int(m.group(3)) % 12, int(m.group(4) or 0), m.group(5).lower()
    reset = ended.replace(hour=h + (12 if ap == "pm" else 0), minute=mi, second=0, microsecond=0)
    if mon and mon.lower() in MONTHS:
        try:
            reset = reset.replace(month=MONTHS[mon.lower()], day=int(day))
        except ValueError:
            return None
        return reset if reset > ended - dt.timedelta(days=1) else reset.replace(year=reset.year + 1)
    return reset if reset > ended - dt.timedelta(minutes=1) else reset + dt.timedelta(days=1)


ACCOUNT_LINE = re.compile(r"^account: (\S+@\S+)$", re.M)
_account = []


def log_account(log):
    try:
        head = open(log, errors="replace").read(4000)
    except OSError:
        return None
    m = ACCOUNT_LINE.search(head)
    return m.group(1) if m else None


def current_account():
    """The account the runs' Claude is signed in to now (claude auth status; no usage spent), read once per check."""
    if not _account:
        try:
            out = subprocess.run([CLAUDE, "auth", "status"], capture_output=True, text=True, timeout=30).stdout
            _account.append(json.loads(out).get("email") or None)
        except (OSError, ValueError, subprocess.SubprocessError):
            _account.append(None)
    return _account[0]


OWN_LINES = re.compile(r"^(auto-intake|mail-leads|leftovers|tab-sweep|agent|account|kind|settings|job-sites|x-folders|pay)\b|^(closing|would close): |^\d\d:\d\d:\d\d ")


def finished_log(log):
    """True when a run's log holds Claude's final message. claude -p prints only when it is done, so lines other than
    the start-up steps' mean the work finished, even if the window closed before the end line was written. Counted from
    the runner's "the work starts" line, since the start-up itself prints more than three."""
    try:
        lines = open(log, errors="replace").read().splitlines()
    except OSError:
        return False
    at = max((i for i, l in enumerate(lines) if re.match(r"\d\d:\d\d:\d\d the work starts$", l)), default=None)
    return at is not None and len([l for l in lines[at + 1:] if l.strip() and not OWN_LINES.match(l)]) >= 3


def deferred(log):
    """Why a run that ended with exit 3 had to wait, as the run wrote it (the last "deferred" line of its log), and
    whether it waits for the browser chosen in Settings. ("", False) for a log without such a line."""
    try:
        with open(log, errors="replace") as f:
            lines = f.read().splitlines()
    except OSError:
        return "", False
    for line in reversed(lines):
        m = re.match(r"\d\d:\d\d:\d\d deferred( \(browser\))?: (.+)", line)
        if m:
            return m.group(2).strip().rstrip(".").replace('"', "'"), bool(m.group(1))
    return "", False


def holding():
    try:
        return os.path.exists(HOLD) and int(open(PAUSE).read().strip()) > dt.datetime.now().timestamp()
    except (OSError, ValueError):
        return False


def hold(hours):
    until = int(dt.datetime.now().timestamp() + float(hours) * 3600)
    for p in (PAUSE, HOLD):
        with open(p, "w") as f:
            f.write(f"{until}\n")
    print(f"Hold on until {dt.datetime.fromtimestamp(until):%H:%M}: runs that start are deferred and kept for later.")


def release():
    for p in (HOLD, PAUSE):
        try:
            os.remove(p)
        except OSError:
            pass
    print(f"Hold released. {len(read_json(HELD, []))} held run(s) will start one at a time from the next check (every 5 minutes).")


def chain_due(now, last, settings, chained, queue, held=False, limited=False, going=False):
    """Whether the next application run should start now. Pure, so the kit's checks can call it."""
    runs = (settings or {}).get("runs") or {}
    if held or limited or going or queue or not last or runs.get("apply") is False or runs.get("backToBack") is not True:
        return False
    try:
        ended, status, sent, today, cap = int(last["ended"]), int(last["status"]), int(last["sent"]), int(last["today"]), int(last["cap"])
    except (KeyError, TypeError, ValueError):
        return False
    if status != 0 or sent < 1 or today >= cap or ended == chained:
        return False
    if dt.datetime.fromtimestamp(ended).date() != now.date():
        return False
    return CHAIN_AFTER <= (now.timestamp() - ended) / 60 <= CHAIN_WITHIN


def slot_of(now, times):
    """The timed start the follow-ups belong to: today's latest one that has passed, or the day itself before the first."""
    past = [t for t in sorted(times or []) if t <= now.strftime("%H:%M")]
    return f"{now:%Y-%m-%d} {past[-1] if past else 'start'}"


def in_hours(now, start, end):
    """Inside the hours the person chose for runs. No hours, or the same one twice, means all day."""
    if not start or not end or start == end:
        return True
    t = now.strftime("%H:%M")
    return start <= t < end if start < end else t >= start or t < end


def relay_due(now, last, settings, chained, queue, hours, relay, per_start=6, held=False, limited=False, going=False):
    """Whether low-power mode should start the next Apply run now. Pure, like chain_due. `hours` is {from, to, applyAt} from
    the installed config.json: this job may not be able to read the board's own copy, and unknown hours start nothing."""
    runs = (settings or {}).get("runs") or {}
    if held or limited or going or queue or not last or runs.get("apply") is False or runs.get("lowPower") is False:
        return False
    try:
        ended, status, today, cap = int(last["ended"]), int(last["status"]), int(last["today"]), int(last["cap"])
        low, left, did = int(last["low"]), int(last["left"]), max(int(last["sent"]), 0) + int(last["moved"])
    except (KeyError, TypeError, ValueError):
        return False
    if low < 1 or status != 0 or last.get("stopped") or did < 1 or left < 1 or today >= cap or ended == chained:
        return False
    if not isinstance(hours, dict) or "from" not in hours or "to" not in hours:
        return False
    if dt.datetime.fromtimestamp(ended).date() != now.date() or not in_hours(now, hours["from"], hours["to"]):
        return False
    if runs.get("backToBack") is not True or int(last["sent"]) < 1:   # going on past the start is for runs that send
        slot = slot_of(now, hours.get("applyAt"))
        so_far = int((relay or {}).get("runs") or 0) if (relay or {}).get("slot") == slot else 0
        if (so_far + 1) * low >= per_start:
            return False
    return RELAY_AFTER <= (now.timestamp() - ended) / 60 <= CHAIN_WITHIN


def chain(now):
    """Start the next application run when relay_due or chain_due says so. True when one was queued."""
    try:
        queue = [l for l in open(QUEUE) if l.strip()]
    except OSError:
        queue = []
    limited = paused = False
    try:
        t = dt.datetime.strptime(open(LIMIT_FILE).readline().strip(), "%Y-%m-%d %H:%M")
        limited = now < t <= now + FIVE_HOURS
    except (OSError, ValueError):
        pass
    try:
        paused = int(open(PAUSE).read().strip()) > now.timestamp()
    except (OSError, ValueError):
        pass
    going = any(r["exit"] is None and alive(r["pid"]) for r in read_runs().values())
    last = read_json(LAST_APPLY, None)
    last = last if isinstance(last, dict) else None
    settings, chained, stop = read_json(os.path.join(BOARD, "settings.json"), {}), read_json(CHAINED, None), {"held": holding() or paused, "limited": limited, "going": going}
    relay = read_json(RELAY, {})
    relay = relay if isinstance(relay, dict) else {}
    per_start = (read_json(os.path.join(HERE, "catalogue.json"), {}).get("low_power") or {}).get("per_start") or 6
    if relay_due(now, last, settings, chained, queue, CONFIG, relay, per_start, **stop):
        slot = slot_of(now, CONFIG.get("applyAt"))
        write_json(RELAY, {"slot": slot, "runs": (int(relay.get("runs") or 0) if relay.get("slot") == slot else 0) + 1})
    elif (last or {}).get("low") and not in_hours(now, CONFIG.get("from"), CONFIG.get("to")):
        return False   # a low-power run is not followed outside the person's hours, back to back or not
    elif not chain_due(now, last, settings, chained, queue, **stop):
        return False
    write_json(CHAINED, int(last["ended"]))
    launch("--apply")
    return True


def read_runs():
    try:
        lines = open(RUNS_LOG).read().splitlines()
    except OSError:
        return {}
    runs = {}
    for line in lines[-400:]:
        m = re.match(r"(\S+ \S+) (start|end) kind=(\S+) pid=(\d+) log=(\S+(?: \S+)*?)(?: (retry=\d+|exit=-?\d+))?$", line)
        if not m:
            continue
        when, what, kind, pid, log, extra = m.groups()
        key = (pid, log)
        if what == "start":
            runs[key] = {"when": when, "kind": kind, "pid": pid, "log": log, "retry": int(extra.split("=")[1]) if extra and extra.startswith("retry=") else 0, "exit": None}
        elif key in runs:
            runs[key]["exit"] = int(extra.split("=")[1]) if extra else 0
            runs[key]["ended"] = when
    return runs


def stamp(when):
    return dt.datetime.strptime(when, "%Y-%m-%d %H:%M:%S")


def catch_up(runs, busy):
    """After a hold: start the oldest held run whose kind has not run since, one per check. True when one started."""
    held = read_json(HELD, [])
    if not held or holding() or busy:
        return False
    latest = {}
    for h in held:
        if h["when"] >= latest.get(h["kind"], {"when": ""})["when"]:
            latest[h["kind"]] = h
    todo = [h for kind, h in latest.items() if not any(o["kind"] == kind and o["when"] > h["when"] and o["exit"] in (None, 0) for o in runs.values())]
    todo.sort(key=lambda h: h["when"])
    if todo:
        h = todo[0]
        notify(f'Catching up after the hold: starting the {h["when"][11:16]} {say(h["kind"])} now. {len(todo) - 1} more to follow.')
        launch(h["kind"], retry=h["retry"] + 1)
    write_json(HELD, todo[1:])
    return bool(todo)


def watchdog(now, status):
    runs = read_runs()
    handled = read_json(WATCH, [])
    busy = any(r["exit"] is None and alive(r["pid"]) for r in runs.values())
    acted = False
    for r in runs.values():
        tag = f'{r["pid"]}|{r["log"]}'
        if tag in handled:
            continue
        killed = r["exit"] is None and not alive(r["pid"])
        if killed and r["kind"] != "--feeds" and finished_log(r["log"]):
            with open(RUNS_LOG, "a") as f:
                f.write(f'{now:%Y-%m-%d %H:%M:%S} end kind={r["kind"]} pid={r["pid"]} log={r["log"]} exit=0\n')
            notify(f'The {r["when"][11:16]} {say(r["kind"])} finished its work, but its window closed before it recorded the end. Recorded now; no retry needed.')
            handled.append(tag)
            continue
        if not (killed or (r["exit"] not in (None, 0))):
            continue  # still going, or finished well
        if r["exit"] == 3 and holding():
            write_json(HELD, read_json(HELD, []) + [{"kind": r["kind"], "when": r["when"], "retry": r["retry"], "log": r["log"]}])
            handled.append(tag)
            continue  # kept for the catch-up after the hold, no retry spent
        ended = stamp(r.get("ended") or r["when"])
        since_end = (now - ended).total_seconds() / 60
        reset = limit_reset(r["log"], ended)
        if reset and reset - ended > FIVE_HOURS:
            # A weekly limit: no block is written and nothing waits for the date. One notice a day.
            status["weekly"] = {"kind": r["kind"], "at": r["when"], "resets": f"{reset:%Y-%m-%d %H:%M}"}
            mark = os.path.join(HERE, "weekly-limit-notified")
            try:
                told = open(mark).read().strip()
            except OSError:
                told = ""
            if told != f"{now:%Y-%m-%d}":
                notify(f'Claude\'s weekly limit stopped the {r["when"][11:16]} {say(r["kind"])}; it says it resets {reset:%a %-d %b at %H:%M}. Runs are not held: each one still starts at its own time and works as soon as your account can.')
                try:
                    with open(mark, "w") as f:
                        f.write(f"{now:%Y-%m-%d}\n")
                except OSError:
                    pass
            handled.append(tag)
            continue
        if reset:
            hit_by, now_on = log_account(r["log"]), current_account()
            if hit_by and now_on and hit_by != now_on:
                reset = ended   # the limit was on another account: for the one in use it is already lifted
            else:
                try:
                    with open(LIMIT_FILE, "w") as f:
                        f.write(f"{reset:%Y-%m-%d %H:%M}\n{hit_by or ''}\n")
                except OSError:
                    pass
                if now < reset:
                    status["limit"] = {"kind": r["kind"], "at": r["when"], "resets": f"{reset:%Y-%m-%d %H:%M}"}
                    if not os.path.exists(os.path.join(HERE, "limit-told")) or open(os.path.join(HERE, "limit-told")).read().strip() != f"{reset:%Y-%m-%d %H:%M}":
                        notify(f'Claude\'s 5-hour limit stopped the {r["when"][11:16]} {say(r["kind"])}. Runs start again at {reset:%H:%M}.')
                        with open(os.path.join(HERE, "limit-told"), "w") as f:
                            f.write(f"{reset:%Y-%m-%d %H:%M}\n")
            if now < reset + dt.timedelta(minutes=2):
                continue
            newer = any(o["kind"] == r["kind"] and o["when"] > r["when"] for o in runs.values())
            late = r["kind"] != "--apply" and (now - reset).total_seconds() > 30 * 60
            if newer or late or busy:
                if not busy:
                    handled.append(tag)
                continue
            notify(f'Claude\'s usage limit stopped the {r["when"][11:16]} {say(r["kind"])}; it reset at {reset:%H:%M}. Starting it again now.')
            launch(r["kind"], retry=r["retry"] + 1)
            busy = acted = True
            handled.append(tag)
            continue
        if since_end > RETRY_WITHIN and r["retry"] == 0:
            handled.append(tag)  # too old to retry, so no alert either
            continue
        waited, for_browser = deferred(r["log"]) if r["exit"] == 3 else ("", False)
        # A run that waits for the chosen browser has said so itself, once for its slot (run.sh): what is said about it
        # here goes to the Activity log, with no sound.
        tell = board if for_browser else notify
        why = {None: "stopped without finishing", 2: "could not read its instructions",
               3: f"had to wait: {waited}" if waited else "could not reach the browser or had to wait for another run"}.get(r["exit"], f'stopped with an error (exit {r["exit"]})')
        if r["retry"] >= RETRY_MAX:
            tell(f'The {r["when"][11:16]} {say(r["kind"])} {why}. Not restarted: tried {r["retry"] + 1} times. Log: {r["log"]}')
        elif since_end < RETRY_AFTER or busy:
            continue  # not yet, or another run is going; look again at the next check
        else:
            if r["retry"] == 0 and not for_browser:
                notify(f'The {r["when"][11:16]} {say(r["kind"])} {why}. Retrying every 10 minutes, up to {RETRY_MAX} times.')
            launch(r["kind"], retry=r["retry"] + 1)
            busy = acted = True
        handled.append(tag)
    write_json(WATCH, handled[-200:])
    # A hold that has ended leaves its file behind; remove it, so a later short pause (a chat session using the
    # browser for a few minutes) is not taken for a hold. The held runs are in the held file, not this one.
    if os.path.exists(HOLD) and not holding():
        try:
            os.remove(HOLD)
        except OSError:
            pass
    if not acted and catch_up(runs, busy):
        acted = True
    going = [r for r in runs.values() if r["exit"] is None and alive(r["pid"])]
    status["going"] = [{"kind": r["kind"], "since": r["when"]} for r in going]
    last = {}
    for r in runs.values():
        if r["exit"] is not None:
            last[r["kind"]] = {"at": r["when"], "exit": r["exit"]}
    status["last"] = last
    return acted


def mail_job():
    """The mail watcher job follows the Settings switch: off means it is not loaded, so no mail is read."""
    plist = os.path.join(HOME, f"Library/LaunchAgents/{MAIL_JOB}.plist")
    if DRY or not os.path.exists(plist):
        return
    on = bool((read_json(os.path.join(BOARD, "settings.json"), {}).get("mail") or {}).get("reading"))
    target = f"gui/{os.getuid()}"
    loaded = subprocess.run(["/bin/launchctl", "print", f"{target}/{MAIL_JOB}"], capture_output=True).returncode == 0
    if on and not loaded:
        subprocess.run(["/bin/launchctl", "bootstrap", target, plist], check=False)
        board("Mail reading is on: the mail watcher was started.")
    elif not on and loaded:
        subprocess.run(["/bin/launchctl", "bootout", f"{target}/{MAIL_JOB}"], check=False)
        board("Mail reading is off: the mail watcher was stopped. No mail is read until you turn it on.")


def reload_jobs():
    """Jobs the installer changed while the run they had started was going (it lists them in "reload"): loaded again, with
    their new times, once that run has ended. A job whose file is gone is only unloaded. One still going waits."""
    def on_list():
        try:
            with open(RELOAD, encoding="utf-8", errors="replace") as f:
                return [x for x in dict.fromkeys(f.read().split()) if x.startswith("com.grind.run.")]
        except OSError:
            return []
    def version():
        try:
            st = os.stat(RELOAD)
            return st.st_ino, st.st_mtime_ns   # the installer writes the list by renaming, so a new list is a new file
        except OSError:
            return None
    was, labels = version(), on_list()
    if DRY or was is None:
        return
    target, wait = f"gui/{os.getuid()}", []
    for label in labels:
        r = subprocess.run(["/bin/launchctl", "print", f"{target}/{label}"], capture_output=True, text=True)
        if re.search(r"^\s*state = running\b", r.stdout or "", re.M):
            wait.append(label)
            continue
        if r.returncode == 0:
            subprocess.run(["/bin/launchctl", "bootout", f"{target}/{label}"], check=False)
        plist = os.path.join(HOME, f"Library/LaunchAgents/{label}.plist")
        if os.path.exists(plist) and subprocess.run(["/bin/launchctl", "bootstrap", target, plist], check=False).returncode != 0:
            wait.append(label)   # launchd can still be letting go of the old one: tried again in five minutes
    # The installer wrote the list again meanwhile: it may name a job loaded here from its old file, so it stays as it is.
    if version() != was:
        return
    try:
        if wait:
            with open(f"{RELOAD}.check", "w") as f:
                f.write("\n".join(wait) + "\n")
            os.replace(f"{RELOAD}.check", RELOAD)
        else:
            os.remove(RELOAD)
    except FileNotFoundError:
        pass   # the installer took it away first


def write_status(now, status):
    """For the board: is a limit or a hold in force, and when do runs start again."""
    try:
        t = dt.datetime.strptime(open(LIMIT_FILE).readline().strip(), "%Y-%m-%d %H:%M")
        if not (now < t <= now + FIVE_HOURS):
            status.pop("limit", None)
        elif "limit" not in status:
            status["limit"] = {"resets": f"{t:%Y-%m-%d %H:%M}"}
    except (OSError, ValueError):
        status.pop("limit", None)
    if status.get("weekly") and stamp(status["weekly"]["at"]) < now - dt.timedelta(hours=6):
        status.pop("weekly")
    if holding():
        status["hold"] = dt.datetime.fromtimestamp(int(open(PAUSE).read().strip())).strftime("%Y-%m-%d %H:%M")
    status["checked"] = f"{now:%Y-%m-%d %H:%M}"
    try:
        os.makedirs(BOARD, exist_ok=True)
        write_json(os.path.join(BOARD, "runs-status.json"), status)
    except OSError:
        pass


def main():
    now = dt.datetime.now()
    if "--hold" in sys.argv:
        return hold(sys.argv[sys.argv.index("--hold") + 1])
    if "--release" in sys.argv:
        return release()
    status = {}
    if "--status" in sys.argv:
        runs = read_runs()
        going = [r for r in runs.values() if r["exit"] is None and alive(r["pid"])]
        print("Going now:", ", ".join(f'{say(r["kind"])} since {r["when"][11:16]}' for r in going) or "nothing")
        try:
            print("Usage limit until:", open(LIMIT_FILE).readline().strip())
        except OSError:
            print("Usage limit: none recorded")
        print("Hold:", "on" if holding() else "off", "| held runs:", len(read_json(HELD, [])))
        return
    os.makedirs(LOGS, exist_ok=True)
    weekly = read_json(os.path.join(BOARD, "runs-status.json"), {}).get("weekly")
    if weekly:
        status["weekly"] = weekly   # kept from the last check; dropped six hours after the run it stopped
    mail_job()
    reload_jobs()
    watchdog(now, status)
    write_status(now, status)
    chain(now)


if __name__ == "__main__":
    main()
