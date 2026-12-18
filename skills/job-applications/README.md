# job-applications

The main skill of Grind. It runs a job application, or an outreach to a client or an investor, end to end from your own files, and stops for your approval before anything is submitted or sent.

It holds the method only. Everything about you lives in your workspace (`profile/`, `applications/`, `outreach/`, `tracker.csv`), so the same skill works for anyone, in any field.

## What one application looks like

1. **Save the posting** word for word, with its link and the date read.
2. **Vet it:** knockout questions from the board's public data, application limits, earlier applications, scam signs, your hard no's, your work rights and pay floor. Two organisations are the same only when their website domains match.
3. **Map the fit:** each requirement to a sentence that exists in your documents, strong, partial or gap.
4. **Research** the organisation and the people hiring: what they said in public, with links and dates, and one hook.
5. **Tailor the CV** with your own method (`resume-sensei`), then pass the ATS check (parse 95+, every true must-have keyword).
6. **Write** the letter and any free-text answers from your answer bank and approved sentences; a question the bank does not cover goes to you word for word.
7. **Pre-submit review:** every answer read as the recruiter would, nothing that contradicts the CV, the final answers saved beside the application.
8. **You approve; it submits**, paced by the clock, and closes the browser tab once the application is confirmed.
9. **After:** replies read in full, one follow-up where the address takes replies, a post-mortem for every rejection, lessons proposed from patterns.

## Scripts

| Script | What it does |
|---|---|
| `scripts/find-jobs.mjs` | Reads public company boards on common applicant tracking systems for recent roles, with visa, code and years signals (`npm run find`) |
| `scripts/discover.mjs` | Finds new organisations hiring in your field from public feeds (`npm run discover`) |
| `scripts/add-boards.mjs` | Finds the public board of an organisation you name |
| `scripts/same-role.mjs` | Whether an opening was already applied to, across boards and reposts (`npm run same`) |
| `scripts/knockout-check.mjs` | Form questions that could auto-reject a true answer (`npm run knockout`) |
| `scripts/ats-check.mjs` | Scores a CV or letter the way a parser reads it (needs poppler) |
| `scripts/voice-check.mjs` | Flags generated-sounding writing and your banned phrases |
| `scripts/russian-roulette.mjs` | Deals the CV version when you test versions (your own split, from `resume-sensei`) |
| `scripts/review.mjs`, `patterns.mjs` | Follow-ups and post-mortems due, outcomes by pattern (`npm run review`) |
| `scripts/intake.mjs`, `auto-intake.py` | Logs a reply on its outcome row (`npm run intake`) |
| `scripts/auto-lessons.mjs` | Ranking lessons that apply themselves inside strict guardrails, with a control group and a veto (`npm run lessons`) |
| `scripts/inbox-watch.py` | The optional mail watcher: reads new mail in the inbox and spam (read only), logs replies, saves codes for you |
| `scripts/mail_trust.py` | Tells a real hiring email from a fake one, offline: sender checks, lookalike domains, scam signs |
| `scripts/mail-leads.py` | Turns careers pages and talent-network forms in verified mail into sources |
| `scripts/leftovers.mjs` | Makes sure no decided-on opening is left without a status |
| `scripts/tab-sweep.py` | Closes browser tabs on openings already applied to, and duplicate or blank tabs beside them |
| `scripts/polite-fetch.mjs` | Paced, polite requests to boards and feeds |
| `scripts/profile-config.mjs`, `outcomes-csv.mjs` | Read your settings and your outcome log |

## References

| File | Read it when |
|---|---|
| `references/profile-builder.md` | Setting up a workspace from a person's documents |
| `references/job-search.md`, `rate-limits.md` | Finding openings and adding sources, within each source's limits |
| `references/forms.md` | Reading and filling application forms |
| `references/resume.md`, `ats.md`, `russian-roulette.md` | Tailoring the CV, passing tracking systems, the version test |
| `references/writing.md` | Letters, answers and messages in your words |
| `references/research.md` | Researching organisations and people; proving two records are one organisation |
| `references/sending.md`, `follow-ups.md` | Sending in the right thread; following up |
| `references/mail-trust.md` | Judging whether a hiring email is real |
| `references/connections.md`, `cold-outreach.md` | After applying; writing to clients or investors |
| `references/learning.md` | Outcomes, post-mortems and lessons |
| `references/design-files.md` | Reading design files for evidence (designers) |

Start with `SKILL.md`.
