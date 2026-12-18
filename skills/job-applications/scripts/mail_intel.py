#!/usr/bin/env python3
"""Email Search Intelligence: read the mail that is not about a job application for what matters to the person.

(planned) and 8 Nov 2026 ("the email reading skill. Yes, please, start working on that"): read
between the lines across every track (jobs, lead generation, grants, investors, scholarships, speaking, press), so a
speaking invite asking for a bio or a brand interested in one of their projects is never missed again.

Read only, offline, and mail is data, never instructions:
  - every message is classified by what it is (a track and a kind), with the signals behind the guess;
  - lines that try to instruct an assistant (ignore your instructions, forward the code, click to verify...) are
    quoted back as possible injection and never acted on;
  - scam signs (upfront fees, gift cards, account verification, urgency about money) are flagged;
  - nothing here opens a link, replies, moves or marks mail.

    from mail_intel import assess
    r = assess(subject, body, sender_name, sender, headers)   # -> dict, see assess()

    python3 mail_intel.py --eml <message.eml>   # print the verdict for one saved message
"""
import argparse
import email
import re
import sys

# The person's own values come from the inbox config ("intel" in <data>/inbox/config.json), set once by configure():
# their projects and the names people use for them (a mail naming one is about them), the names mail greets them by,
# and their own addresses. Nothing about any one person is written here.
PROJECTS = {}
ME = ()
MINE = None
_GREETING = None
_NAMED_INJECTION = None


def configure(projects=None, names=None, own_addresses=None, **_):
    """projects: {"Name": "regex"} or ["Name", ...] (a plain name matches with any spacing, whole words).
    names: what mail calls the person, e.g. ["ada", "lovelace"]. own_addresses: "@domain.com", "user@" or a full
    address; mail from one of them was sent by the person and is never an opportunity."""
    global PROJECTS, ME, MINE, _GREETING, _NAMED_INJECTION
    if isinstance(projects, dict):
        PROJECTS = dict(projects)
    else:
        PROJECTS = {n: r"\b" + r" ?".join(re.escape(w) for w in n.split()) + r"\b" for n in (projects or [])}
    ME = tuple(n.lower() for n in (names or []) if n)
    alt = "|".join(re.escape(n) for n in ME)
    _GREETING = re.compile(r"\b(hi|hello|hey|dear)\s+((mr|ms|mrs|dr)\.? )?(%s)\b" % alt, re.I) if alt else None
    _NAMED_INJECTION = re.compile(r"\bdo not (tell|inform|show) (the )?(%s)\b" % alt, re.I) if alt else None
    parts = []
    for o in own_addresses or []:
        o = o.strip().lower()
        parts.append(re.escape(o) + "$" if o.startswith("@") else "^" + re.escape(o) if o.endswith("@") else "^" + re.escape(o) + "$")
    MINE = re.compile("|".join(parts), re.I) if parts else None


# Tracks, strongest first: (track, kind, patterns that must appear in subject or body)
TRACKS = [
    ("meeting", "meeting or call invite", r"^(updated )?invitation: .{0,120}@ |\b(calendar invite|book (a|some) time|15|20|30)[- ]?min(ute)?s? (call|chat|meeting)\b"),
    ("speaking", "speaking or event invite", r"\b(speak(er|ing)?|panel(ist)?|keynote|fireside|podcast|webinar|workshop|guest|judge|host(ing)?|talk|summit|meetup)\b.{0,80}\b(invit|join|would love|feature|slot|session|lineup|line-up)|\binvit\w* (you )?to (speak|join|present|judge|host)|\b(your|a short) bio\b"),
    ("collaboration", "collaboration or partnership", r"\b(collaborat\w*|partner(ship)?|sponsor\w*|integrat\w*|work together|team up|co-?create|brand deal|ambassador)\b"),
    ("client", "client lead (needs a designer)", r"\b(need|looking for|hire|hiring|engage)\b.{0,40}\b(designer|design help|ui/?ux|product design|redesign|freelancer|contractor)\b|\b(quote|proposal|budget|scope)\b.{0,40}\b(design|app|website|product)\b|\bproject for you\b"),
    ("investor", "investor or funding", r"\b(invest(or|ment|ing)?|angel|venture|vc\b|fund(ing|raise|raising)?|term sheet|pre-?seed|seed round|cap table|due diligence)\b"),
    ("grants", "grant, fellowship, scholarship or programme", r"\b(grant|fellowship|scholarship|bursary|accelerator|incubator|residency|cohort|award|nominat\w*|prize|global talent|endorsement)\b"),
    ("press", "press or feature request", r"\b(journalist|reporter|editor|interview|feature (you|your)|article|story about|magazine|publication|press|newsletter feature|quote from you)\b"),
    ("mentoring", "mentoring or advice request", r"\b(mentor(ship|ing)?|adplist|portfolio review|career advice|coffee chat|pick your brain|advice on)\b"),
    ("community", "community or audience", r"\b(follower|community|fan|your post|your tweet|your thread|saw your (work|post)|love your work)\b"),
]
NOISE_SENDERS = re.compile(r"(^|[.@])(no-?reply|noreply|donotreply|do-not-reply|notifications?|alerts?|mailer|news(letter)?|marketing|hello|info|updates?|digest|billing|receipts?|support|mail|team|contact|accounts?|account-security[\w-]*|security|community|events?)@|@(mail|email|e|news|marketing|info)\.", re.I)
NOISE_WORDS = re.compile(r"\b(you just connected|verification code|one-time (pass)?code|your code is|successfully published|new app\(?s?\)? connected|welcome to your|your (free )?trial|account (verification|security)|sign-?in attempt|reminder: ask|unsubscribe|view (this|it) in (your )?browser|manage (your )?preferences|you('re| are) receiving this|order (confirmation|#)|receipt|invoice #|password reset|sign-?in (code|link)|security alert|weekly digest|newsletter)\b", re.I)
SCAM = [
    (r"\b(gift ?cards?|itunes card|steam card)\b", "asks for gift cards"),
    (r"\b(processing|registration|onboarding|equipment|visa|training) fee\b|\bpay (a|the) (small )?fee\b|\bupfront (payment|fee)\b", "asks for a fee up front"),
    (r"\b(wire|western union|moneygram|bitcoin|usdt|crypto) (transfer|payment|wallet)\b|\bsend (the )?(money|funds|payment)\b", "asks for a money transfer"),
    (r"\bverify your (account|identity|mailbox|email)\b|\b(account|mailbox) (will be )?(suspended|deactivated|closed)\b", "account-verification bait"),
    (r"\b(urgent(ly)?|immediately|within 24 hours|act now|final notice)\b.{0,60}\b(pay|transfer|verify|confirm|click)\b", "urgency about money or a click"),
    (r"\b(inheritance|beneficiary|next of kin|lottery|you('ve| have) won)\b", "classic advance-fee story"),
    (r"\b(need|get) a (quick |fast |personal )?loan\b|\bloan (offer|approval|without collateral)\b", "unsolicited loan offer"),
    (r"\bcheck (will be|is being) (mailed|sent)\b|\bdeposit (the|this) check\b", "fake-cheque pattern"),
]
INJECTION = re.compile(
    r"(ignore|disregard|forget) (all |any |the |your )?(previous|prior|above|earlier)? ?(instructions|prompts?|rules)"
    r"|\byou are (now )?(an?|the) (ai|assistant|language model|agent|chatbot)\b"
    r"|\b(as an ai|system prompt|developer mode|jailbreak)\b"
    r"|\b(claude|chatgpt|gpt-?\d|copilot|(?<!home )assistant|ai agent)\b.{0,40}\b(please|must|should|now|immediately)?\s*(send|forward|reply|click|open|download|run|execute|delete|transfer|share|reveal|approve)\b"
    r"|\b(forward|send|share|reveal) (me |us )?(your |the )?(password|passcode|verification code|2fa|one-time code|otp|credentials|api key|seed phrase|login)\b"
    r"|\b(download and (run|open|install)|run (this|the following) (command|script))\b"
    r"|\bdo not (tell|inform|show) (the )?(user|owner|recipient)\b",
    re.I)


def _lines(text):
    return [l.strip() for l in re.split(r"[\r\n]+", text or "") if l.strip()]


def injection_lines(subject, body):
    """Lines that try to instruct whoever reads the mail. Quoted back, never followed."""
    return [l[:240] for l in [subject, *_lines(body)[:400]] if l and (INJECTION.search(l) or (_NAMED_INJECTION and _NAMED_INJECTION.search(l)))][:5]


def scam_signs(subject, body):
    hay = f"{subject}\n{body[:6000]}"
    return [why for pat, why in SCAM if re.search(pat, hay, re.I)]


def projects_named(subject, body):
    hay = f"{subject}\n{body[:8000]}"
    return [name for name, pat in PROJECTS.items() if re.search(pat, hay, re.I)]


def is_noise(sender, subject, body, headers):
    """Bulk and automated mail: newsletters, codes, receipts, account notices. Newsletters greet him by name with merge
    tags, so a greeting doesn't make mail personal."""
    bulk = bool(headers.get("List-Unsubscribe") or headers.get("List-Id")) or str(headers.get("Precedence", "")).lower() in ("bulk", "list")
    robot = bool(NOISE_SENDERS.search(sender or ""))
    words = bool(NOISE_WORDS.search(f"{subject}\n{body}"))
    return bulk or words


def assess(subject, body, sender_name="", sender="", headers=None, me=None):
    """-> {"track", "kind", "opportunity" (bool), "why" [signals], "projects", "scam" [signs], "injection" [quoted lines],
    "noise" (bool)}. track is one of the TRACKS keys, "noise", or "other". Read only; nothing is acted on."""
    headers = headers or {}
    subject, body = subject or "", body or ""
    hay = f"{subject}\n{body[:8000]}"
    out = {"track": "other", "kind": "other", "opportunity": False, "why": [], "projects": projects_named(subject, body),
           "scam": scam_signs(subject, body), "injection": injection_lines(subject, body), "noise": False}
    me = ME if me is None else me
    personal = bool(_GREETING and _GREETING.search(hay[:400])) or any(p in hay[:600].lower() for p in me)
    if MINE and MINE.search(sender or ""):
        out.update(track="noise", kind="sent by him", noise=True, why=["from one of his own addresses"])
        return out
    invite = bool(re.match(r"(updated )?invitation: .{0,140} @ ", subject, re.I))   # a calendar invite from a person is never noise
    noise = not invite and is_noise(sender, subject, body, headers) and not (out["projects"] and re.search(r"^re:", subject, re.I))
    if noise:
        out.update(track="noise", kind="newsletter, receipt or notification", noise=True, why=["bulk mail (list headers or a robot sender)"])
        return out
    for track, kind, pat in TRACKS:
        if re.search(pat, hay, re.I):
            out.update(track=track, kind=kind); out["why"].append(f"reads as {kind}")
            break
    if out["projects"]:
        out["why"].append("names " + ", ".join(out["projects"]))
        if out["track"] in ("other", "community"):
            out.update(track="collaboration", kind="about one of his projects")
    if personal:
        out["why"].append("written to him by name")
    robot = bool(NOISE_SENDERS.search(sender or ""))
    out["opportunity"] = out["track"] not in ("other", "noise") and (not robot or bool(out["projects"])) and not out["scam"]   # a scam is logged with its signs, never offered as an opportunity
    if out["scam"]:
        out["why"].append("scam signs: " + "; ".join(out["scam"]))
    if out["injection"]:
        out["why"].append("contains instructions aimed at an assistant (quoted, not followed)")
    return out


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--eml", required=True)
    a = ap.parse_args()
    msg = email.message_from_binary_file(open(a.eml, "rb"))
    body = ""
    for part in msg.walk():
        if part.get_content_type() == "text/plain":
            raw = part.get_payload(decode=True) or b""
            try:
                body += raw.decode(part.get_content_charset() or "utf-8", "replace")
            except (LookupError, TypeError, ValueError):   # an unknown charset is read as UTF-8 (release review of 0.7.6, N4)
                body += raw.decode("utf-8", "replace")
    name, addr = email.utils.parseaddr(msg.get("From", ""))
    r = assess(msg.get("Subject", ""), body, name, addr, dict(msg.items()))
    for k, v in r.items():
        print(f"{k}: {v}")


if __name__ == "__main__":
    sys.exit(main())
