#!/usr/bin/env python3
"""tab-sweep: no finished, duplicate or blank application tabs left in the browser ("whenever you've
applied to a job and submitted it, it quickly closes it ... reduce the possibility of having duplicate tabs ... That way
I don't go and apply for a job twice").

Claude's browser tools only reach their own tab group, so a tab that falls outside it (the group was rebuilt, or a link
opened a new window) can't be closed by the run that opened it: a blank Formly form was left behind that way on
3 Nov. This script asks the browser itself (AppleScript), which sees every tab, and closes only:
  1. the posting, the form or the thank-you page of a role already sent: the address in tracker.csv, in the queue or on
     the "Posting" line of the role's own notes, give or take the words that only say where a click came from;
  2. the second (third ...) copy of one posting on a site that keeps its form on another page (READING): the first stays;
  3. a blank tab (new tab, about:blank) in a window that also holds a job tab.
Never the tab in front and never a pinned one. A posting open twice whose role is not sent stays open twice nearly
everywhere, because one of the two may hold a filled-in form that waits for his code (review of #159, 13 Dec 2026); the
run's log names it. Any other page stays: a careers page, a job search, a page to read, an assessment or a
booking, even under a sent role's address. In doubt a tab stays. Nothing about other tabs is written down: only job tabs
are named in the log.

It looks in the browser the run was started for (GRIND_BROWSER, or "browser": {"app"} in profile/config.json); with
neither, in Google Chrome and in Dia (his yes of 13 Dec 2026), whichever is open. A closed browser is never started.

    python3 tab-sweep.py --workspace <dir>            # dry run: what would close
    python3 tab-sweep.py --workspace <dir> --close    # close them, log, and notify
"""
import csv, json, os, re, subprocess, sys, datetime as dt
from urllib.parse import parse_qsl, unquote, urlsplit

args = sys.argv[1:]
WS = args[args.index("--workspace") + 1] if "--workspace" in args else os.getcwd()
CLOSE = "--close" in args
LOG = os.path.expanduser("~/Library/Logs/job-applications/tabs.log")

JOB = re.compile(r"(ashbyhq\.com|greenhouse\.io|lever\.co|workable\.com|smartrecruiters\.com|myworkdayjobs\.com|icims\.com|"
                 r"breezy\.hr|teamtailor\.com|recruitee\.com|bamboohr\.com|personio\.|gem\.com/form|seek\.com\.au/job|"
                 r"wellfound\.com/jobs|/careers?/|/jobs?/|/apply)", re.I)
BLANK = re.compile(r"^((?:chrome|brave|edge)://newtab/?|about:blank|chrome://new-tab-page/?|)$", re.I)
NO_TITLE = re.compile(r"^\s*(new tab|untitled|about:blank|start page)?\s*$", re.I)   # a receipt written into about:blank has one
SENT = re.compile(r"^(applied|rejected|sent|withdrawn|received|interview|offer|declined|contract)", re.I)


# Words in an address that only say where the click came from, or the language: two addresses that differ in them are one.
TRACKING = re.compile(r"^(utm_.*|gh_src|lever-.*|source|src|ref|referrer|refid|ref_id|trk.*|trackingid|fbclid|gclid|msclkid|mc_.*|lang|locale|jr_id|sid|_gl|hl)$", re.I)
SEARCHES = re.compile(r"^(page|pageno|pagenumber|p|q|query|keywords?|search|searchterm|location|where|sort|sortby|start|offset|from|radius|filters?|f_.*|distance)$", re.I)
# What a hiring site puts behind a posting's address for its form and its thank-you page.
ENDINGS = {"apply", "application", "applications", "confirmation", "thanks", "thank-you", "thank_you", "thankyou", "success", "submitted",
           "applied", "complete", "completed", "applymanually", "autofillwithresume", "usemylastapplication"}
UUID = r"[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}"
READING = re.compile(r"^https?://(?:jobs(?:\.eu)?\.lever\.co/[^/?#]+/" + UUID + r"|jobs\.smartrecruiters\.com/[^/?#]+/\d{9,}[^/?#]*|(?:[a-z]+\.)?seek\.com(?:\.au)?/job/\d+)/?(?:[?#]|$)", re.I)


def page(url):
    """Which posting an address belongs to, or None for a page that is not one posting, its form or its thank-you page."""
    try:
        u = urlsplit((url or "").strip()); host = re.sub(r"^www\.", "", (u.hostname or "").lower())
    except ValueError:
        return None
    segs, words = [s for s in unquote(u.path).lower().split("/") if s], parse_qsl(u.query, keep_blank_values=True)
    if u.scheme not in ("http", "https") or not host:
        return None
    if re.match(r"(?:job-)?boards(?:\.eu)?\.greenhouse\.io$", host) and segs[:2] == ["embed", "job_app"] and set(segs[2:]) <= ENDINGS:
        n = dict(words).get("token", ""); return f"greenhouse {n}" if n.isdigit() else None
    whole = len(segs)
    for _ in range(3):
        if len(segs) > 1 and segs[-1] in ENDINGS:
            segs.pop()
        elif len(segs) > 2 and segs[-2:] in (["applications", "new"], ["c", "new"]):
            del segs[-2:]
    path = "/".join(segs)
    for site, hosts, shape in (("greenhouse", r"(?:job-)?boards(?:\.eu)?\.greenhouse\.io$", r"[^/]+/jobs/(\d+)$"), ("ashby", r"jobs\.ashbyhq\.com$", f"[^/]+/({UUID})$"),
                               ("lever", r"jobs(?:\.eu)?\.lever\.co$", f"[^/]+/({UUID})$"), ("workable", r"apply\.workable\.com$", r"(?:[^/]+/)?j/([0-9a-z]{8,})$")):
        if re.match(hosts, host):
            m = re.match(shape, path); return f"{site} {m.group(1)}" if m else None
    if host.endswith(".myworkdayjobs.com"):
        return f"{host} {segs[-1]}" if len(segs) > 2 and re.search(r"_[a-z]*-?\d", segs[-1]) else None
    words = sorted((k.lower(), v) for k, v in words if not TRACKING.match(k))
    if any(SEARCHES.match(k) for k, _ in words):
        return None
    spot = u.fragment if u.fragment.startswith(("/", "!")) else ""
    numbered = any(re.search(r"\d{3}", v) for _, v in words) or bool(re.search(r"\d{3}", spot))
    if not numbered and not (len(segs) > 1 and (re.search(r"\d", segs[-1]) or len(re.findall(r"[a-z]+", segs[-1])) >= 3)):
        return None   # "acme.com/careers" and "acme.recruitee.com" are lists of postings
    return f"{host}/{path}?{words}#{spot}"


def sent_pages():
    """The postings of the roles already sent: the tracker, the queue, and the line in a role's own notes that names its
    posting. Other addresses in the notes are things read along the way."""
    urls = []
    try:
        with open(os.path.join(WS, "tracker.csv"), newline="") as fh:
            urls += [r.get("Link to posting") for r in csv.DictReader(fh) if SENT.match(r.get("Status") or "")]
    except OSError:
        pass
    try:
        with open(os.path.join(WS, "applications", "_search", "x-queue.json")) as fh:
            q = json.load(fh)
        for e in q.get("roles", []) if isinstance(q, dict) else q:
            if isinstance(e, dict) and SENT.match(str(e.get("status") or "")):
                urls += [e.get(k) if isinstance(e.get(k), str) else None for k in ("posting_url", "posting_url_applied", "applied_url", "apply_url", "seek_url")]
    except (OSError, ValueError, TypeError):
        pass
    try:
        with open(os.path.join(WS, "profile", "outcomes.csv"), newline="") as fh:
            ids = {r.get("id") or "" for r in csv.DictReader(fh)} - {""}
    except OSError:
        ids = set()
    for d in ids:
        for f in ("job-description.md", "notes.md"):
            try:
                with open(os.path.join(WS, "applications", d, f), errors="replace") as fh:
                    head = [next(fh, "") for _ in range(12)]
            except OSError:
                continue
            for line in head:
                m = re.match(r"[\s\-*|>]*(?:posting|url|link|form|application form|applied at)\**\s*[:|]\**\s*<?(https?://[^\s)>\]\"'`|]+)", line, re.I)
                if m:
                    urls.append(m.group(1))
    return {p for p in map(page, filter(None, urls)) if p}


def osa(script):
    try:
        return subprocess.run(["osascript", "-e", script], capture_output=True, text=True, timeout=60)
    except subprocess.TimeoutExpired:   # macOS is asking the person whether the runs may control this browser
        return subprocess.CompletedProcess([], 1, "", "no answer within a minute (does macOS ask for permission to control it?)")


def browsers():
    """The one browser the run works in, or with nothing said Chrome and Dia. Only those that are open."""
    b = {}
    try:
        with open(os.path.join(WS, "profile", "config.json")) as fh:
            b = json.load(fh).get("browser") or {}
    except (OSError, ValueError, AttributeError):
        pass
    one = os.environ.get("GRIND_BROWSER") or (b.get("app") if isinstance(b, dict) else "")
    names = [re.sub(r'["\\\n]', "", str(one))] if one else ["Google Chrome", "Dia"]
    return [n for n in names if subprocess.run(["pgrep", "-x", n], capture_output=True).returncode == 0]


# One line a tab: window, position, in front or pinned, address, title. Dia does not know Chrome's words for tabs (no
# "active tab index", and its window ids are text), and a script with one unknown word does not compile at all, so it has
# its own list. A tab of Dia's with no address is a chat: never listed, so never closed.
LIST_CHROME = '''if application "__BROWSER__" is not running then return ""
set out to ""
set sep to character id 9
tell application "__BROWSER__"
  repeat with w in windows
    set wid to (id of w) as text
    set ai to active tab index of w
    repeat with ti from 1 to count of tabs of w
      set tb to tab ti of w
      set out to out & wid & sep & ti & sep & (ti is ai) & sep & (URL of tb) & sep & (title of tb) & linefeed
    end repeat
  end repeat
end tell
return out'''
LIST_DIA = '''if application "__BROWSER__" is not running then return ""
set out to ""
set sep to character id 9
tell application "__BROWSER__"
  repeat with w in windows
    set wid to (id of w) as text
    set us to URL of tabs of w
    set ts to title of tabs of w
    set fs to isFocused of tabs of w
    set ps to isPinned of tabs of w
    if (URL of tabs of w) is not us or (count of ts) is not (count of us) or (count of fs) is not (count of us) or (count of ps) is not (count of us) then return "moved"
    repeat with ti from 1 to count of us
      set u to item ti of us
      if u is not missing value and u is not "" then
        set n to item ti of ts
        if n is missing value then set n to ""
        set out to out & wid & sep & ti & sep & ((item ti of fs) is true or (item ti of ps) is true) & sep & u & sep & n & linefeed
      end if
    end repeat
  end repeat
end tell
return out'''


def read_tabs(browser):
    for _ in range(3):   # a tab opened or closed while Dia's were being read: the lists no longer fit together, so again
        r = osa((LIST_DIA if browser == "Dia" else LIST_CHROME).replace("__BROWSER__", browser))
        if r.returncode != 0:
            print(f"tab-sweep: {browser} not reachable:", r.stderr.strip()[:200])
            return []
        if r.stdout.strip() != "moved":
            break
    else:
        return []
    rows = [line.split("\t") for line in r.stdout.splitlines()]
    return [{"app": browser, "win": p[0], "tab": p[1], "keep": p[2] == "true", "url": p[3], "title": p[4] if len(p) > 4 else ""}
            for p in rows if len(p) >= 4]


def to_close(tabs, done):
    """The tabs of one browser that may go, each with its reason, and the postings left open twice. A tab in front or
    pinned (keep) never goes, and it counts as the first copy of its posting, wherever it stands."""
    job_windows = {t["win"] for t in tabs if JOB.search(t["url"])}
    copy = lambda t: page(t["url"]) if READING.match(t["url"]) else None
    seen, close, postings = {copy(t) for t in tabs if t["keep"]} - {None}, [], {}
    for t in tabs:
        p = page(t["url"]) if JOB.search(t["url"]) else None
        if t["keep"]:
            if p:
                postings.setdefault(p, []).append(t)
        elif p and p in done:
            close.append((t, "already applied"))
        elif p and copy(t) and p in seen:
            close.append((t, COPY))
        elif p:
            postings.setdefault(p, []).append(t)
            if copy(t):
                seen.add(p)
        elif BLANK.match(t["url"]) and NO_TITLE.match(t["title"]) and t["win"] in job_windows:
            close.append((t, "blank tab"))
    return close, [c for c in postings.values() if len(c) > 1]


COPY = "duplicate tab of the same posting"


def close_tab(t, why):
    """Its window and position were read a moment ago: asked again are its address, that it is not in front or pinned, and
    for a copy that another one is still open. A browser that quit in between is not started."""
    if why == COPY and sum(page(x["url"]) == page(t["url"]) for x in read_tabs(t["app"])) < 2:
        return False
    u, i = json.dumps(t["url"], ensure_ascii=False), t["tab"]
    w, front = (f'window id {json.dumps(t["win"])}', f"(isFocused of tab {i} of w) or (isPinned of tab {i} of w)") if t["app"] == "Dia" else (f'(first window whose id is {t["win"]})', f"(active tab index of w) is {i}")
    r = osa(f'if application "{t["app"]}" is not running then return ""\ntell application "{t["app"]}"\n set w to {w}\n if URL of tab {i} of w is {u} and not ({front}) then\n'
            f'  close tab {i} of w\n  return "closed"\n end if\nend tell')
    return r.returncode == 0 and r.stdout.strip() == "closed"


done = sent_pages()
label = lambda t: (t["title"] or t["url"])[:80] if JOB.search(t["url"]) else "blank tab"
close = []
for b in browsers():
    go, twice = to_close(read_tabs(b), done)
    close += go
    for c in twice:
        print(f"tab-sweep: open {len(c)} times, left alone because one may hold a filled-in form: {label(c[0])}")
if not close:
    print("tab-sweep: nothing to close")
    sys.exit(0)
for t, why in close:
    print(f"{'closing' if CLOSE else 'would close'}: {label(t)} ({why})")
if not CLOSE:
    sys.exit(0)
closed = []
# Highest position first in each window, so earlier positions don't move.
for t, why in sorted(close, key=lambda c: (c[0]["app"], c[0]["win"], -int(c[0]["tab"]))):
    if close_tab(t, why):
        closed.append(f"{label(t)} ({why})")
stamp = dt.datetime.now().strftime("%Y-%m-%d %H:%M:%S")
os.makedirs(os.path.dirname(LOG), exist_ok=True)
with open(LOG, "a") as f:
    for c in closed:
        f.write(f"{stamp} closed {c}\n")
if closed:
    msg = f"Closed {len(closed)} tab{'s' if len(closed) > 1 else ''}: " + "; ".join(closed)[:220]
    subprocess.run(["osascript", "-e", f"display notification {json.dumps(msg)} with title \"Job applications: tabs tidied\""],
                   capture_output=True)
    try:
        import datetime as _dt
        _folder = next((d for d in [os.environ.get("GRIND_BOARD"), os.path.expanduser("~/Library/Application Support/Grind/answer-board"), os.path.join(WS, "answer-board")] if d and os.path.isdir(d)), None)
        if _folder:
            _path = os.path.join(_folder, "activity.json")
            try:
                _feed = json.load(open(_path))
            except (OSError, ValueError):
                _feed = []
            _feed.insert(0, {"at": _dt.datetime.now(_dt.timezone.utc).strftime("%Y-%m-%dT%H:%M:%S.000Z"), "kind": "info", "text": ("Tabs tidied. " + msg)[:400]})
            _tmp = f"{_path}.tmp-{os.getpid()}"
            with open(_tmp, "w") as _f:
                _f.write(json.dumps(_feed[:300], indent=2) + "\n")
            os.replace(_tmp, _path)
    except Exception:
        pass
    print("tab-sweep:", msg)
