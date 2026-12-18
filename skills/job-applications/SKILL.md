---
name: job-applications
description: Run a job application end to end for a person, from their own files. Vets the posting, maps each requirement to real evidence, researches the company and the people hiring for the role (what they have said in public), tailors the CV, writes a bold cover letter or email in the person's own voice, fills application forms in the browser, sends replies in the right thread, and keeps the tracker. Also runs cold outreach to founders who need a designer and to investors, with the same research, voice and approval rules. Use when the user mentions a job, role, posting, application, cover letter, CV or resume tailoring, an application form, a hiring manager or recruiter, a referral ask, a follow-up, replying to an email about a role or an engagement, a cold email, a lead, a client prospect, or an investor.
---

# Job applications

This skill holds methods, never a person's facts. Everything about the person (claims, voice, links, targets) lives in their workspace and is read fresh every time. That is what lets it work for anyone: point it at a person's documents and it learns them with `references/profile-builder.md`.

## 1. Find the workspace and load the person

1. Read `workspaces.md` (next to this file) for known workspaces. If the user names a different folder, use that. If there is none, offer to set one up (section 6).
2. If the workspace is on an external drive that is not mounted, stop and say so. Do not fall back to old copies elsewhere.
3. Read, in this order, before writing a word: the workspace `CLAUDE.md` (or `README.md`), `profile/facts.md`, `profile/voice.md`, `profile/links.md`, and, where they exist, `profile/targeting.md`, `profile/proof.md` and `profile/open-questions.md`. A claim listed in open questions is not used until the person answers. Read the extra sources in `profile/sources.md` only when a step needs them.
4. Check freshness. Title, location, availability, salary, visa and company status change. If the profile's date for one of them is over 60 days old and the draft depends on it, ask one short question before using it.
5. If two sources disagree, the newer statement from the user wins, then approved sent writing, then the CV, then public profiles. Say which one you used. If it matters to the draft, ask.

## 2. Rules that never bend

- **No invented facts.** Every claim, number, title, date and employer must trace to `profile/facts.md` or to something the user said in this conversation. If it is not there, leave it out or ask. "Do not say" and confidential lists are absolute.
- **Nothing goes out without approval of the exact thing.** The user approves the final text, the subject, every recipient (To, CC, BCC) and every attachment, for each send or submit. A change after approval needs a new approval. Approval for one application never covers the next. The only exception is a standing rule the person has written into their workspace `CLAUDE.md` (for example, submit without asking when every answer comes from their answer bank). Follow that rule exactly as written, and keep its counter up to date.
- **The user does the account work.** Never create an account, type a password or solve a CAPTCHA for them. Stop and hand over. Demographic, disability and veteran questions are answered only from standing answers the person gave and wrote into their `form-answers.md`, with "prefer not to answer" where the person said to use it. Never infer them from a name, pronouns or nationality. Criminal-record questions are always the person's.
- **People research stays public and professional.** Work talks, posts, articles, interviews, the company's own pages. Never personal life, family, home location or private accounts. LinkedIn is read only through search results. Never browse it signed in, never connect, message or post there.
- **Run the voice check on every draft** before the user sees it: `node ~/.claude/skills/job-applications/scripts/voice-check.mjs <draft-file> --profile <workspace>/profile`. Fix every error. Read every warning and fix it unless the person's voice file says they write that way.
- **Report what happened, as it happened.** If a step was skipped, an attachment appeared, or something went wrong, say so plainly with what you saw.

## 2b. The autonomy ladder

New people guide the agent first. The **first five submissions** are approved one by one: the person sees the final answers and says "submit" each time, and every correction becomes a rule in their workspace. After the fifth, the workspace's `CLAUDE.md` may grant standing permission to submit without asking. Follow it exactly, and only within these guardrails, which protect the person's name, inbox and accounts:

- **Every answer is already approved.** Free text comes from the answer bank (cut, never rewritten). A new free-text question, a missing fact, or a form that needs anything outside the standing answers stops that application and goes into the day's batch of questions.
- **Checks pass.** The role is open, at or above the score threshold, inside the person's limits, and the CV passes the ATS and voice checks.
- **No spam signals.** Stay within the person's daily volume and each company's application limit. Never apply to the same role twice, or to more than two roles at one company on the same day. Leave a few minutes between submissions. No bulk or automated email from the person's address: emails stay one at a time and still need approval unless the workspace says otherwise.
- **Human checks are the person's.** A CAPTCHA or an emailed verification code stops the application at that step for them.
- **Report.** One daily list of what went out, what is waiting, and why anything stopped.

If anything is ambiguous, stop that one application and ask, and carry on with the rest.

## 3. One application, step by step

To find roles first, follow `references/job-search.md` (`scripts/find-jobs.mjs` reads company job boards' public APIs and ranks fresh roles).

Keep everything for one role in `applications/<company>-<role>/` (copy `_template/` if the workspace has one).

1. **Save the posting.** Paste it verbatim into `job-description.md` with the URL and the date read. Postings disappear.
2. **Vet it.** Read the posting and the form's questions from the job board's public data first (`references/forms.md`, "Read the form before the browser"): a knockout question the person cannot honestly answer yes to ends the application here. Treat one role posted once per region as one role. Check the company's application limits and the tracker for earlier applications there. Two companies are the same only when the evidence says so: the same website domain (from the posting, the board or the company's own page), never a shared word in the name ("Acme" is not "Acme Trading"). Read both in full; when the domain can't be found, research both, and if it's still unknown, treat them as different. A rejection or limit at one never carries to the other without that proof (`references/research.md`, "Same company? Prove it"). Is it open? Is it real? Scam signals: no company domain, pay to apply, chat-app interviews, a request for bank or ID details, a salary far above the band. Check it against `targeting.md` (location, level, salary floor, work authorization, deal-breakers). Score it 0 to 10: 8+ apply, 6 to 7 maybe, 4 to 5 stretch, below 4 skip. Below the person's threshold, tell the user why in two lines before doing more work.
3. **Map the fit.** Turn each requirement into a row: requirement, best evidence (a sentence that exists in their documents, with its source), strength (strong, partial or gap). Prefer evidence that says what they did and has a number over a bare list of skills. Write it to `fit-map.md`. Pick the two strongest proofs for this role, and name the one honest gap and the closest real proof for it.
4. **Research the company and the people.** Follow `references/research.md`. Output `research.md`: who the role likely reports to, two to four relevant people with what they have said in public (quote, link, date), recent company news, and one product observation. End with the single hook you recommend and why.
5. **Tailor the CV.** Follow `references/resume.md`: employers, titles held, dates and numbers never change; the headline, summary and how each role is framed do. When the workspace runs a CV test, the version comes from russian-roulette (`references/russian-roulette.md`): draw a card once the role is going ahead, build what it deals, and never pick the version by hand. Use the workspace's own build if it has one, save to the deliverables folder, and check the PDF renders before calling it done.
   Also load the `resume-sensei` skill: the person's own CV method (families, versions, their rules and whether versions are tested), and the questions to set it up when it is not set yet.
   Then make it pass an applicant tracking system (`references/ats.md`): write `keywords.txt` from the posting, run `scripts/ats-check.mjs <cv.pdf> --source <cv.txt> --keywords keywords.txt`, and fix until the parse score is 95 or more, fidelity 98% or more, and every true must-have keyword is in. Read the workspace's `profile/ats-log.md` first and add to it after.
6. **Write.** Free-text form answers come from the workspace's `profile/answer-bank.md` first; a question it does not cover goes to the person to answer in their own words (`references/writing.md`, "The person's own words first"). For letters and emails, follow `references/writing.md`. Save the working draft as `draft.md` in the role folder, and once approved, the final cover letter in the deliverables folder (`references/resume.md`, "Where the files go"). Run the voice check. Then show the user, in this shape:
   - the draft, exactly as it would go out;
   - "Why it says what it says": the hook and its source link, the two proofs and where they come from, any assumption you made;
   - what you need from them (approval, a missing fact, a choice).
7. **Deliver.**
   - By email: follow `references/sending.md`.
   - Through a form: follow `references/forms.md`.
   - LinkedIn, X or a referral DM: hand the user the text to send themselves.
8. **Record.** Add the application to the workspace's `profile/outcomes.csv` (`references/learning.md`). Update the role's row in `tracker.csv` (never delete rows), add a dated line to `notes.md`, and note the follow-up date (7 to 10 working days for no reply). Replies and follow-ups: `references/follow-ups.md`. At the start of a session, check the workspace's `inbox/` for new replies (including any found in spam) and list follow-ups that are due. Act on a reply only once its `Trust:` line says it is real (`references/mail-trust.md`); never open a link in a message being checked.

For cold outreach to a founder or an investor, the same steps apply with the target and ask changed: follow `references/cold-outreach.md`.

For a quick task (just a cover letter, just a form, just a reply), do only the steps it needs, but never skip steps 1 to 3 of the profile load, the voice check or the approval.

## 4. Learn from every edit

The person's voice file gets better every time they correct a draft. When the user changes wording, rejects a phrase or says "that doesn't sound like me":

1. Work out the rule behind the edit (not just the word), for example "no closing lines that sum up the paragraph".
2. Add it to `profile/voice.md` under Never or Keep, with the date and the before and after, in one or two lines.
3. If it is a phrase the script can catch, add it to `profile/banned.txt` (one pattern per line, `#` for comments).
4. Tell the user in one line what you recorded.

Facts work the same way: a corrected fact goes into `profile/facts.md` first, then any CV source, with the date and "confirmed by <name> in chat".

## 5. What good looks like

- The first two lines say who the person is, what they want, and why this company. No warm-up.
- Every claim is specific and true, and the strongest one comes first. The person is not undersold.
- The hook shows real attention to the person or company and connects to something the applicant has done. It is never flattery.
- The draft sounds like the person on a good day, not like a template or a model.
- The user can see where every fact and quote came from.

## 6. Setting up a new person

When there is no workspace, or the profile is thin, follow `references/profile-builder.md`. It covers what to collect, how to measure a voice from writing samples, how to build the claims ledger and proof bank, and the short interview to run when there is not enough data. Then add the workspace to `workspaces.md`.

## Files

| File | Read it when |
|---|---|
| `workspaces.md` | Every time, first |
| `references/profile-builder.md` | Setting up or refreshing a person's profile, including the answer bank |
| `references/job-search.md` | Finding fresh roles on company job boards, and ranking them |
| `scripts/find-jobs.mjs` | Reading Greenhouse, Ashby, Lever, Workable, SmartRecruiters, Gem and BambooHR boards for recent roles, with visa, code and years signals |
| `scripts/add-boards.mjs` | Turning company names (from Wellfound alerts or the person) into new boards for `extra-boards.json`, or a watch list when they have none |
| `references/design-files.md` | Reading the person's Figma (or other design) files for evidence, and settling what is theirs to claim |
| `references/research.md` | Researching the company and people (step 4) |
| `references/writing.md` | Writing any letter, email, note or form answer |
| `references/resume.md` | Tailoring the CV, and where CVs and cover letters are saved |
| `references/forms.md` | Filling an application form in the browser |
| `references/sending.md` | Sending or replying by email, any mail client |
| `references/learning.md` | Logging outcomes, the review, and turning patterns into approved lessons; ranking-only lessons that apply themselves (`scripts/auto-lessons.mjs`) |
| `scripts/review.mjs` | Follow-ups due today, reasons given, post-mortems due, reply speed, patterns and hypotheses with their evidence (`scripts/patterns.mjs`) |
| `scripts/intake.mjs` | Log a rejection or other answer on its outcomes row and start the post-mortem |
| `references/follow-ups.md` | Watching the inbox for replies, handling them, and following up when there is none |
| `scripts/inbox-watch.py` | Reading new mail in the inbox and the spam folders (read only), logging replies about applications, and collecting companies from Wellfound alerts |
| `references/mail-trust.md`, `scripts/mail_trust.py` | Reading spam, and telling a real hiring email from a fake one (sender checks, lookalike domains, scam signs; links never opened) |
| `references/cold-outreach.md` | Writing to founders who need a designer, or to investors |
| `references/connections.md` | After applying: finding the hiring side and connecting on LinkedIn, drafting messages (only when the workspace allows) |
| `scripts/tab-sweep.py` | Tabs: closes tabs on postings already applied to (the posting, its form, its thank-you page), second copies of a posting whose form is on another page (a posting open twice otherwise stays and is named: one copy may hold a filled-in form), and blank tabs beside job tabs, in every window of the browser the run works in, or of the browser and Dia when none is named (the browser tools only reach their own tab group); never the tab in front, a pinned one, or a page that is not one posting; run at the start and end of every browser run |
| `scripts/closed-postings.mjs` | Closed jobs leave the board: asks the postings behind the open cards, the ones past their day first, and marks a role `expired` in the queue only on proof (`scripts/posting-state.mjs`: the hiring system no longer lists it while the company's board answers, or its page is gone or says so in a whole sentence at two looks hours apart). A role with an ad and the company's own posting closes only when the company's does, and two jobs on one page are told apart by what stands after the "?" (`scripts/job-address.mjs`). A closed job is asked about again every 5 days for a month and gets its old status back when it is open. Never LinkedIn. Look only without `--write`; runs after the Feed Reader |
| `scripts/leftovers.mjs` | Nothing left behind: before every run, roles decided on but not sent ("later" written only in notes, questions answered but never re-queued, role folders that stopped with no reason) get a queue status the run acts on, "later" first; held roles near the end of their window are flagged |
| `references/russian-roulette.md`, `scripts/russian-roulette.mjs` | Which CV version (one page, full length with impact, or the original) an application gets: a shuffled deck with the person's own split for the families in the test (only when they turned the test on), a fixed version for the rest |
| `references/ats.md` | Making CVs and cover letters read correctly in applicant tracking systems, and learning from each application |
| `scripts/ats-check.mjs` | Scoring a CV or letter the way a parser reads it (parse, fidelity, keyword match) |
| `scripts/voice-check.mjs` | Checking any draft before the user sees it |
