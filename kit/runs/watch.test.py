"""Checks of the back-to-back and low-power rules in watch.py: python3 kit/runs/watch.test.py (run by the kit build)."""
import datetime as dt
import importlib.util
import os
import re
import subprocess
import sys
import tempfile

spec = importlib.util.spec_from_file_location("watch", os.path.join(os.path.dirname(os.path.abspath(__file__)), "watch.py"))
watch = importlib.util.module_from_spec(spec)
spec.loader.exec_module(watch)

now = dt.datetime(2026, 1, 15, 13, 15)
ago = lambda minutes: int((now - dt.timedelta(minutes=minutes)).timestamp())
good = {"ended": ago(12), "status": 0, "sent": 3, "today": 20, "cap": 60}
on = {"runs": {"backToBack": True}}
low = {"ended": ago(4), "status": 0, "sent": 2, "today": 20, "cap": 60, "low": 2, "left": 7, "moved": 2}


def relay(last=low, settings=None, chained=None, queue=(), after=None, hours=("08:00", "22:00"), **stop):
    known = {"from": hours[0], "to": hours[1], "applyAt": ["09:00", "12:00", "15:00"]} if hours else {}
    return watch.relay_due(now, last, settings or {}, chained, list(queue), known, after or {}, 6, **stop)



def finished(*lines):
    with tempfile.TemporaryDirectory() as d:
        p = os.path.join(d, "run.log")
        with open(p, "w") as f:
            f.write("\n".join(lines) + "\n")
        return watch.finished_log(p)


START = ("account: x", "Daily cap: 60", "switched off in Settings:", "- one thing", "- another")
cases = [
    ("a run killed while starting is not a finished one", finished(*START), False),
    ("nor one killed before the agent said anything", finished(*START, "12:00:09 the work starts", "pay: per use, capped at $2 for this run", "agent: Codex"), False),
    ("the agent's last words mean it finished", finished(*START, "12:00:09 the work starts", "Six went out.", "One waits.", "Nothing else."), True),
    ("back to back chosen, a good run 12 minutes ago", watch.chain_due(now, good, on, None, []), True),
    ("nothing chosen means timed", watch.chain_due(now, good, {}, None, []), False),
    ("timed chosen", watch.chain_due(now, good, {"runs": {"backToBack": False}}, None, []), False),
    ("application runs switched off", watch.chain_due(now, good, {"runs": {"backToBack": True, "apply": False}}, None, []), False),
    ("the run sent nothing", watch.chain_due(now, dict(good, sent=0), on, None, []), False),
    ("the run failed", watch.chain_due(now, dict(good, status=1), on, None, []), False),
    ("the day's number is reached", watch.chain_due(now, dict(good, today=60), on, None, []), False),
    ("already followed", watch.chain_due(now, good, on, ago(12), []), False),
    ("too soon", watch.chain_due(now, dict(good, ended=ago(3)), on, None, []), False),
    ("too old", watch.chain_due(now, dict(good, ended=ago(90)), on, None, []), False),
    ("another run is waiting", watch.chain_due(now, good, on, None, ["--search 0"]), False),
    ("a run is going", watch.chain_due(now, good, on, None, [], going=True), False),
    ("a hold is on", watch.chain_due(now, good, on, None, [], held=True), False),
    ("a usage limit is in force", watch.chain_due(now, good, on, None, [], limited=True), False),
    ("no record", watch.chain_due(now, None, on, None, []), False),
    # Low-power mode: runs are short and follow each other, up to about what one normal run sends.
    ("low power: two sent, roles left", relay(), True),
    ("low power: prepared as Ready cards, nothing submitted", relay(dict(low, sent=0, moved=2)), True),
    ("low power: the run did nothing", relay(dict(low, sent=0, moved=0)), False),
    ("low power: no role left", relay(dict(low, left=0)), False),
    ("low power: the day's number is reached", relay(dict(low, today=60)), False),
    ("low power: the run failed", relay(dict(low, status=1)), False),
    ("low power: already followed", relay(chained=ago(4)), False),
    ("low power: another run is waiting", relay(queue=["--search 0"]), False),
    ("low power: a run is going", relay(going=True), False),
    ("low power: a hold is on", relay(held=True), False),
    ("low power: a usage limit is in force", relay(limited=True), False),
    ("low power: switched off since the run started", relay(settings={"runs": {"lowPower": False}}), False),
    ("low power: Apply runs switched off", relay(settings={"runs": {"apply": False}}), False),
    ("low power: a normal run is not followed this way", relay(dict(low, low=0)), False),
    ("low power: an older record with no low-power numbers", relay(good), False),
    ("low power: second follow-up of this start", relay(after={"slot": "2026-01-15 12:00", "runs": 1}), True),
    ("low power: this start has sent what a normal run sends", relay(after={"slot": "2026-01-15 12:00", "runs": 2}), False),
    ("low power: the count starts again at the next timed start", relay(after={"slot": "2026-01-15 09:00", "runs": 2}), True),
    ("low power: one a run gives five follow-ups", relay(dict(low, low=1), after={"slot": "2026-01-15 12:00", "runs": 4}), True),
    ("low power: and no more", relay(dict(low, low=1), after={"slot": "2026-01-15 12:00", "runs": 5}), False),
    ("low power: three a run gives one", relay(dict(low, low=3), after={"slot": "2026-01-15 12:00", "runs": 1}), False),
    ("low power with back to back goes on to the day's number", relay(settings=on, after={"slot": "2026-01-15 12:00", "runs": 9}), True),
    ("low power with back to back, submits not yet allowed: no further than a start goes", relay(dict(low, sent=0), settings=on, after={"slot": "2026-01-15 12:00", "runs": 2}), False),
    ("low power with back to back, submits not yet allowed: the follow-ups of this start still come", relay(dict(low, sent=0), settings=on, after={"slot": "2026-01-15 12:00", "runs": 1}), True),
    ("low power: outside the person's hours", relay(hours=("08:00", "13:00")), False),
    ("low power: all day", relay(hours=("00:00", "00:00")), True),
    ("low power: the hours are not known", relay(hours=None), False),
    ("low power: stopped by the browser, so the watcher starts that run again", relay(dict(low, stopped=True)), False),
    ("hours through midnight", watch.in_hours(dt.datetime(2026, 1, 15, 1, 0), "22:00", "02:00"), True),
    ("hours through midnight, in the afternoon", watch.in_hours(now, "22:00", "02:00"), False),
]


APPLY, SEARCH = "com.grind.run.apply", "com.grind.run.search"


def reloaded(state, files, boot=0, listed=f"{APPLY}\ncom.other.job\n", meanwhile=None):
    """reload_jobs() with a stand-in for launchctl: what it did, and what is still waiting. state: not loaded if missing.
    meanwhile: what the installer makes of the list while the check is busy ("" takes it away)."""
    did = []

    def run(cmd, **_):
        label = os.path.basename(cmd[-1]).removesuffix(".plist")
        if cmd[1] == "print":
            return subprocess.CompletedProcess(cmd, 0 if label in state else 113, f"\tstate = {state.get(label, '')}\n", "")
        did.append(f"{cmd[1]} {label[-5:]}")
        if meanwhile == "":
            os.path.exists(watch.RELOAD) and os.remove(watch.RELOAD)
        elif meanwhile:
            with open(watch.RELOAD + ".new", "w") as f:
                f.write(meanwhile)
            os.replace(watch.RELOAD + ".new", watch.RELOAD)   # as the installer does
        return subprocess.CompletedProcess(cmd, boot if cmd[1] == "bootstrap" else 0, "", "")

    with tempfile.TemporaryDirectory() as home:
        agents = os.path.join(home, "Library/LaunchAgents")
        os.makedirs(agents)
        for label in files:
            open(os.path.join(agents, f"{label}.plist"), "w").close()
        kept = watch.HOME, watch.RELOAD, watch.DRY, watch.subprocess.run
        watch.HOME, watch.RELOAD, watch.DRY, watch.subprocess.run = home, os.path.join(home, "reload"), False, run
        try:
            watch.reload_jobs()   # no list: nothing to do
            with open(watch.RELOAD, "wb") as f:
                f.write(listed if isinstance(listed, bytes) else listed.encode())
            watch.reload_jobs()
            left = open(watch.RELOAD).read().split() if os.path.exists(watch.RELOAD) else []
        finally:
            watch.HOME, watch.RELOAD, watch.DRY, watch.subprocess.run = kept
    return did, left


again = ["bootout apply", "bootstrap apply"]
cases += [
    ("a changed job waits while its run is going", reloaded({APPLY: "running"}, [APPLY]), ([], [APPLY])),
    ("it is loaded again once the run has ended", reloaded({APPLY: "not running"}, [APPLY]), (again, [])),
    ("a job no longer chosen is only unloaded", reloaded({APPLY: "not running"}, []), (again[:1], [])),
    ("a job that is not loaded is loaded", reloaded({}, [APPLY]), (again[1:], [])),
    ("a load that fails is tried again", reloaded({APPLY: "not running"}, [APPLY], 5), (again, [APPLY])),
    ("a list the installer wrote while the check was busy stays as it is", reloaded({APPLY: "not running"}, [APPLY], meanwhile=f"{APPLY}\n{SEARCH}\n"), (again, [APPLY, SEARCH])),
    ("a list taken away while the check was busy stays away", reloaded({APPLY: "not running"}, [APPLY], meanwhile=""), (again, [])),
    ("a list that is not all text is read for what it holds", reloaded({APPLY: "not running"}, [APPLY], listed=b"\xff\xfe\n" + APPLY.encode()), (again, [])),
]


def waiting(retry, *lines):
    """One run that ended with exit 3 fifteen minutes ago, its log ending in these lines: what the watcher starts, says
    with a sound, and writes in the Activity log."""
    started, said, kept = [], [], (watch.RUNS_LOG, watch.WATCH, watch.HOLD, watch.HELD, watch.PAUSE, watch.BOARD, watch.launch, watch.notify, watch.catch_up)
    with tempfile.TemporaryDirectory() as d:
        at = lambda n: os.path.join(d, n)
        with open(at("run.log"), "w") as f:
            f.write("account: none\n" + "".join(line + "\n" for line in lines))
        with open(at("runs.log"), "w") as f:
            f.write(f"2026-01-15 12:59:00 start kind=--apply pid=1 log={at('run.log')} retry={retry}\n2026-01-15 13:00:00 end kind=--apply pid=1 log={at('run.log')} exit=3\n")
        watch.RUNS_LOG, watch.WATCH, watch.HOLD, watch.HELD, watch.PAUSE, watch.BOARD = (at(n) for n in ("runs.log", "watchdog.json", "hold", "held.json", "pause-until", ""))
        watch.launch, watch.notify, watch.catch_up = lambda kind, retry=0: started.append((kind, retry)), said.append, lambda runs, busy: False
        try:
            watch.watchdog(now, {})
            feed = [x["text"] for x in watch.read_json(at("activity.json"), [])]
        finally:
            watch.RUNS_LOG, watch.WATCH, watch.HOLD, watch.HELD, watch.PAUSE, watch.BOARD, watch.launch, watch.notify, watch.catch_up = kept
    short = lambda texts: [re.sub(r"^The 12:59 .+? (?=had to|could not)", "", x) for x in texts]
    return started, short(said), short(feed)


BUSY = "13:00:00 deferred: another run was still going after 20 minutes"
SET = "13:00:00 deferred (browser): runs are set to Brave Browser, but Claude is connected in Google Chrome"
cases += [
    ("the notice gives the reason the run wrote", waiting(0, BUSY), ([("--apply", 1)], ["had to wait: another run was still going after 20 minutes. Retrying every 10 minutes, up to 6 times."], [])),
    ("a log with no reason", waiting(0, "something else"), ([("--apply", 1)], ["could not reach the browser or had to wait for another run. Retrying every 10 minutes, up to 6 times."], [])),
    ("a run that waits for the chosen browser said so itself", waiting(0, SET), ([("--apply", 1)], [], [])),
    ("and so did the first of its retries", waiting(3, SET), ([("--apply", 4)], [], [])),
]
started, said, feed = waiting(6, SET)
cases.append(("its last try is in the Activity log, with the reason and no sound", (started, said, len(feed), feed and feed[0].split(" Log:")[0]), ([], [], 1, "had to wait: runs are set to Brave Browser, but Claude is connected in Google Chrome. Not restarted: tried 7 times.")))
bad = [name for name, got, want in cases if got != want]
print(f"{len(cases) - len(bad)} of {len(cases)} back-to-back checks pass" + (": " + "; ".join(bad) if bad else ""))
sys.exit(1 if bad else 0)
