#!/usr/bin/env python3
"""Turn verified hiring emails into new sources: careers pages to search, talent networks to join.

"for every job that rejects me and ... has something like me checking out their careers page ...
we log the careers page as a source for future job applications", and "some of them ... tell you to fill a form to
join their talent network ... only if you are 100% sure that it's legitimately from the company".

Nothing is opened here. Links are read from the full text the inbox watcher saved (it keeps links only in mail that
"looks legitimate": DMARC-verified from the company's own domain or its hiring system, with an application on file).
A link is kept only when its host belongs to that company: the sender's own domain, a domain carrying the company's
name, or a known hiring-system host whose address names the company, or a talent form the email itself offers as
the company's. Redirect, tracking and social links are dropped.

  - Careers pages: add-boards.mjs --write "Company=domain" adds the company's job board (or the watch list) so
    `npm run find` searches it; every page is recorded in data/mail-sources.json.
  - Talent networks: queued in data/talent-networks.json with status "new"; the scheduled runs fill them in Chrome
    (setup/scheduled-run-prompt.md), with the usual rules (no accounts, passwords, CAPTCHAs or codes).

Usage: mail-leads.py --workspace <dir> [--inbox <dir>] [--days 14] [--dry-run]
"""
import argparse, glob, json, os, re, subprocess
from datetime import datetime, timedelta
from urllib.parse import urlparse

HERE = os.path.dirname(os.path.abspath(__file__))
ENTRY = re.compile(r"^## ([A-Z-]+): (.*)$", re.M)
URL = re.compile(r"https?://[^\s)\"'<>]+")
ATS = ("myworkdayjobs.com", "greenhouse.io", "ashbyhq.com", "lever.co", "workable.com", "smartrecruiters.com",
       "bamboohr.com", "teamtailor.com", "recruitee.com", "personio.de", "personio.com", "jobvite.com", "icims.com")
TALENT_FORM_HOSTS = ("gem.com", "beamery.com", "avature.net", "phenompeople.com", "eightfold.ai") + ATS
DROP = ("linkedin.com", "instagram.com", "facebook.com", "twitter.com", "x.com", "youtube.com", "glassdoor.",
        "tiktok.com", "medium.com", "wellfound.com")
CAREERS = re.compile(r"/(careers?|jobs?|join(-us)?|work-with-us|open-positions|positions|vacancies|hiring)(/|$|[?#])|^careers?\.|^jobs\.|^join\.", re.I)
TALENT = re.compile(r"talent (network|community|pool|club)|join our (talent|community|network)|stay connected.{0,80}form|"
                    r"future (opportunities|openings|roles).{0,80}(form|sign up|join)|keep you in mind", re.I)


def field(block, name):
    m = re.search(rf"^- {re.escape(name)}: (.*)$", block, re.M)
    return m.group(1).strip() if m else ""


def base(host):
    parts = host.lower().split(".")
    return ".".join(parts[-3:]) if len(parts) > 2 and parts[-2] in ("co", "com") and len(parts[-1]) == 2 else ".".join(parts[-2:])


def slugs(company):
    w = re.findall(r"[a-z0-9]+", company.lower())
    out = {"".join(w)}
    if w and len(w[0]) >= 4:
        out.add(w[0])
    return {s for s in out if len(s) >= 4}


def careers_root(url):
    """https://acme.example/career/privacy -> https://acme.example/career: the page to search, not a subpage."""
    p = urlparse(url)
    m = re.search(r"^(.*?/(careers?|jobs?|join(-us)?|work-with-us|open-positions))(/|$)", p.path, re.I)
    return f"{p.scheme}://{p.netloc}{m.group(1)}" if m else url


def belongs(url, sender, company, around=""):
    host = (urlparse(url).hostname or "").lower()
    # A talent form on a forms service (Gem, Beamery ...) whose own address does not name the company counts when the
    # verified email offers it as the company's network in the same breath ("join the Kettle Talent Network ... form").
    if host.endswith(TALENT_FORM_HOSTS) and TALENT.search(around) and any(s in around.lower() for s in slugs(company)):
        return True
    if not host or any(d in host for d in DROP):
        return False
    sender_dom = base(sender.split("@")[-1].strip(">").lower()) if "@" in sender else ""
    names = slugs(company)
    if sender_dom and base(host) == sender_dom and not any(a in sender_dom for a in ATS + ("greenhouse-mail.io",)):
        return True
    if any(s in base(host) for s in names):
        return True
    where = f"{host}{urlparse(url).path}".lower()
    return any(host.endswith(a) for a in ATS + TALENT_FORM_HOSTS) and any(s in where for s in names)


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--workspace", required=True)
    ap.add_argument("--inbox", default=os.path.expanduser("~/Library/Application Support/Grind/inbox"))
    ap.add_argument("--days", type=int, default=14)
    ap.add_argument("--dry-run", action="store_true")
    a = ap.parse_args()
    src_path = os.path.join(a.workspace, "data", "mail-sources.json")
    tn_path = os.path.join(a.workspace, "data", "talent-networks.json")
    sources = json.load(open(src_path)) if os.path.exists(src_path) else []
    talent = json.load(open(tn_path)) if os.path.exists(tn_path) else []
    known = {s["url"] for s in sources} | {t["url"] for t in talent}
    cutoff = (datetime.now() - timedelta(days=a.days)).strftime("%Y-%m-%d")
    new_src, new_tn, boards = [], [], set()
    for day_file in sorted(glob.glob(os.path.join(a.inbox, "20*.md"))):
        if os.path.basename(day_file)[:10] < cutoff:
            continue
        doc = open(day_file).read()
        starts = [m.start() for m in ENTRY.finditer(doc)] + [len(doc)]
        for i in range(len(starts) - 1):
            block = doc[starts[i]:starts[i + 1]]
            kind = ENTRY.match(block).group(1)
            if kind in ("SUSPECTED-FRAUD", "CODE") or field(block, "Folder") != "INBOX":
                continue
            if not field(block, "Trust").startswith("looks legitimate"):
                continue
            company = field(block, "Company in tracker")
            if not company or company.startswith("no match"):
                continue
            full = field(block, "Full text")
            path = os.path.join(a.inbox, full) if full else ""
            if not path or not os.path.exists(path):
                continue
            text = open(path, errors="ignore").read()
            sender = field(block, "From")
            for m in URL.finditer(text):
                url = m.group(0).rstrip(".,;")
                try:
                    urlparse(url).hostname
                except ValueError:
                    continue
                around = text[max(0, m.start() - 250):m.end() + 100]
                if url in known or not belongs(url, sender, company, around):
                    continue
                p = urlparse(url)
                rec = {"company": company, "url": url, "found": datetime.now().strftime("%Y-%m-%d"),
                       "email": field(block, "Date"), "subject": ENTRY.match(block).group(2)[:120], "kind": kind.lower()}
                if TALENT.search(around) and (p.hostname or "").endswith(TALENT_FORM_HOSTS + tuple(slugs(company))) or "form" in p.path.lower() and TALENT.search(around):
                    rec["status"] = "new"
                    new_tn.append(rec)
                elif CAREERS.search(f"{p.hostname}{p.path}") or (p.hostname or "").endswith(ATS):
                    rec["url"] = careers_root(url)
                    if rec["url"] in known:
                        continue
                    new_src.append(rec)
                    boards.add(f"{company}={base(p.hostname)}" if not (p.hostname or "").endswith(ATS) else company)
                known.add(url)
    for r in new_src:
        print(f"careers page: {r['company']}: {r['url']}")
    for r in new_tn:
        print(f"talent network: {r['company']}: {r['url']}")
    if a.dry_run or not (new_src or new_tn):
        return
    os.makedirs(os.path.dirname(src_path), exist_ok=True)
    json.dump(sources + new_src, open(src_path, "w"), indent=1)
    json.dump(talent + new_tn, open(tn_path, "w"), indent=1)
    if boards:
        r = subprocess.run(["node", os.path.join(HERE, "add-boards.mjs"), *sorted(boards), "--write"], cwd=a.workspace,
                           capture_output=True, text=True, timeout=900)
        print((r.stdout or r.stderr).strip()[-800:])


if __name__ == "__main__":
    main()
