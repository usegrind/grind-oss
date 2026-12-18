#!/usr/bin/env python3
"""Is this hiring email really from the company it claims to be? Read only, and offline.

    python3 mail_trust.py <message.eml> [--applied "Payloft,Mira Health"] [--authserv jellyfish.systems]

Used by inbox-watch.py on every message about an application, in the inbox and in the spam folders
("check spam as well, but do not click any links ... be sure that it's a legitimate
email from the actual company, because most spam emails are fraudulent").

It never opens a link, loads an image or opens an attachment. Links are judged by their address only.

Evidence, strongest first:
1. Who really sent it: the receiving server's Authentication-Results header (the mailbox provider's own,
   matched by authserv-id; a sender can forge headers further down). DMARC pass, or DKIM/SPF passing for
   the From domain, proves the mail came from that domain.
2. Whether that domain belongs to the hiring side: an applicant tracking system (Greenhouse, Ashby, Lever,
   Teamtailor ...) or the company's own domain, and whether there is an application on file for it.
3. Known scam signs: a free-mail recruiter, a Reply-To elsewhere, a lookalike domain, link text that shows
   one address and points to another, chat-app interviews, fees, equipment cheques, ID or bank details,
   mailbox-password warnings, risky attachments.

Verdicts: "looks legitimate", "unsure: check before acting", "likely fraud". Being in spam is not evidence
either way: filters misfile real ATS mail (Paywell via Teamtailor, 30 Oct 2026).
"""

import argparse, email, json, re, sys
from email.header import decode_header, make_header
from email.utils import parseaddr
from functools import lru_cache
from html.parser import HTMLParser
from urllib.parse import urlparse

ATS_ORGS = {"ashbyhq.com", "greenhouse.io", "greenhouse-mail.io", "lever.co", "workday.com", "myworkday.com",
            "myworkdayjobs.com", "smartrecruiters.com", "teamtailor.com", "teamtailor-mail.com", "workable.com",
            "workablemail.com", "bamboohr.com", "recruitee.com", "jobvite.com", "icims.com", "rippling.com",
            "breezy.hr", "personio.de", "personio.com", "gem.com", "pinpointhq.com", "jazzhr.com", "applytojob.com",
            "dover.com", "wellfound.com", "calendly.com", "goodtime.io", "modernloop.io",
            "recruitee-mail.com", "peopleforce.io",
            "comeet-notifications.com", "breezy-mail.com", "pinpoint.email", "softgarden.io", "avature.net",
            "broadbean.net", "manatal.com",
            "criteriacorp.com", "testgorilla.com", "hackerrank.com", "hackerrankforwork.com", "codility.com",
            "codesignal.com", "coderbyte.com", "hirevue.com", "willo.video", "sparkhire.com", "vervoe.com",
            "harver.com", "shl.com", "talogy.com", "plum.io", "alvalabs.io", "testlify.com", "adaface.com",
            "imocha.io", "mettl.com", "karat.com", "byteboard.dev", "qualified.io", "hireflix.com", "vidcruiter.com",
            "myinterview.com", "canditech.io", "maki-people.com", "pymetrics.ai", "devskiller.com", "interviewing.io"}
# LinkedIn is not in that list on purpose: DMARC proves LinkedIn sent the mail, and says nothing about which company
# the person writing works for (a student's InMail once came out as "looks legitimate" for an employer).
FREE_MAIL = {"gmail.com", "googlemail.com", "outlook.com", "hotmail.com", "live.com", "msn.com", "yahoo.com",
             "ymail.com", "aol.com", "icloud.com", "me.com", "mac.com", "proton.me", "protonmail.com", "pm.me",
             "tuta.io", "tutanota.com", "tutamail.com", "gmx.com", "gmx.net", "mail.com", "mail.ru", "yandex.com",
             "yandex.ru", "163.com", "126.com", "qq.com", "zohomail.com", "inbox.com", "email.com"}
SHORTENERS = {"bit.ly", "tinyurl.com", "is.gd", "cutt.ly", "rebrand.ly", "shorturl.at", "ow.ly", "t.ly", "rb.gy",
              "tiny.cc", "s.id", "buff.ly", "goo.gl"}
CHAT_LINKS = {"t.me", "telegram.me", "telegram.org", "wa.me", "whatsapp.com", "signal.me", "signal.group"}
OPEN_HOSTING = {"sites.google.com", "forms.gle", "firebaseapp.com", "web.app", "weebly.com", "wixsite.com",
                "netlify.app", "vercel.app", "github.io", "000webhostapp.com", "glitch.me", "pages.dev", "r2.dev",
                "blogspot.com", "ipfs.io", "workers.dev", "square.site", "webflow.io", "framer.website"}
RISKY_ATTACH = re.compile(r"\.(exe|scr|js|jse|vbs|bat|cmd|com|msi|lnk|iso|img|html?|shtml|svg|hta|docm|xlsm|pptm|jar|apk)$", re.I)
ARCHIVE = re.compile(r"\.(zip|rar|7z|tar|gz)$", re.I)
SECOND_LEVEL = {"co", "com", "org", "net", "ac", "gov", "edu", "ltd", "plc", "or", "ne"}
NEGATED = re.compile(r"\b(?:never|not|won.?t|don.?t|doesn.?t|no one|nobody|beware|scam|fraud\w*)\b[^.!?]*$", re.I)
HIRING_AFFIX = re.compile(r"(?:careers?|jobs?|hr|recruit\w*|talent|hiring|apply|applicants?|offers?|onboard\w*|people|staffing|team|mail|inc|global|usa|official|hq)")
NAME_NOISE = {"inc", "ltd", "llc", "plc", "gmbh", "corp", "co", "the", "company", "group", "technologies", "labs", "hq"}
# Domains a company really sends from whose name a word match can't see (too short to count as "carries its name").
OWN_DOMAINS = {"Arc": ("joinarc.com",)}
# A company whose name is an address ("Acme.io"). Its domain is known exactly, so only that one is its own: acme.dev or
# acmecareerportal.com proves nothing.
NAME_IS_DOMAIN = re.compile(r"^([a-z0-9-]{3,})\.(?:com|io|ai|co|app|dev|net|org|tech|so|xyz|me|de|eu)$", re.I)


def own_domains(company):
    """By the name before any bracket: "Acme (Acme Retail, Acme Digital)" is Acme."""
    base = (company or "").split(" (")[0].strip()
    return OWN_DOMAINS.get(company) or OWN_DOMAINS.get(base) or ((base.lower(),) if NAME_IS_DOMAIN.match(base) else ())


LEGAL_SUFFIX = re.compile(r"\s+(?:Solutions|Technologies|Technology|Software|Systems|Labs|Group|Inc\.?|Ltd\.?|LLC|GmbH|Oy|AB)$", re.I)
# Company names that are ordinary words, or names of hiring systems, on top of what the system dictionary lists. A
# word match proves nothing for these: "reach us via email" names no employer, and "powered by Ashby" is not Ashby.
COMMON_NAMES = {"arc", "lantern", "abacus", "compass", "quillmark", "kettle", "hue", "beacon", "quip", "morgan", "perch",
                "ashby", "greenhouse", "lever", "workday", "workable", "linear", "notion", "ramp", "front", "bolt"}

RED_TEXT = [
    ("asks for money (a fee, deposit or transfer)", r"\b(?:processing|registration|training|onboarding|visa|application|background[- ]check) fee\b|\b(?:send|wire|transfer|pay)\b[^.]{0,40}\b(?:fee|deposit|funds|money)\b|\bgift ?cards?\b|\b(?:bitcoin|btc|usdt|crypto(?:currency)? wallet)\b"),
    ("equipment cheque or purchase (a classic job scam)", r"\b(?:cheque|check)\b[^.]{0,60}\b(?:equipment|laptop|deposit|vendor|purchase)\b|\bpurchase (?:the |your )?(?:equipment|laptop|software|devices?)\b|\bapproved vendor\b"),
    ("asks for ID or bank details", r"\bsocial security (?:number)?\b|\bSSN\b|\bbank (?:account )?(?:details|information|number)\b|\brouting number\b|\b(?:copy|scan|photo) of your (?:id|passport|driver.?s licen[cs]e|national id)\b|\bBVN\b"),
    ("interview by chat app or text", r"\b(?:interview|chat|meet|contact (?:me|us)|reach (?:me|us))\b[^.]{0,50}\b(?:telegram|whatsapp|signal|wickr|hangouts|wire app|skype id)\b|\btext(?:-based)? interview\b|\binterview (?:via|over|by) (?:text|chat|instant messag)"),
    ("mailbox or password lure", r"\bpassword (?:will |is about to )?expir|\b(?:validate|re-?activate) your (?:email|mailbox|account|password)\b|\bconfirm your password\b|\bmailbox (?:is )?(?:full|quota|storage)\b|\baccount (?:will be )?(?:suspended|deactivated|closed|terminated)\b|\bkeep (?:using )?(?:the )?same password\b"),
    ("offer without any interview", r"\b(?:you(?:'ve| have) been (?:selected|hired)|we are pleased to offer you the position)\b[^.]{0,80}\bwithout (?:an? )?interview\b|\bno interview (?:is )?(?:needed|required)\b"),
]
WARN_TEXT = [
    ("pressure to act fast", r"\b(?:within (?:the next )?(?:24|48) hours|immediately|urgent(?:ly)?|act now|final notice|last warning)\b"),
    ("pay far above the norm for little work", r"\$\s?\d{2,3}(?:\.\d\d)?\s?(?:/|per )\s?(?:hour|hr)\b[^.]{0,40}\b(?:no experience|from home|part[- ]time)\b"),
]


def whole(msg, name):
    try:
        return str(make_header(decode_header(msg.get(name, ""))))
    except Exception:
        return str(msg.get(name, "") or "")


def h(msg, name):
    return sane(name, whole(msg, name))


LONG = 1000   # characters: more than any real sender or subject line has


def sane(name, value):
    if len(value) <= LONG or name.lower() not in ("from", "reply-to", "sender", "subject"):
        return value
    if name.lower() == "subject":
        return value[:LONG]
    who, address = parseaddr(value)
    short = '"%s" <%s>' % (re.sub(r'["\\\\<>\r\n]', " ", who)[:300], address)
    return short if address and len(address) <= 320 and parseaddr(short)[1] == address else ""


def org(domain):
    d = (domain or "").lower().strip(".").split(":")[0]
    p = d.split(".")
    if len(p) >= 3 and len(p[-1]) == 2 and p[-2] in SECOND_LEVEL:
        return ".".join(p[-3:])
    return ".".join(p[-2:])


def in_set(domain, s):
    d = (domain or "").lower()
    return any(d == x or d.endswith("." + x) for x in s)


def tokens(company):
    """Ways a company's name shows up as a domain label: 'Mira Health' -> {'mirahealth', 'mira', 'health'}."""
    words = [w for w in re.sub(r"\(.*?\)", " ", company.lower()).replace("&", " and ").split() if w not in NAME_NOISE]
    words = [re.sub(r"[^a-z0-9]", "", w) for w in words]
    words = [w for w in words if w]
    out = {"".join(words)} if words else set()
    if words and len(words[0]) >= 3:
        out.add(words[0])
    return {t for t in out if t}


def name_forms(name):
    base = name.split(" (")[0].strip()
    short = LEGAL_SUFFIX.sub("", base)
    return [base] + ([short] if short != base and len(short) >= 4 else [])


_dictionary = None


def common_word(name):
    """A one-word company name that is also an ordinary word (the tracker grows daily, so the dictionary finds new ones)."""
    global _dictionary
    if _dictionary is None:
        try:
            with open("/usr/share/dict/words", errors="ignore") as f:
                _dictionary = {w.strip() for w in f if w[:1].islower()}
        except OSError:
            _dictionary = set()
    return " " not in name.strip() and (name.lower() in COMMON_NAMES or name.lower() in _dictionary)


_TEAM = r"(?i:hiring|recruiting|recruitment|recruiter|talent|careers?|people|jobs?|hr|team|acquisition)"
# "applying to Lantern Leap" is not Lantern: a capitalised word after the name makes it a longer name, unless it is a team or legal word.
_ENDS = r"(?![\w-])(?!\s+(?!(?:Inc|LLC|Ltd|GmbH|Corp|Team|Careers?|Recruiting|Recruitment|Hiring|Talent|People|HR)\b)[A-Z][a-z])"


@lru_cache(maxsize=None)
def _matchers(name):
    """(domain labels, display name, subject, body) tests for one company.
    A distinctive name (Dinnerdash) counts wherever it appears, in any case. A common word counts only as the company:
    the display name is the company or its hiring team, or the text uses it as an employer ("applying to Arc",
    "the Arc team"), capitalised. So "via LinkedIn", "magic link" and "proof of address" never match."""
    forms = name_forms(name)
    loose = [f for f in forms if not common_word(f)]
    strict = [f for f in forms if common_word(f)]
    labels = {re.sub(r"[^a-z0-9]", "", f.lower()) for f in forms}
    display, subject, body = [], [], []
    if loose:
        word = r"(?i:\b(?:" + "|".join(map(re.escape, loose)) + r")\b)"
        display, subject, body = [word], [word], [word]
    if strict:
        w = "(?:" + "|".join(sorted({re.escape(v) for f in strict for v in (f, f.title(), f.upper())})) + ")"
        display += [rf"^\W*(?:(?i:the)\s+)?{w}(?:\.\w+)?(?:\s+{_TEAM}\b.*)?\W*$", rf"(?:\b(?i:at|from)|@|[|,–—-])\s*{w}\W*$"]
        subject += [rf"\b(?i:to|at|with|from|join|joining|interest\s+in|application\s+for)\s+{w}{_ENDS}", rf"^\W*{w}\s*[:|–—-]\s",
                    rf"\[{w}\]", rf"[|–—-]\s*{w}\W*$", rf"\b{w}\s+(?i:application|interview|team|careers?|recruiting|recruitment|hiring|talent)\b"]
        # In a hiring system's mail: a capitalised word in mid-sentence is a name ("for the role at Kettle", "Thanks, Kettle"),
        # while "via our portal" stays lower case and "Via our portal" opens a sentence.
        body += [rf"(?<=[a-z,] )(?<!owered by ){w}{_ENDS}", rf"\b{w}\s+(?i:hiring|recruiting|recruitment|talent)\s+(?i:team|partner)\b", rf"\b{w}\s+(?i:team)\b"]
    return labels, re.compile("|".join(display)), re.compile("|".join(subject)), re.compile("|".join(body))


def domain_labels(domain):
    """The words of a sender's domain that can name a company. A hiring system's own name can't: paywell.teamtailor-mail.com
    gives {paywell}, no-reply@ashbyhq.com gives nothing."""
    d = (domain or "").lower().strip(".")
    o = org(d)
    sub = d[:-len(o)].strip(".")
    keep = sub if in_set(d, ATS_ORGS) else ".".join(x for x in (sub, o.split(".")[0]) if x)
    # Each word, and each dotted part with its hyphens dropped: vox-ai.com gives {vox, ai, voxai}, so it names VoxAI.
    return {x for x in re.split(r"[.-]", keep) if x} | {x.replace("-", "") for x in keep.split(".") if "-" in x}


_AFTER_NAME = {"inc", "llc", "ltd", "gmbh", "corp", "team", "careers", "career", "recruiting", "recruitment", "hiring", "talent", "people", "hr",
               "application", "applications", "update", "interview", "job", "jobs", "role", "position", "and", "is", "has"}


def _no_addresses(text):
    return re.sub(r"\S+", lambda m: " " if "@" in m.group() or "://" in m.group() or re.search(r"[\w-]\.[\w-]", m.group()) else m.group(), text)


def another_name(pick, text):
    forms, text = name_forms(pick), _no_addresses(text)
    if len(forms) < 2 or re.search(rf"\b{re.escape(forms[0])}\b", text, re.I):
        return ""
    after = {m.group(1) or "" for m in re.finditer(rf"\b(?i:{re.escape(forms[1])})\b(?:[ \t]+([A-Z][A-Za-z]+))?", text)}
    word = after.pop() if len(after) == 1 else ""
    return f"{forms[1]} {word}" if word and word.lower() not in _AFTER_NAME else ""


def find_company(names, sender_name, domain, subject, body="", read_body=False):
    """_find_company(), unless the email itself says it is from another company on file, one with a longer name. A longer
    name that is not on file ("Acme Europe", "Acme Candidate Update") changes nothing: no email loses its company to it."""
    pick = _find_company(names, sender_name, domain, subject, body, read_body)
    other = another_name(pick, f"{sender_name}\n{subject}\n{body}") if pick else ""
    if not other:
        return pick
    return next((n for n in sorted(names) if name_forms(n)[0].lower() == other.lower()), pick)


def _find_company(names, sender_name, domain, subject, body="", read_body=False):
    """The company on file a message is from or about, or None. Evidence, strongest first: the sender's domain, the
    display name, the subject, then the body (read_body). Within one kind of evidence the earliest mention wins, so a
    receipt from Pinecones that mentions Tunecast further down stays Pinecones (before this, set order picked one at random)."""
    names = sorted(names)
    labels = domain_labels(domain)
    hit = [n for n in names if org(domain) in own_domains(n) or _matchers(n)[0] & labels]
    if hit:
        return max(hit, key=len)
    for i, text in ((1, sender_name), (2, subject), (3, body if read_body else "")):
        if text:
            found = [(m.start(), -len(n), n) for n in names for m in [_matchers(n)[i].search(text)] if m]
            if found:
                return min(found)[2]
    return None


def near(a, b):
    """True when a is one edit from b (payloft vs paylott, payloftt)."""
    if abs(len(a) - len(b)) > 1 or a == b:
        return False
    i = 0
    while i < min(len(a), len(b)) and a[i] == b[i]:
        i += 1
    return a[i + 1:] == b[i + 1:] or a[i + 1:] == b[i:] or a[i:] == b[i + 1:]


def auth_results(msg, authserv=None):
    """The receiving server's verdicts. Only headers stamped by the mailbox provider count."""
    headers = msg.get_all("Authentication-Results") or []
    ours = [x for x in headers if authserv and x.split(";")[0].strip().lower().endswith(authserv.lower())]
    if not ours and headers and not authserv:
        ours = headers[:1]  # topmost: added last, by the receiving server
    res = {"dkim_pass": set(), "spf": None, "spf_domain": "", "dmarc": None, "found": bool(ours)}
    for hdr in ours:
        for part in re.sub(r"\s+", " ", hdr).split(";")[1:]:
            m = re.match(r"\s*(dkim|spf|dmarc)=(\w+)", part, re.I)
            if not m:
                continue
            method, result = m.group(1).lower(), m.group(2).lower()
            if method == "dkim" and result == "pass":
                d = re.search(r"header\.d=([^\s;]+)", part)
                if d:
                    res["dkim_pass"].add(d.group(1).lower())
            elif method == "spf" and res["spf"] in (None, "none"):
                res["spf"] = result
                d = re.search(r"smtp\.mailfrom=((?:\"[^\"]*\")?[^\s;]*)", part)
                at = d.group(1).lower().strip("<>").rsplit("@", 1)[-1].strip('".<>') if d else ""
                # A quote left open means a semicolon cut the address short ("company.io;x"@elsewhere.example): no domain is taken.
                res["spf_domain"] = at if re.fullmatch(r"[a-z0-9.-]+\.[a-z0-9-]{2,}", at) and d.group(1).count('"') % 2 == 0 else ""
            elif method == "dmarc" and res["dmarc"] in (None, "none"):
                res["dmarc"] = result
    return res


class _Links(HTMLParser):
    def __init__(self):
        super().__init__()
        self.links, self._href, self._text = [], None, []

    def handle_starttag(self, tag, attrs):
        if tag == "a":
            self._href, self._text = dict(attrs).get("href"), []

    def handle_data(self, data):
        if self._href is not None:
            self._text.append(data)

    def handle_endtag(self, tag):
        if tag == "a" and self._href is not None:
            self.links.append((self._href, " ".join(self._text).strip()))
            self._href = None


def parts(msg):
    text, html, attachments = [], [], []
    for p in msg.walk():
        if p.is_multipart():
            continue
        name = p.get_filename()
        if name or (p.get("Content-Disposition") or "").lower().startswith("attachment"):
            attachments.append(name or "unnamed")
            continue
        try:
            payload = p.get_payload(decode=True) or b""
            s = payload.decode(p.get_content_charset() or "utf-8", "replace")
        except Exception:
            continue
        (html if p.get_content_type() == "text/html" else text).append(s)
    return "\n".join(text), "\n".join(html), attachments


def host(url):
    try:
        u = urlparse(url if "://" in url else "http://" + url)
        return (u.hostname or "").lower()
    except ValueError:
        return ""


def assess(msg, applied=(), authserv=None, claimed=None):
    """applied: company names with an application on file. claimed: the company the watcher matched, if any."""
    name, sender = parseaddr(h(msg, "From"))
    domain = sender.split("@")[-1].lower() if "@" in sender else ""
    from_org = org(domain)
    text, html, attachments = parts(msg)
    plain = text or re.sub(r"<[^>]+>", " ", html)
    blob = f"{h(msg, 'Subject')}\n{plain}"
    good, bad, warn = [], [], []
    for line in ("From", "Reply-To", "Subject"):
        n = len(whole(msg, line))
        if n > LONG:
            bad.append(f"its {line} line has {n:,} characters, which no real sender writes")

    # 1. Who really sent it.
    a = auth_results(msg, authserv)
    aligned_dkim = any(org(d) == from_org for d in a["dkim_pass"])
    aligned_spf = a["spf"] == "pass" and org(a["spf_domain"]) == from_org
    if not a["found"]:
        warn.append("no sender check from the mail server on this message")
        verified = False
    elif a["dmarc"] == "pass" or aligned_dkim or aligned_spf:
        verified = True
        good.append(f"sender verified: really sent from {from_org} ({'DMARC' if a['dmarc'] == 'pass' else 'DKIM' if aligned_dkim else 'SPF'} pass)")
    else:
        verified = False
        bad.append(f"sender NOT verified: the server's checks failed for {from_org} (DKIM {'pass for ' + ', '.join(sorted(a['dkim_pass'])) if a['dkim_pass'] else 'none/fail'}, SPF {a['spf'] or 'none'}, DMARC {a['dmarc'] or 'none'})")

    # 2. Does the domain belong to the hiring side?
    from_ats = in_set(domain, ATS_ORGS)
    company = claimed or find_company(applied, name, domain, h(msg, "Subject"), plain[:4000], True)
    label = from_org.split(".")[0].replace("-", "")
    company_domain = bool(company) and (label in tokens(company) or from_org in own_domains(company))
    # Only the company this mail is about is compared: Bright Motors' domain is not a fake Bright.
    # A real company can own a longer domain (flyskyline.com); an impersonator adds hiring words
    # (payloft-careers.com, payloft-hr.com) or misspells it (paylott.com).
    lookalike = carries_name = False
    stem = NAME_IS_DOMAIN.match((company or "").split(" (")[0].strip())   # "acme" of "Acme.io": enough to spot an imitation, never to trust a sender
    stem = stem.group(1).lower().replace("-", "") if stem else ""
    if company and not company_domain and not from_ats:
        for t in tokens(company) | ({stem} if stem else set()):
            if len(t) < 4:
                continue
            rest = label.replace(t, "", 1) if t in label else None
            if near(label, t) or (rest is not None and HIRING_AFFIX.fullmatch(rest)):
                lookalike = True
            elif rest is not None and t != stem:
                carries_name = True
    if from_ats:
        good.append(f"sent through a hiring system ({from_org})")
    if company_domain:
        good.append(f"domain is {company}'s own ({from_org})")
    if lookalike:
        bad.append(f"lookalike domain: {from_org} imitates {company}")
    elif carries_name:
        (good if verified else warn).append(f"domain carries {company}'s name ({from_org})")
    if domain in FREE_MAIL or from_org in FREE_MAIL:
        (bad if (company or re.search(r"recruit|talent|hiring|\bhr\b|careers", name, re.I)) else warn).append(f"sent from a free email address ({domain})")
    if company and company in applied:
        good.append(f"there is an application on file for {company}")
    elif company:
        warn.append(f"no application on file for {company}")
    if re.search(r"[\w.+-]+@[\w-]+\.[\w.]+", name or "") and org(re.search(r"@([\w.-]+)", name).group(1)) != from_org:
        bad.append(f"display name shows a different address than the real sender ({sender})")

    _, reply_to = parseaddr(h(msg, "Reply-To"))
    if reply_to and "@" in reply_to:
        rt = reply_to.split("@")[-1].lower()
        if org(rt) != from_org and not in_set(rt, ATS_ORGS) and not (company and org(rt).split(".")[0].replace("-", "") in tokens(company)):
            (bad if rt in FREE_MAIL else warn).append(f"replies would go to a different address ({reply_to})")

    # 3. Links, judged by their address only. Nothing is opened.
    lp = _Links()
    try:
        lp.feed(html)
    except Exception:
        pass
    links = lp.links + [(u, "") for u in re.findall(r"https?://[^\s<>\")\]]+", text)]
    link_hosts = set()
    for href, shown in links:
        hh = host(href) if href and not href.startswith(("mailto:", "tel:", "#")) else ""
        if not hh:
            continue
        link_hosts.add(hh)
        if re.fullmatch(r"[\d.]+", hh) or "xn--" in hh:
            bad.append(f"link to a raw address or disguised domain ({hh})")
        if in_set(hh, CHAT_LINKS):
            bad.append(f"link to a chat app ({hh})")
        if in_set(hh, SHORTENERS):
            warn.append(f"shortened link hides where it goes ({hh})")
        if in_set(hh, OPEN_HOSTING):
            warn.append(f"link to a free hosting or form site ({hh})")
        m = re.search(r"(?:https?://)?((?:[a-z0-9-]+\.)+[a-z]{2,})(?:/|\b)", shown.lower())
        if m and org(m.group(1)) != org(hh):
            sneaky = re.fullmatch(r"[\d.]+", hh) or "xn--" in hh or in_set(hh, SHORTENERS | OPEN_HOSTING | CHAT_LINKS)
            (bad if sneaky or not verified else warn).append(f"link shows {m.group(1)} but goes to {hh}")

    # 4. What it asks for.
    for label_, rx in RED_TEXT:
        if any(not NEGATED.search(blob[max(0, m.start() - 90):m.start()]) for m in re.finditer(rx, blob, re.I)):
            bad.append(label_)
    for label_, rx in WARN_TEXT:
        if re.search(rx, blob, re.I):
            warn.append(label_)
    for f in attachments:
        if RISKY_ATTACH.search(f or ""):
            bad.append(f"risky attachment ({f})")
        elif ARCHIVE.search(f or ""):
            warn.append(f"compressed attachment ({f})")

    bad, warn = list(dict.fromkeys(bad)), list(dict.fromkeys(warn))
    hiring_side = verified and (from_ats or company_domain or carries_name)
    if company and verified and not hiring_side and not bad:
        warn.insert(0, f"names {company} but was not sent by {company} or a hiring system ({from_org})")
    if bad and not hiring_side:
        verdict = "likely fraud"
    elif hiring_side and not bad and company and company in applied:
        verdict = "looks legitimate"
    elif verified and not bad and not company:
        verdict = "real sender, no application named"
    else:
        verdict = "unsure: check before acting"
    return {"verdict": verdict, "company": company, "sender": sender, "from_org": from_org, "verified": verified,
            "for": good, "against": bad, "warnings": warn, "link_hosts": sorted(link_hosts)}


def summary(r):
    why = r["against"] + r["warnings"] if r["verdict"] != "looks legitimate" else r["for"]
    return f"{r['verdict']}: " + "; ".join(why[:4] or r["for"][:3] or ["no strong signal either way"])


if __name__ == "__main__":
    ap = argparse.ArgumentParser(description=__doc__.split("\n")[0])
    ap.add_argument("eml")
    ap.add_argument("--applied", default="", help="comma-separated companies with an application on file")
    ap.add_argument("--authserv", default=None, help="authserv-id of your mail provider's Authentication-Results")
    a = ap.parse_args()
    m = email.message_from_bytes(open(a.eml, "rb").read())
    r = assess(m, [c.strip() for c in a.applied.split(",") if c.strip()], a.authserv)
    print(json.dumps(r, indent=1))
    print(summary(r), file=sys.stderr)
