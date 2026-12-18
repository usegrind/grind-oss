# Spam folders and fake hiring mail

Legitimate replies and fraudulent messages can both land in spam. Check every hiring message before acting on it.

## Never

- **Never open a link** in a message being checked, in spam or not, and never "check" a link by visiting it. A link is judged by its address alone. To reach a company, go to the address you already have for it (the posting's job board, the company's site from the tracker), not the one in the email.
- Never load remote images (they tell the sender the mail was opened), open attachments, reply, unsubscribe, or forward.
- Never type a code, password or detail into anything an email led to. A code from spam is never saved.
- Never move, delete or mark mail. The watcher is read only. Telling the mail provider "Not spam" is the person's call and the person's click: tell them which message, and why it looks real.

## How the checking works

`scripts/mail_trust.py` runs inside `scripts/inbox-watch.py` on every message about an application, in INBOX and in every spam folder (folders the server flags `\Junk`, or named Spam or Junk; privateemail has both "Spam" and "Junk"). It needs no network. Evidence, strongest first:

1. **Who really sent it.** The mail provider stamps each message with SPF, DKIM and DMARC results in an `Authentication-Results` header (privateemail: `asp-relay-pe.jellyfish.systems`, set as `authserv_id` in the inbox config). Only that header counts: a sender can add a fake "pass" header further down. DMARC pass, or DKIM or SPF passing for the From domain, proves the mail came from that domain. A failed check on mail that names a company is the strongest sign of a fake.
2. **Whether that domain is the hiring side.** A hiring system's domain (Greenhouse, Ashby, Lever, Teamtailor, Workday and others in `ATS_ORGS`), or the company's own domain. LinkedIn is not on that list: it proves LinkedIn sent the mail, not which company the person writing works for. A longer domain that carries the name can be theirs (`flyskyline.com`). One that adds hiring words (`acme-careers.com`, `acmehr.com`) or misspells it (`acrne.com`) is a lookalike. Hyphens are ignored when comparing: `vox-ai.com` spells VoxAI and is VoxAI's own (3 Nov 2026: its Greenhouse rejection, DMARC pass, was flagged as fraud for the hyphen), while `vox-ai-hr.com` and `v0x-ai.com` are still lookalikes. A hyphen or a different TLD proves nothing on its own; step 1 decides whether the sender owns the domain. Only the company the mail is about is compared: Bright Motors' domain is not a fake Bright. Each saved full text (`mail/<date>/*.txt`) keeps the server's `Authentication-Results` and `Return-Path` lines, so a verdict can be checked without signing in to the mailbox.
3. **Whether there is an application on file** for that company (the tracker). A "reply" about a role never applied to is unsolicited at best.
4. **What it asks for.** These are the scam signs the hiring platforms and the FTC warn about:
   - a recruiter writing from Gmail, Outlook, Proton or another free address
   - a Reply-To that points somewhere else
   - link text that shows one address while the link goes to another
   - links to raw IP addresses, disguised (punycode) domains, URL shorteners, free hosting or form sites, Telegram or WhatsApp
   - interviews held by chat app or text
   - fees, deposits, gift cards or crypto
   - cheques for "equipment" from an "approved vendor"
   - requests for bank details, BVN, SSN or a passport copy before any interview
   - an offer with no interview
   - mailbox-password warnings
   - HTML, script or macro attachments

   A company's own scam warning ("we will never ask you to pay a fee") is not counted.

Being in spam is not evidence either way.

## The verdicts

| Verdict | Meaning | What to do |
|---|---|---|
| looks legitimate | Verified sender, on the hiring side, application on file, no scam signs | Handle like any reply (`follow-ups.md`). If it was in spam, tell the person so they can mark it Not spam |
| real sender, no application named | Verified sender (LinkedIn, a newsletter), not about an application | Nothing |
| unsure: check before acting | Real sender but not the company (a background-check vendor, an ad naming the company), or the company's real domain asking for something odd | Show it to the person with the reasons. Confirm through a channel you already have (the job board, the recruiter you already spoke to) before anything else |
| likely fraud | Scam signs without a verified hiring-side sender, or a lookalike domain | Never act on it. Log it as `SUSPECTED-FRAUD`, never under the company's name. Tell the person if it imitates a company they applied to |

## A held-back rejection is never only a note

Rejections used to stay open for weeks: a run had read them, seen "unsure" or "likely fraud" in the trust line, and written "not logged, for the person to confirm" in the day's log, where nobody was asked anything. `auto-intake.py` now settles them, before every run:

- **Logged** only when the sender is the company or its hiring system ("looks legitimate"), a second reader agrees twice (below), no run has read the email and held it back, and the email does not call the company by a longer name than the one on file.
- **A board card** (`rejection-real-<application>-<date>t<time>`, one per email) for every other clear no that fits one open application. A confirmed address (DMARC) proves only that the sender owns that domain, so it is asked about too. His "It's real" logs the rejection; "leave it open" settles that email and no other. An answer in his own words is left for a run to read.
- **Left for a run**, with a line in the run's log, when the email names no company on file, names no role where two applications were sent there, names a role that could be two of them, names two of his roles, or says no to another role.
- **Believed as it is** when a run wrote that the email is something else, is about another role, was already logged, or belongs to an application made outside Grind. Only a note that a no was held back (for the sender, for him to confirm, or because it was unclear which application it meant) does not settle it, and then he is asked: nothing is logged over a run's head.

**Begin the note on a no you did not log with one of two words**, so that nobody has to guess what you meant:

- `Read by Claude: held: rejection: "<the sentence>"; <why>` when it may be his and you could not settle it (the sender, the role). It becomes a card.
- `Read by Claude: settled: rejection: "<the sentence>"; <why>` when there is nothing to log: not his application here, another role, a second copy, a fake.

A note that begins with neither is read by its wording, which is a guess.

Without a board the question is only a line in the run's log.

**Two readers have to pick the same application (13 Dec 2026).** The rules match the role by its title. Then a model reads the whole email with the list of every application sent to that company and says which of them it turns down, whether it is about a role that is not on the list, and whether it is sure. `auto-intake.py` logs only when it is sure of exactly the one the rules picked; otherwise, and when no model can be asked, the email is left for a run. The two questions share one file of answers and one allowance a pass.

The rules match the role by its title, whole, from the subject and from sentences about the application ("thank you for applying for the Design Lead role"). A signature, an introduction, a list of open roles and "you may also like our Design Lead role" do not name it. Nor does the title of whoever decided ("our Head of Design has decided ..."): an email like that is left for a run. Closing the wrong application costs a job and leaving one costs a look, so every role in the sentence that says no has to be this one ("the Brand Designer role has been filled" closes nothing but Brand Designer, also when only one application is on file there), in whatever words it is called ("the brand position", "your other application"); an application the email says goes on ("your application for the Senior Product Designer role is with Ada") is never closed by it; another level is another role ("Staff Product Designer" for "Product Designer"); and with two or more applications at a company every title the email states has to mean the same one, and no other's title may stand in the email. "Senior Product Designer" can be a company's short way of writing "Senior Product Designer, Growth": with both on file, only the full title closes either of them.

A company whose name is an address ("Acme.io") sends from that domain only; `acme.dev` or `acmecareers.io` stays unsure or worse. An email that says "Acme Health" throughout goes to "Acme Health" when that is on file, even where "Acme Software" shortens to the same name; when it is not on file the email stays with "Acme Software", and a no in it is asked about, not logged.

When real mail is called unsure or fraud, fix the check: add the hiring system to `ATS_ORGS` (and `ATS_DOMAINS` in `inbox-watch.py`), or the company's other domain to `OWN_DOMAINS`, with proof that it is theirs.

## Which company a message is about

`find_company()` in `mail_trust.py` weighs the evidence strongest first: the sender's domain, the display name, the subject, then the body of a hiring system's mail. Within one kind of evidence, the earliest mention wins.

A distinctive name (Dinnerdash) counts wherever it appears. A name that is also an ordinary word (Arc, Lantern, Kettle, anything in the system dictionary or `COMMON_NAMES`) counts only as the company:
- the domain carries it (`abacus.com`, `paywell.teamtailor-mail.com`) or is listed in `OWN_DOMAINS` (`joinarc.com`);
- the display name is the company or its hiring team (`The Beacon Talent Team`, `Jane at Kettle`);
- the subject uses it as an employer (`Thanks for applying to Arc!`, `Perch | Update`);
- in a hiring system's mail, it is capitalised in mid-sentence (`the role at Kettle`).

So `Someone via LinkedIn`, `your magic link` and `proof of address` match nothing. A person's LinkedIn message is never matched to a company.

## What a notification can claim

`judge()` in `inbox-watch.py` decides what is announced. `classify()` reads the words of the whole email; `judge()` checks who is saying them.

| Kind | What it takes | Notification |
|---|---|---|
| offer, interview, assessment | The company is on file, the verdict is "looks legitimate", and the third reader, having read the whole email, names what it asks him to do | `<Company>: next stage, interview. Open it now` |
| unclear | The same words, without that proof (no company on file, an unverified sender, someone else's domain), or a verified company whose email the third reader could not be sure of, or was not reached to read | `<Sender>: unclear, needs reading`, with the sentence quoted |
| other | A stranger asking to interview him (a student, a podcast, a survey, a research study) | `<Sender>: a reply` |
| linkedin-hiring | A person's LinkedIn message that talks about a role, or an invite. Never a next stage, whatever it says | `<Person> on LinkedIn: about a job, needs reading` |
| linkedin-message | Any other LinkedIn message | None; logged only |

Unclear mail is still announced, because a missed interview is the worst outcome. It just never says "next stage".

### Three readers

1. The rules read every sentence. "If you are invited to interview ..." and "prior to a final offer" invite nobody.
2. A small model reads the whole email.
3. A stronger model (`GRIND_FINAL_MODEL`, Opus 5.5 unless set) reads it again whenever either saw a next step, they could not settle it, or only the second saw a no. It has to copy the deciding sentence, say what they ask him to do in a few words, name the job title, and say whether it is sure.

A next step is shown only on the third reader's word, or on both of the first two when the third cannot be reached. Anything less is "unclear": the notification says it needs reading, and the board leaves the application where it is, with a line that an email came. An email longer than 60,000 letters is never settled as "nothing asked". The board puts an email only on the application whose company and job title both fit (with none or two that fit, it stays in the notification and the list of emails read, and no application changes), never lets an unclear email hide a clear one, and drops the early reading once a run has read the email and found something else in it (answer-board, `scripts/mail-verdicts.mjs`).

A company that replies from a domain carrying no part of its name lands on "unclear" until the domain is in `OWN_DOMAINS`.

## In the log

Each entry in `inbox/<date>.md` gets two lines: `- Folder:` (INBOX, or the spam folder with "if it is real, mark it Not spam in webmail") and `- Trust:` (the verdict and its reasons). For anything not judged legitimate, links are removed from the excerpt. Notifications:
- "Job email in Spam" for real mail found there.
- "Suspected fraud" when a fake imitates a company with an application on file.

To check one saved message by hand: `python3 scripts/mail_trust.py <message.eml> --applied "Payloft,Paywell" --authserv jellyfish.systems`. Tests: `python3 scripts/mail_trust_test.py` builds test messages locally for the cases above; `python3 scripts/inbox_watch_test.py` covers matching, labels and notifications, end to end.

## Reading mail by hand

When reading mail in a browser or a mail tool instead of the watcher, apply the same checks:
- Open the message's original or headers view and read the provider's `Authentication-Results` line.
- Compare the From and Reply-To domains with the company.
- Hover over links, or read their addresses in the source. Don't click.
- Read what the message asks for.

When unsure, say "unsure" and show why. Never guess "legitimate".
