#!/usr/bin/env python3
"""Log clear rejections on their own, start each post-mortem and reweigh the lessons.

"I shouldn't have to ask you before you log rejections ... a script that auto-logs rejections so
that way it auto-learns." The inbox watcher saves every hiring email in full; this script reads each new one again,
and when the whole email clearly says no (a REJECT_STRONG sentence, no sign of a next step anywhere) and it matches
exactly one open application, it:
  - logs it with intake.mjs (outcomes.csv: outcome, reply time, reply kind; the post-mortem file is started);
  - marks the tracker row rejected and adds the quoted sentence to the role's notes.md;
  - writes a first pass of likely causes into the post-mortem, from the answers that were sent;
  - marks the inbox entry read, with the sentence;
  - runs the lessons once, so ranking weights move with the new outcome;
  - sends one notification with what it logged.
Anything unclear (no strong sentence, no match, two possible roles) is left for Claude, untouched. A clear no from a
sender that could not be tied to the company becomes a card on the board, never only a note (13 Dec 2026).

Runs from run-applications.sh before every scheduled run (Terminal can read the drive; launchd jobs cannot).
Usage: auto-intake.py --workspace <dir> [--inbox <dir>] [--dry-run]
"""
import argparse, csv, glob, importlib.util, io, json, os, re, subprocess, sys
from datetime import datetime, timedelta

HERE = os.path.dirname(os.path.abspath(__file__))
spec = importlib.util.spec_from_file_location("inbox_watch", os.path.join(HERE, "inbox-watch.py"))
watch = importlib.util.module_from_spec(spec)
spec.loader.exec_module(watch)

# Still waiting for an answer. The runs write "applied" the day a form goes in: without it here, none of those could be
# logged. An interview or an assessment is left to Claude on purpose.
OPEN = {"applied", "received", "none", "no reply", ""}
LOOK_BACK_DAYS = 45
ENTRY = re.compile(r"^## ([A-Z-]+): (.*)$", re.M)


def field(block, name):
    m = re.search(rf"^- {re.escape(name)}: (.*)$", block, re.M)
    return m.group(1).strip() if m else ""


def co(name):
    """A company by the name before any bracket: the tracker's "Acme (Acme Retail, Acme Digital)" is the records' "Acme"."""
    return (name or "").split(" (")[0].strip().lower()


def words(text):
    return {w for w in re.findall(r"[a-z0-9]+", text.lower()) if len(w) > 2 or w in ("ai", "ui", "ux")} - {"senior", "the", "and", "for", "with"}


JOB_NOUN = re.compile(r"\b(designers?|lead|head|director|principal|engineers?|managers?|developers?|researchers?|specialist|strategist|consultant|architect|analyst|writer|technologist|vp|vice president|chief|officer|president|owner|scientist|coordinator|artist|animator|illustrator|copywriter|marketer|recruiter)\b", re.I)
LEVELS = set("junior associate mid senior staff lead principal head director founding chief vp".split())
ROLE_SAID = re.compile(r"\b(?:for|in|to|about|regarding|consider|considering) (?:the|our|a|an) (?:role of |position of |post of )?([^.!?\n]{3,90}?)(?:,)? (?:role|position|opening|opportunity|vacancy|post|job)\b", re.I)
_T = r"(?:[SJ]r\.|[A-Z0-9][\w/&+'-]*|\([^()\n]{1,40}\)|[-\u2013\u2014|&/]|of|and)"
_RUN = _T + r"(?:,? " + _T + r")"
# "Thank you for applying to Brand Designer", "your application for Senior Product Designer, Growth", "the role of Design Lead":
# a run of capitalised words, so "applying to join us" names nothing.
TITLE_SAID = re.compile(r"\b(?:[Aa]ppl(?:ying|ied|y) (?:to be|to|for)|[Aa]pplication (?:for|to)|[Ii]nterest in|[Cc]andidacy for|[Cc]onsidered for|[Jj]oin(?:ing)? (?:us|our team|the team) as|(?:[Rr]ole|[Pp]osition|[Pp]ost|[Vv]acancy)(?: of| as|:| -)?)"
                        r"(?: the| our| a| an)?(?: role of| position of| post of)? [\"']?(" + _RUN + r"{0,11})")
TITLE_LINE = re.compile(r"^[^\w\n]{0,20}(?:job|role|position|vacancy|job title|title)[ \t]{0,20}[:|\u2013-]\s{0,20}(.{3,90})$", re.I | re.M)   # within its line: "^\W*" ran on over thousands of empty ones
TITLE_RUN = re.compile(_RUN + r"*")
# In the sentence that says no, any role counts, however it is put: "your Brand Designer application", "the UX lead post".
ROLE_ANY = re.compile(r"\b(?:the|our|your|an?|this) ([^.!?\n]{3,70}?) (?:role|position|opening|opportunity|vacancy|post|job|application)\b", re.I)
# The same without any list of job words: what stands before "role" or "position", or after "your application for", in that
# sentence. "The brand role has been filled" is not about a Senior Product Designer application.
SELECTED = re.compile(r"\b(?:selected|shortlisted|chosen|considered) (?:for|as) (?:an? |the |our )?(" + _RUN + r"*)|^(" + _RUN + r"*): ")   # or "Brand Designer: unfortunately you were not selected"
ROLE_WORDS = re.compile(r"\b(?:the|our|your|an?|this|any) ((?:(?!(?:the|our|your|an?|this|any|for|to|with|as|that|which|we|is|are|has|have|by|in|on|at)\b)[\w&/'()-]+ ){1,6})(?:roles?|positions?|openings?|opportunity|vacancy|post|job|application)\b", re.I)
ROLE_OF = re.compile(r"\b(?:role|position|post|vacancy) (?:of|as|for) ([^.!?,;:\n]{2,60})|\bapplication (?:for|on|to|at|with) ([^.!?,;:\n]{2,60})|^(?:regarding|about|as for|for|on) ([^.!?,;:\n]{2,40})[:,]", re.I)
ROLE_ENDS = re.compile(r"\b(?:and|as|by|but|because|since|so|which|that|is|are|was|has|have|had|will|we|i|at (?:this|the)|on this|in the)\b.*$", re.I)
PLAIN = set("particular specific current future suitable open available relevant advertised above same recent initial online submitted new role roles position positions opening job post vacancy opportunity time stage occasion point moment next closer further selection hiring process review reviewed".split())
ANOTHER_ONE = re.compile(r"\b(?:your|the) (?:other|second|first|third|former|latter|earlier|previous) (?:one|application|role|position)\b", re.I)
WE_FILLED = re.compile(r"\b(?:we|we've|team|has|have) (?:\w+ ){0,3}filled (?:the|this|our|an?|\w+)\b", re.I)
TO_APPLICANTS = re.compile(r"\byour (?:application|candidacy|interest|profile)\b|\bno longer\b|\b(?:other|another) candidates?\b", re.I)
OTHER_OPENING = re.compile(r"\b(?:also|another|other (?:open |current )?(?:roles?|openings?|positions?|jobs?|opportunit\w+)|(?:may|might|could) (?:want|like|be|fit|suit|consider)|encourage|feel free|(?:is|are|we're) (?:now |currently )?(?:hiring|looking)|(?:filled|hired)|keep an eye)\b", re.I)
A_PERSON = re.compile(r"\b(?:my|his|her|their) (?:\w+ )?(?:role|position|post|job)\b|\b(?:took|takes?|taking|holds?|held|holding|fills|serves?) (?:on |over |up |in )?(?:the|a) (?:role|position|post)\b|\breports? to\b|\b(?:speaking|spoke|talking|meeting|call|chat|interview) (?:to|with)\b", re.I)
# In a subject, whatever its capitals: what stands before the role applied for, what stands before a person, and the words of
# a subject about a talk with someone ("Re: Interview With Head of Design").
ASKED_FOR = re.compile(r"\b(?:for|as|regarding|about)(?: (?:the|our|your|an?))*$")
WITH_THEM = re.compile(r"\b(?:with|from|by|meet|meeting|and|to|our|my)(?: (?:the|our|my|your|an?))*$")
A_TALK = set("interview interviews call calls chat meeting meet conversation talk talking session screen screening intro introduction review feedback catch coffee".split())
PERSON_BEFORE = re.compile(r"\b(?:from|with|by|meet|and)(?: the| our| my| your)?\s*$", re.I)
# An application that goes on: "your application for the Senior Product Designer role is with Ada, who will write to you".
GOES_ON = re.compile(r"\bstill\b|\bremain\b|\b(?:is|are) (?:now |currently )?(?:with|next|open|active|in progress)\b|\bwill (?:\w+ )?(?:follow|write|contact|hear|decide|continue|get back|be in touch|let you know|review|call)\b|\b(?:passed|forwarded|sent|shared) (?:your|it|you)\b|\b(?:next|this) (?:week|month|round)\b|\b\w+'ll\b|\bgoing to\b|\bexpect (?:an?|to|us)\b|\bon (?:mon|tues|wednes|thurs|fri)day\b|\bunder (?:review|consideration)\b|\b(?:does|will)(?: not|n't) affect\b|\bkeeping you\b|\bkeep you (?:in (?!mind)|on)|\bgoes on\b|\bprefer\b|\binstead\b|\b(?:would|we'd|i'd) (?:like|love) to (?:talk|speak|meet|chat|invite|discuss|see|consider)\b|\bon (?:hold|track)\b|\bnoted\b", re.I)
# ... but not a kind word about some day: "we will contact you if a Senior Product Designer role opens again".
SOME_DAY = re.compile(r"\bif\b|\b(?:future|again|similar)\b|\bwhen(?:ever)? (?:an?|another|the next|we)\b", re.I)
STILL_OPEN = re.compile(r"\bstill (?:reading|reviewing|considering|under (?:review|consideration)|being (?:read|reviewed|considered)|in (?:the running|consideration)|open|active)\b", re.I)
SUBJECT_NOISE = set("your you application applications applying applied apply for to the a an our at of on in with re fwd fw update updates status regarding about role roles position opening job jobs thank thanks interest candidacy candidate news from and team careers hiring recruiting recruitment important information follow up followup outcome decision next steps unfortunately sadly regrettably unsuccessful successful s however after while although as we i this that hi hello dear but".split())


def title(text):
    """A title as plain words: "Sr. Product Designer (m/f/d) - Growth" is "senior product designer growth"."""
    t = watch.clean_text(text).lower().replace("&", " and ")
    t = re.sub(r"\(\s*(?:[mfwdxhgn*]|all genders?)(?:\s*[/|*,]\s*(?:[mfwdxhgn*]|all genders?))*\s*\)|\b[mfwh]/[mfwdxh](?:/[dxn*])?\b", " ", t)
    t = re.sub(r"\bsr\b\.?", "senior", re.sub(r"\b[a-z]{0,3}-?\d{4,}\b", " ", t))   # "R-100200" is a reference, not a title
    return " ".join(re.findall(r"[^\W_]+", t))


def inside(a, b):
    """Phrase a stands in phrase b, as whole words."""
    return f" {a} " in f" {b} "


def trimmed(text, drop=frozenset()):
    """A run of capitalised words without the words around the title: "Unfortunately, Brand Designer" is "brand designer"."""
    w, noise = title(text).split(), SUBJECT_NOISE | drop
    while w and w[0] in noise:
        w.pop(0)
    while w and w[-1] in noise:
        w.pop()
    return " ".join(w)


def in_subject(subject, company, known=frozenset()):
    """The titles in a subject, in two sets. The first holds one that stands there with nothing but words about an
    application, the company's name and the titles on file there (`known`): "Your application for Design Lead at Acme". The
    second holds the rest: "Design Lead feedback" and "Ada Lane | Design Lead" may be about a person."""
    firm, alone, beside = frozenset(title(company.split(" (")[0]).split()), set(), set()
    for m in TITLE_RUN.finditer(subject):
        run = m.group()
        if not JOB_NOUN.search(run):
            continue
        if PERSON_BEFORE.search(subject[:m.start()]) and not set(title(run).split()[:1]) & firm:
            continue
        head, cut, rest = (re.split(r"(,| [-\u2013\u2014|] )", run, maxsplit=1) + ["", ""])[:3]
        if cut == "," and JOB_NOUN.search(rest) and not JOB_NOUN.search(head) and set(trimmed(head, firm).split()) - known:
            continue   # "Ada Lane, Head of Design"
        it = trimmed(run, firm)
        if not it:
            continue
        before, _, after = title(subject).partition(it)
        others = set(f"{before} {after}".split())
        asked = ASKED_FOR.search(before.strip())
        person = not asked and (WITH_THEM.search(before.strip()) or others & A_TALK)
        odd = others - SUBJECT_NOISE - firm - known or known and set(it.split()) - known - firm   # "Ada Lane Design Lead", "Sam / Head of Design"
        (beside if person or odd else alone).add(it)
    return alone, beside


def other_words(sentence, role, company):
    """In a sentence that says no: words that say which role, and are in neither this title nor the company's name."""
    mine = set(title(f"{role} {company}").split()) | PLAIN | SUBJECT_NOISE
    said = [m.group(1) for m in ROLE_WORDS.finditer(sentence)] + [next(g for g in m.groups() if g) for m in ROLE_OF.finditer(sentence)]
    return {w for x in said for w in title(ROLE_ENDS.sub("", x)).split()} - mine


def named(subject, body, company="", known=frozenset()):
    """The titles an email names, as plain words, by what it says about them. `said`: the role applied for, from the subject
    and from sentences about the application up to the one that says no. `refused`: every role in a sentence that says no.
    `live`: in a sentence about an application that goes on. `later`: the role applied for, named only after the no.
    `heading`: those of `said` that stand in the subject or on a line of their own ("Role: Brand Designer"). `beside`: in the
    subject, and perhaps a person's. `person`: in a sentence that says no, and perhaps the title of who decided ("our Head of
    Design has decided ..."). `no`: the sentences that say no, as they are."""
    one = lambda x: re.sub(r"\b([SJ])r\.", r"\1r", " ".join(x.split()))
    subject, text = one(watch.clean_text(subject))[:400], watch.clean_text(body)
    parts = [one(s) for x in re.split(r"\n\s*\n", text) for s in re.split(r"(?<=[.!?])\s+", one(x)) if s.strip()]
    out = {k: set() for k in ("heading", "said", "refused", "live", "later", "beside", "person")}
    no, (out["heading"], out["beside"]) = [], in_subject(subject, company, known)
    out["heading"] |= {trimmed(x) for x in TITLE_LINE.findall(text) if JOB_NOUN.search(x)}
    out["said"] |= out["heading"]
    over = False
    if watch.no_said(subject):
        no.append(subject)
    for at, s in enumerate(x[:watch.LONGEST] for x in [subject] + parts):
        about = OTHER_OPENING.split(s, maxsplit=1)[0]
        cut = lambda m: re.sub(r"^\W*(?:open|new|the|our|current)\b", "", re.split(r"\b(?:for|of|in|to|with|about|on) (?:the|our|an?|this|your)\b", m, flags=re.I)[-1], flags=re.I)
        find = lambda x: {trimmed(t) for t in [cut(m) for m in ROLE_SAID.findall(x)] + TITLE_SAID.findall(x) if JOB_NOUN.search(t)}
        if at and watch.no_said(s):
            over = True
            no.append(s)
            out["refused"] |= {trimmed(t) for t in [cut(m) for m in ROLE_ANY.findall(s)] if JOB_NOUN.search(t)} | find(s) | {trimmed(m) for x in SELECTED.findall(s) for m in x if JOB_NOUN.search(m)}
            out["person"] |= {t for t in (trimmed(m) for m in TITLE_RUN.findall(s) if JOB_NOUN.search(m)) if t and not any(inside(t, r) or inside(r, t) for r in out["refused"])}
        elif GOES_ON.search(s) and not SOME_DAY.search(s):
            out["live"] |= {trimmed(t) for t in TITLE_RUN.findall(s) if JOB_NOUN.search(t)} | find(s)
        elif not A_PERSON.search(s):
            out["later" if over else "said"] |= find(about)
    return {**{k: {x for x in v if len(x.split()) > 1} for k, v in out.items()}, "no": no}


def stated(subject, body, company="", known=frozenset()):
    """The titles that say which application an email is about. A shorter form of one that is also there in full is left
    out when one of the two is the heading ("Senior UX Designer, AI" in the subject, "the Senior UX Designer role" below
    it). With both in running text they may well be two roles."""
    n = named(subject, body, company, known)
    return {s for s in n["said"] if not any(s != o and inside(s, o) and (s in n["heading"] or o in n["heading"]) for o in n["said"])}


def level(text):
    return LEVELS & set(title(text).split())


def other_role(role, said):
    """The email names a role, and it is not this one: one group of companies can write for several. A shorter or longer
    form of the same title ("Product Designer" for "Senior Product Designer, Growth") counts as this one, one of another
    level ("Staff Product Designer" for "Product Designer") does not."""
    mine = words(role)
    return bool(mine and any(words(s) for s in said)) and not any(words(s) and (words(s) <= mine or mine <= words(s)) and level(s) <= level(role) for s in said)


def fits(said, apps):
    """The applications a stated title can mean. "Senior UX Designer" can mean "Senior UX Designer, AI" as well as the plain
    one: companies shorten their own titles, so both are returned, and nothing is closed on it."""
    on_file = {id(r): title(r["role"]) for r in apps}
    longer = [r for r in apps if inside(said, on_file[id(r)])]
    if longer:
        return longer
    part = [r for r in apps if inside(on_file[id(r)], said)]
    part = [r for r in part if not any(o is not r and on_file[id(o)] != on_file[id(r)] and inside(on_file[id(r)], on_file[id(o)]) for o in part)]
    if part:   # the stated title says more than the one on file: a third one there that also says more could be meant
        return [r for r in apps if level(said) <= level(r["role"]) and any(r is p or inside(on_file[id(p)], on_file[id(r)]) for p in part)]
    # The company words its own title another way ("Staff-Level / L6" for "Staff, L6"): the one application whose title has
    # the same words as the stated one, give or take, and a word of its own that no other application there has.
    s, job = words(said), lambda x: {w.rstrip("s") for w in title(x).split() if JOB_NOUN.fullmatch(w)} - LEVELS
    return [r for r in apps if s & (words(r["role"]) - set().union(*(words(o["role"]) for o in apps if o is not r)))
            and (s <= words(r["role"]) or words(r["role"]) <= s) and job(said) == job(r["role"]) and level(said) <= level(r["role"])]


def another_named(app, apps, text):
    """The email also names the title of another application there, wherever it stands."""
    mine = title(app["role"])
    rest = f" {title(text)} ".replace(f" {mine} ", " | ")
    return any(inside(title(o["role"]), rest) for o in apps if o is not app and not inside(title(o["role"]), mine))


def match_application(rows, company, subject, body):
    apps = [r for r in rows if r["kind"] == "job" and co(r["company"]) == co(company)]
    if not apps:
        return None
    known = frozenset(w for r in apps for w in title(r["role"]).split())
    n, said = named(subject, body, company, known), stated(subject, body, company, known)
    if ANOTHER_ONE.search(watch.clean_text(body)) or n["no"] and all(WE_FILLED.search(s) and not TO_APPLICANTS.search(s) for s in n["no"]):
        return None
    if len(apps) == 1:
        app, other = apps[0], lambda s: other_role(apps[0]["role"], [s])
        ok = not other_role(app["role"], said | n["later"] | n["beside"]) and not any(map(other, n["refused"] | n["person"])) and all(map(other, n["live"]))
        ok = ok and not any(other_words(s, app["role"], app["company"]) for s in n["no"])
        return app if ok and app["outcome"] in OPEN else None
    if not said and not n["refused"] or n["person"] or any(A_PERSON.search(s) for s in n["no"]) or STILL_OPEN.search(watch.clean_text(body)):
        return None
    meant = [fits(s, apps) for s in said | n["refused"]]
    app = meant[0][0] if meant[0] else None
    ok = app and app["outcome"] in OPEN and all(len(m) == 1 and m[0] is app for m in meant)
    ok = ok and not any(other_words(s, app["role"], app["company"]) for s in n["no"])
    ok = ok and not any(app in fits(s, apps) for s in n["live"]) and not another_named(app, apps, f"{subject} | {body}")
    return app if ok else None


def after_applying(app, iso):
    """An answer to this application cannot be older than the application."""
    sent = app.get("applied_at") or app.get("date_sent") or ""
    try:
        when = datetime.fromisoformat(sent.replace("Z", "+00:00"))
    except ValueError:
        return True
    got = datetime.fromisoformat(iso.replace("Z", "+00:00"))
    return got.date() >= when.date() if when.tzinfo is None else got >= when


def plain(text):
    return " " + " ".join(re.findall(r"[a-z0-9]+", text.lower())) + " "


FIRST_WORD = re.compile(r"^\W*(held|settled)\b\s*:", re.I)
HELD = re.compile(r"\b(?:unverified|unsure|suspected[- ]fraud|likely fraud|very likely real|real (?:no|rejection)|please confirm|question for \w+|domain differs|trust check failed|held back)\b|\b(?:dkim|dmarc|spf) (?:fail\w*|none|is (?:not|an?other))\b|\bnot (?:been )?(?:verified|confirmed|proved)\b|\b(?:could|can) ?(?:not|n.t) (?:be )?(?:tied?|place|verif\w+|confirm\w*)\b|\bsender (?:is )?(?:not|could)\b|\b(?:address|sender) we (?:do not|don.t) know\b|\b(?:for|until) \w+ (?:to )?(?:confirms?|answers?|decides?)\b|\b(?:asked|needs|left for|noted for|waiting for|decision by|,? for) (?-i:[A-Z])\w+(?:\W*$|\W+to\b|.s word\b)|\bleft for a person\b", re.I)
# ... or because it could not tell which application was meant ...
UNCLEAR_WHICH = re.compile(r"\b(?:unclear|not clear|unsure|cannot tell|can.t tell|could not tell|(?:does not|doesn.t|cannot|can.t) say) (?:which|whether)\b|\bwhich (?:role|application|one)(?: it is)? (?:is )?(?:unclear|not clear)\b|\b(?:fits|names) (?:both|neither|no role)\b", re.I)
SETTLED = re.compile(r"\boutside[- ](?:of )?grind\b|\bnot through grind\b|\b(?:applied|sent)\b[^.;]{0,40}\b(?:him|her|them|your|my)sel(?:f|ves)\b|\b(?:for|of|about|at) (?:the |an? )?(?:another|other|different|wrong) (?:role|application|company|person)\b|\b(?:already (?:logged|recorded|handled|rejected|closed)|logged already)\b|\b(?:second copy|duplicate|same e-?mail)\b|\bnothing (?:new|to (?:log|change))\b|\bnot (?:a|an) (?:rejection|decision|no)\b|\b(?:fake|phishing|scam|fraud, reported|sent by mistake|(?:he|she|they|\w+) withdrew|someone else\w*|leave it open|newsletter|digest|job alert|invoice|proposal|asks for)\b", re.I)
READ_AS = re.compile(r"^\W*(?:received|receipt|other|interview|assessment|offer|invit\w+|reminder|verification|account|bounced|next step)\b", re.I)


def unread(block):
    read = field(block, "Read by Claude")
    return not read or read.lower().startswith("not yet")


def read_as_other(block):
    read = field(block, "Read by Claude")
    if unread(block):
        return False
    first = FIRST_WORD.match(read)
    if first:
        return first.group(1).lower() == "settled"
    held = UNCLEAR_WHICH.search(read) or HELD.search(read) and not SETTLED.search(read)
    return not held or bool(READ_AS.search(read))


def sender_proved(raw):
    """DMARC: the mail server confirmed that the address is the sender's own. It says nothing about whose it is."""
    head = raw.split("\n\n", 1)[0]
    return bool(re.search(r"^Authentication-Results: .*\bdmarc=pass\b", head, re.M))


def tidy(text, most=400):
    """A value on its way to another program's command line: one line, no control characters, and not endless."""
    t = watch.one_line(text).encode("utf-8", "ignore").decode("utf-8")
    return t if len(t) <= most else t[:most].rsplit(" ", 1)[0] + " ..."


CARD_YES, CARD_NO = "It's real: log the rejection", "Leave the application open"


def board_dir(inbox):
    dirs = [os.environ.get("GRIND_BOARD"), os.path.join(os.path.dirname(os.path.abspath(inbox)), "answer-board")]
    return next((d for d in dirs if d and os.path.exists(os.path.join(d, "questions.json"))), None)


def card_id(app, iso):
    """One card per email, to the minute: an answer about a fake in the morning must not hide the real one in the evening."""
    return f"rejection-real-{app['id'][:60]}-{iso[:16].replace(':', '')}".lower()


def card_says(answer):
    """"yes", "no", "words" (his own words that a person has to read) or "" (not answered yet)."""
    a = " ".join(watch.clean_text(answer).lower().split())
    if not a:
        return ""
    if a == CARD_YES.lower() or a == CARD_NO.lower():
        return "yes" if a == CARD_YES.lower() else "no"
    doubt = re.search(r"\b(other|another|wrong|different|not|no|never|fake|scam|fraud|leave|unsure|maybe|but|\w+n't)\b", a)
    if re.match(r"(yes|yeah|yep|it's real|it is real|real|log it|log the)\b", a) and not doubt:
        return "yes"
    return "no" if re.match(r"(no|nope|leave|it's (a )?fake|it's not real|fake|scam)\b", a) else "words"


def card_answer(board, cid):
    try:
        a = json.load(open(os.path.join(board, "answers.json")))
        a = a.get("answers", a).get(cid)
    except (OSError, ValueError, AttributeError, TypeError):
        return ""
    a = a.get("value", a.get("answer", "")) if isinstance(a, dict) else a
    return str(a[0] if isinstance(a, list) and a else a or "")


def on_board(board, cid):
    try:
        return any(q.get("id") == cid for q in json.load(open(os.path.join(board, "questions.json")))["questions"])
    except (OSError, ValueError, KeyError, TypeError):
        return False


def ask_on_board(board, ws, app, iso, sender, sentence, why):
    """A rejection nobody can place never stays only in a log: he is asked."""
    tool = os.path.join(HERE, "..", "..", "answer-board", "scripts", "add-question.mjs")
    if not board or not os.path.exists(tool):
        return False
    when, sender = f"{iso[:10]} at {iso[11:16]} UTC", tidy(sender, 160)
    help_ = (f'An email of {when} says: "{tidy(sentence)}" It came from {sender}, {why}, so it is not logged yet. If you know the email is '
             f"real, pick the first option and the application is marked as rejected. If you are not sure, leave it open: nothing is "
             f"lost. Do not open its links.")
    r = subprocess.run(["node", tool, "--workspace", ws, "--dir", board, "--id", card_id(app, iso), "--text",
                        f"Is the rejection of {when} for {app['role']} really from {app['company']}?", "--type", "single", "--options", f"{CARD_YES}|{CARD_NO}",
                        "--group", "At your desk", "--blocker", "email", "--help", help_, "--company", app["company"], "--title", app["role"]],
                       capture_output=True, text=True)
    if r.returncode != 0:
        print(f"auto-intake: the card for {app['id']} could not be added: {tidy(r.stderr, 200)}", file=sys.stderr)
    return r.returncode == 0


def first_pass(ws, app_id, hours):
    """Likely causes, read from the answers that were sent. Facts only; Claude finishes the analysis."""
    lines = []
    path = os.path.join(ws, "applications", app_id, "form-answers-submitted.md")
    sent = open(path).read() if os.path.exists(path) else ""
    for row in sent.splitlines():
        cells = [c.strip() for c in row.split("|")[1:-1]]
        if len(cells) < 2:
            continue
        q, a = cells[0].lower(), cells[1]
        if re.search(r"authori[sz]|right to work|work permit|legally|eligib", q) and re.match(r"(no\b|i do not|not )", a.lower()):
            lines.append(f"- Work rights: \"{cells[0]}\" answered \"{a}\". A common auto-reject rule.")
        elif re.search(r"sponsor", q) and a.lower().startswith("yes"):
            lines.append(f"- Sponsorship: \"{cells[0]}\" answered \"{a}\".")
        elif re.search(r"based in|located in|currently (live|reside)", q) and a.lower().startswith("no"):
            lines.append(f"- Location: \"{cells[0]}\" answered \"{a}\".")
        elif re.search(r"salary|compensation|pay expect", q):
            lines.append(f"- Salary asked: \"{a}\" (check it against the role's local market).")
    if hours is not None and hours < 48:
        lines.append(f"- Speed: {hours:.1f} hours from applying. Under 48 hours usually means a screen on form answers, not a read of the CV.")
    return lines


def refresh_company_list(ws, inbox, dry_run=False):
    """The watcher runs under launchd, which can't read the drive, so it works from a copy of the tracker's company
    names. A company missing from that copy can't be matched, and an interview from it would only read "needs
    reading". This script runs from Terminal before every scheduled run, so the copy is never a run behind."""
    names = watch.companies(ws)
    if names and not dry_run:
        path = os.path.join(inbox, "companies.json")
        with open(path + ".tmp", "w") as f:
            json.dump(sorted(names), f, indent=1)
        os.replace(path + ".tmp", path)


def minute(block):
    """The email's own time, to the minute, as outcomes.csv keeps it ("2026-12-13T10:00"), or ""."""
    m = re.match(r"(\d{4}-\d{2}-\d{2}) (\d{2}:\d{2}) UTC", field(block, "Date"))
    return f"{m.group(1)}T{m.group(2)}" if m else ""


def entries(day_file):
    """(text before the first entry, the entries) of a day's log."""
    doc = open(day_file).read()
    starts = [m.start() for m in ENTRY.finditer(doc)] + [len(doc)]
    return doc[:starts[0]], [doc[starts[i]:starts[i + 1]] for i in range(len(starts) - 1)]


def company_of(block):
    """(company, whether it is only what a suspected fake claims), from the watcher's entry."""
    company = field(block, "Company in tracker")
    claims = re.match(r"no match \(claims to be (.+)\)$", company)
    if claims:
        return claims.group(1), True
    return ("" if company.startswith("no match") else company), False


def answered_already(rows, company, at, text, mails):
    if not at:
        return False
    same = [co(r["company"]) for r in rows if r["outcome"] == "rejected" and (r.get("replied_at") or "")[:16] == at]
    here = same.count(co(company))
    if here and here >= len(mails.get((co(company), at), ())):
        return True
    plain = f" {title(text)} "
    return any(c != co(company) and not mails.get((c, at)) and f" {title(c)} " in plain for c in same)


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--workspace", required=True)
    ap.add_argument("--inbox", default=os.path.expanduser("~/Library/Application Support/Grind/inbox"))
    ap.add_argument("--dry-run", action="store_true")
    a = ap.parse_args()
    watch.READS_LEFT[0] = 16   # two questions an email, where the watcher asks one
    ws = a.workspace
    outcomes_path = os.path.join(ws, "profile", "outcomes.csv")
    refresh_company_list(ws, a.inbox, a.dry_run)
    logged, asked, board = [], [], board_dir(a.inbox)
    cutoff = (datetime.now() - timedelta(days=LOOK_BACK_DAYS)).strftime("%Y-%m-%d")
    files = [f for f in sorted(glob.glob(os.path.join(a.inbox, "20*.md"))) if os.path.basename(f)[:10] >= cutoff]
    mails = {}   # (company, minute) -> the different emails that came then
    for f in files:
        for n, b in enumerate(entries(f)[1]):
            if field(b, "Folder") == "INBOX" and minute(b) and company_of(b)[0]:
                mails.setdefault((co(company_of(b)[0]), minute(b)), set()).add(field(b, "Message-ID") or f"{f}#{n}")

    def settle(block):
        """One email. Returns the entry to write back when it was logged, else None."""
        if field(block, "Folder") != "INBOX" or field(block, "Status") == "logged" or read_as_other(block):
            return None
        trust = field(block, "Trust")
        full = field(block, "Full text")
        full_path = os.path.join(a.inbox, full) if full else ""
        if not full_path or not os.path.exists(full_path):
            return None
        raw = open(full_path, errors="ignore").read()
        subject, text = ENTRY.match(block).group(2), raw.split("\n\n", 1)[-1]
        body = " ".join(text.split())
        kind, sentence = watch.classify(subject, body)
        if kind != "rejection":
            return None
        company, fake = company_of(block)
        at = minute(block)
        if not company or not at:
            if unread(block):
                print(f"auto-intake: {tidy(field(block, 'From'), 100)}: says no, and names no company on file; left for Claude")
            return None
        rows = list(csv.DictReader(open(outcomes_path, newline="")))
        if answered_already(rows, company, at, f"{subject} {body}", mails):
            return None
        app = match_application(rows, company, subject, text)
        if not app:   # nothing open there: already settled. Two that could be meant: said, for a run to read
            there = [r for r in rows if co(r["company"]) == co(company)]
            if unread(block) and (not there or any(r["outcome"] in OPEN for r in there)):
                print(f"auto-intake: {company}: a rejection that names none of the open applications there clearly; left for Claude")
            return None
        iso = f"{at}Z"
        if not after_applying(app, iso):
            return None
        answer = card_says(card_answer(board, card_id(app, iso))) if board else ""
        if answer == "words":
            print(f"auto-intake: {company}: the card about its rejection was answered in his own words; left for Claude to read")
        if answer in ("no", "words"):
            return None
        if answer != "yes" and os.environ.get("GRIND_NO_SECOND_READ") != "1":
            watch.READS_FILE = os.path.join(a.inbox, "second-reads.json")   # the watcher's own answers: an email is read by the model once
            kind, sentence, how = watch.agreed((kind, sentence), watch.second_read_once(subject, body))
            if kind != "rejection" or how != "both":
                print(f"auto-intake: {field(block, 'Company in tracker') or 'a reply'}: the two reads did not both say rejection; left for Claude")
                return None
            roles = list(dict.fromkeys(r["role"] for r in rows if r["kind"] == "job" and co(r["company"]) == co(company)))
            which = watch.which_refused_once(subject, text, company, roles)
            if not which or not which["sure"] or [roles[n] for n in which["refused"]] != [app["role"]]:
                print(f"auto-intake: {company}: the two reads did not both pick {tidy(app['role'], 80)}; left for Claude")
                return None
        other = watch.mail_trust.another_name(app["company"], f"{field(block, 'From')}\n{subject}\n{text}")
        known = trust.startswith("looks legitimate") and not fake
        if answer != "yes" and (not known or other or not unread(block)):
            why = (f"which calls the company {tidy(other, 80)}" if known and other else "and a run that read it did not log it" if known else
                   f"an address that is not known to be {app['company']}'s" if sender_proved(raw) else "and the mail server could not confirm that the address is real")
            if board and on_board(board, card_id(app, iso)):
                return None
            if a.dry_run:
                print(f"would ask about {app['id']}: {tidy(sentence)}")
                return None
            done = ask_on_board(board, ws, app, iso, field(block, "From"), sentence, why)
            asked.extend([f"{app['company']} ({app['role']})"] if done else [])
            print(f"auto-intake: {company}: says no, {why}; {'asked on the board' if done else 'left for Claude'}")
            return None
        sender = tidy(field(block, "From"), 200)
        style = "--template" if re.search(r"no-?reply|noreply|do-not-reply", sender, re.I) else "--personal"
        if a.dry_run:
            print(f"would log {app['id']}: {tidy(sentence)}")
            return None
        r = subprocess.run(["node", os.path.join(HERE, "intake.mjs"), app["id"], "--rejected", iso, "--from", sender, style],
                           cwd=ws, capture_output=True, text=True)
        if r.returncode != 0:
            print(f"auto-intake: intake failed for {app['id']}: {r.stderr.strip()[:300]}", file=sys.stderr)
            return None
        hours = None
        for row in csv.DictReader(open(outcomes_path, newline="")):
            if row["id"] == app["id"] and row.get("hours_to_reply"):
                hours = float(row["hours_to_reply"])
        quote, day, clock = tidy(sentence.replace("\u2019", "'")), at[:10], at[11:16]
        logged.append(f"{app['company']} ({app['role']})")
        # Tracker: status and a dated note (CRLF kept when the file has it).
        tpath = os.path.join(ws, "tracker.csv")
        traw = open(tpath, newline="").read()
        trows = list(csv.reader(io.StringIO(traw)))
        h = trows[0]
        mine = [t for t in trows[1:] if t and co(t[0]) == co(app["company"]) and t[1] == app["role"]]
        exact = [t for t in mine if t[0].strip().lower() == app["company"].strip().lower()]   # two clients of one agency, one title
        if not exact and len(mine) > 1:
            print(f"auto-intake: {app['company']}: two rows of the tracker could be {app['id']}; neither was changed")
            mine = []
        for t in exact or mine:
            if t:
                t[h.index("Status")] = "rejected"
                t[h.index("Last update")] = day
                t[h.index("Notes")] += f' | {day} rejected: "{quote}" (auto-logged)'
        with open(tpath, "w", newline="") as f:
            csv.writer(f, lineterminator="\r\n" if "\r\n" in traw else "\n").writerows(trows)
        notes = os.path.join(ws, "applications", app["id"], "notes.md")
        if os.path.exists(notes):
            with open(notes, "a") as f:
                f.write(f'- {day} {clock} UTC: rejected ({style[2:]}). "{quote}" Auto-logged; post-mortem: rejection-analysis.md\n')
        pm = os.path.join(ws, "applications", app["id"], "rejection-analysis.md")
        if not os.path.exists(pm) and os.path.isdir(os.path.dirname(pm)):
            with open(pm, "w") as f:
                f.write(f"# {app['company']}, {app['role']}: why it was likely rejected\n")
        if os.path.exists(pm):
            causes = first_pass(ws, app["id"], hours) or ["- Nothing in the sent answers stands out; read the CV and letter against the posting."]
            with open(pm, "a") as f:
                f.write(f'\n## First pass (auto-intake, {datetime.now():%Y-%m-%d %H:%M})\n\nTheir words: "{quote}"\n\n'
                        + "\n".join(causes) + "\n\nClaude finishes this post-mortem in the next session or run.\n")
        read = field(block, "Read by Claude")   # a run's own note is kept, and what was done is added to it
        note = f"{read} | Logged by auto-intake {datetime.now():%Y-%m-%d %H:%M}" if read and not read.lower().startswith("not yet") else \
            f'rejection: "{quote}" (auto-intake read the full text)'
        print(f"auto-intake: logged {app['id']}: \"{quote}\"")
        new = re.sub(r"^- Read by Claude: .*$", lambda _: f"- Read by Claude: {note}", block, flags=re.M)
        return re.sub(r"^- Status: .*$", "- Status: logged", new, count=1, flags=re.M)

    for day_file in files:
        head, blocks = entries(day_file)
        changed = False
        for i, block in enumerate(blocks):
            try:
                new = settle(block)
            except Exception as e:   # noqa: BLE001: one email that cannot be handled is named, and the rest are still read
                print(f"auto-intake: could not handle one email ({os.path.basename(day_file)}, {tidy(field(block, 'From'), 100)}): {type(e).__name__}: {tidy(e, 200)}", file=sys.stderr)
                continue
            if new:
                blocks[i], changed = new, True
        if changed:
            open(day_file, "w").write(head + "".join(blocks))
    if asked:
        watch.notify(f"{len(asked)} rejection{'s' if len(asked) > 1 else ''} to confirm on the board", "; ".join(asked)[:200])
    if logged:
        r = subprocess.run(["node", os.path.join(HERE, "auto-lessons.mjs")], cwd=ws, capture_output=True, text=True)
        print((r.stdout or r.stderr).strip()[-400:])
        watch.notify(f"Logged {len(logged)} rejection{'s' if len(logged) > 1 else ''}, lessons updated", "; ".join(logged)[:200])


if __name__ == "__main__":
    main()
