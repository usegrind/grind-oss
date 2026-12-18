# Learning from every outcome

Every application teaches something, but one rejection teaches almost nothing on its own. The method: log every outcome next to what was sent, report patterns with the evidence behind them, and change behaviour only through lessons the person approves. Facts about the person never change this way.

## The outcome log

`<workspace>/profile/outcomes.csv`, one row per application or outreach, added when it is sent and updated as things happen. Never delete a row.

| Column | What goes in it |
|---|---|
| `id` | `<company>-<role>`, the role folder's name |
| `kind` | `job`, `investor` or `client` |
| `company`, `role` | As the posting or target writes them |
| `date_sent` | When it was submitted or sent |
| `channel` | `form`, `email`, `linkedin`, `referral` |
| `platform` | `ashby`, `greenhouse`, `lever`, `email`, ... |
| `contact` | A named person and address to follow up with. Blank when there is none |
| `cv_variant` | The CV version sent |
| `score` | The ranking score at the time |
| `age_bucket` | How old the posting was: `0-2d`, `3-7d`, `8-14d`, `15d+` |
| `sector`, `level`, `location_type` | From the posting (`remote`, `hybrid`, `onsite`) |
| `visa_needed` | `yes` or `no` for that role's country |
| `answers_used` | Answer-bank entries used, by heading |
| `outcome` | `no reply`, `received`, `rejected`, `interview`, `assessment`, `offer`, `withdrawn`, `closed` |
| `outcome_date`, `stage_reached` | When, and how far it got (screen, interview round, final) |
| `reason_given` | Their words, quoted, only if they gave one. Never a guess |
| `followups`, `followup_last` | How many follow-ups were sent, and the last date |
| `feedback_asks`, `feedback_last` | After a rejection with no reason: asks for feedback (two at most), and the last date |
| `notes` | Anything else, dated |

### What was sent, and how they answered

These columns let the review see *why*, not only *what*. Fill them when the application goes in, from `applications/<id>/form-answers-submitted.md`, the CV and the posting. **Blank means not known**, and blank values never count as evidence. A value starting with `~` was rebuilt from the rules in force at the time, not from a saved record (the review flags it). Lists are separated by `; `. Times are UTC, to the minute: `2026-10-28T11:10Z`.

| Column | What goes in it |
|---|---|
| `applied_at` | When it was submitted. If the click was not timed, the receipt email's time (receipts arrive within a minute or two) |
| `replied_at` | The first answer beyond a receipt (rejection, interview, assessment, a person writing). A later answer changes `outcome`, not this |
| `hours_to_reply` | `replied_at` minus `applied_at`, in hours, one decimal. Blank when either is only a date |
| `reply_kind` | `template` (standard text, no name, no reason) or `personal` (a person wrote to him) |
| `reply_route` | Can he answer it? `none` (no-reply sender, nothing invites a reply), `email`, `portal` |
| `title_used` | What went in the form's current or previous job title field |
| `employer_answer` | What went in the current or previous employer field. `(left blank)` if the field was left empty |
| `cv_headline` | The CV's headline line, exactly as sent (the second line of the CV's `.txt`) |
| `cover_letter` | `yes` (sent), `no` (not sent, field present or not known), `no field` (the form had nowhere to put one) |
| `countries_answered` | Countries ticked for "where do you anticipate working" |
| `posting_countries` | The countries (or region, e.g. `Europe`) the posting hires in |
| `country_locked` | `yes` when the posting restricts where the hire must live or work; `no` when it is open to his location |
| `sponsorship_answer` | His answer to "will you need sponsorship" (`yes`/`no`) |
| `posting_sponsorship` | What the posting says: `yes` (offers it), `no` (refuses it), `unstated` |
| `posting_relocation` | Whether the posting states relocation help: `yes`, `no`, `unstated` |
| `work_mode_answer` | What he answered for remote, hybrid or office. The posting's own mode is `location_type` above |
| `years_asked` | The years of experience the posting asks for, as a number, or `none` when it states none |
| `post_mortem` | Path to `applications/<id>/rejection-analysis.md`, once written |

The review derives a few readings from these: **visa fit** (country lock, visa needed, and whether the posting offers sponsorship or relocation), **countries ticked** (only the posting's, the posting's plus up to two, or wider), **title vs role** (the same job as the role, ignoring seniority, or a different one), **work mode vs posting** (match or mismatch) and **years asked** in buckets.

## The review

`node ~/.claude/skills/job-applications/scripts/review.mjs` from the workspace, at the start of each session and once a week in full. It writes `applications/_review/<date>.md` with:

1. Follow-ups that are due (the ladder in `follow-ups.md`). A rejection with `reply_route` `none` and no named contact gets no feedback ask.
2. Every reason a company gave, in their words.
3. **Post-mortems due:** rejections with no `applications/<id>/rejection-analysis.md` yet.
4. **How fast the answers came,** in buckets, with what each usually means. Under 48 hours usually means a screen on structured fields (location, work authorisation, sponsorship, knock-out questions, countries), so look at those answers before the CV. Two to seven days: a recruiter read the CV. One to three weeks: a hiring-manager review. Longer: often the role closed. These are rules of thumb, not evidence about one application.
5. **Patterns in what was sent:** groups on the readings above with at least three settled outcomes (`MIN_EVIDENCE`), whose progress rate or rate of rejection within 48 hours differs from the rest by 20 points or more. When every settled application shares the value (nothing to compare with), it says so instead of claiming a cause. Groups that describe the same applications are shown as one finding.
6. **Suspected, not yet patterns:** below three outcomes, a group whose settled applications all went nowhere *and* whose value is a known risk signal from the post-mortem checklist (visa fit with a silent or refusing posting, countries wider than the posting's, a title for a different job, no cover letter, work mode mismatch, employer left blank), or whose applications all progressed. Each is labelled a hypothesis, with how many more outcomes would confirm it, what would refute it, and which open applications will test it.
7. **What we would do differently,** one line per post-mortem, quoted from its "What we'd do differently" section.
8. **Gaps in the log:** how many applications are blank on the fields that matter, so they can be filled from the saved form answers.
9. Patterns by targeting (CV version, sector, visa needed, location type, posting age, channel, platform, level), as before, and every group's counts for reference.

An application counts as settled when it has an answer, or after 21 days with none. Code: `scripts/patterns.mjs` (tests: `node --test scripts/patterns.test.mjs`).

## From pattern to lesson

`<workspace>/profile/lessons.md` holds lessons in three states: watching, proposed, approved (and retired). To keep the loop honest:

- **No lesson from one outcome.** A single rejection is noise unless they said why. A stated reason can become a proposed lesson at once. A pattern needs at least three outcomes behind it.
- **Reasons beat guesses.** Their words go in quotes, with the source. Anything inferred is labelled as inferred.
- **Check the base rate before proposing.** Compare a group’s rejection rate with the overall rate. Check whether the evidence supports a narrower pattern.
- **Separate stated reasons from guesses.** When a platform identifies a screening answer as a mismatch, record that evidence. Do not infer which answer caused a rejection from a generic notice.
- **The person approves every lesson** before it changes anything, except the ranking lessons below that apply themselves. Show the evidence, the proposed change, and what would show it was wrong.
- **Lessons change method, never facts.** Search, ranking, which CV version, wording, timing, channel. Never a claim, a title, a date or a number.
- **One change at a time, then measure.** Note the date a lesson took effect. Compare the next batch with the one before. If the next ten or more applications don't improve, or get worse, propose retiring it.
- **Don't over-correct.** A lesson narrows what is tried, so keep trying the other path in a small share of applications (about one in five) so a wrong lesson can still be caught.
- **Platform facts are not lessons.** Limits, codes and form quirks go straight into the workspace's `platforms.md`.

### Lessons that apply themselves (ranking only)

Run `npm run lessons` in the workspace after the review to invoke `scripts/auto-lessons.mjs`. Keep previously approved changes intact.

- **What it may change:** a posting's ranking score, by at most 10 points per lesson and 10 in all, on readings known from the posting before applying: visa fit, the posting's sponsorship stance, work mode, years asked, posting age, sector, level, platform, channel, country lock.
- **The weight moves with the data**. Every run weighs each lesson again on all settled applications: effect = half the progress-rate gap plus half the fast-rejection gap between the postings it matches and the rest, times 40 points, shrunk by m / (m + 10) where m is the smaller side's count, capped at 10. Five against four moves a posting about 3 points; twenty against twenty can reach the cap; if the matching postings start doing better, the weight falls to zero and turns positive. Each change is printed and kept in the lesson's history.
- **What it never changes:** facts, titles, dates, numbers; any answer to a form question (sponsorship, work rights, countries, title, employer, work mode, salary); the wording of any answer, letter or message; pay floors; the role list and skip list; anything sent. Patterns on these stay proposals for the person.
- **Bar:** 5+ settled applications with the value, 3+ with another known value to compare against, and a 20-point gap in progress rate or rate of rejection within 48 hours, with both measures pointing the same way. Withdrawn applications don't count.
- **Pace:** at most one new lesson a week and three at a time. A reading that describes the same applications as an active lesson (80%+ overlap) is not adopted as a second lesson.
- **Control:** 1 in 5 matching postings ignore the lesson (fixed per posting and lesson), so a wrong lesson can still be caught.
- **Undo:** a lesson is never frozen, so it does not need retiring: when the evidence evens out its weight is zero and it moves nothing. The person can undo any lesson (`npm run lessons -- --undo <id>`); an undone lesson never comes back. A lesson the person approves on a rankable reading is tracked the same way (`npm run lessons -- --track "country lock=yes"`), outside the weekly and three-at-a-time caps.
- **Use in ranking:** for each posting, `npm run lessons -- --rank '<json>'` with the posting's readings (same column names as `outcomes.csv`, plus `url`) returns the adjustment; add it to the rubric score and name the lesson in the daily report line. Every adoption and every change of weight goes in the daily report too.

State is kept in `profile/lessons.json`; `profile/lessons.md` shows it in its own section, which the script rewrites. Tests: `node --test scripts/auto-lessons.test.mjs`.

## Rejection intake

The same day a rejection lands (the inbox watcher classifies it as `REJECTION` in `inbox/<date>.md`):

0. **Read the whole email first.** Confirm the outcome and the role before recording a rejection. An acknowledgment alone does not establish a rejection.

1. **Log it** from the workspace:
   `node ~/.claude/skills/job-applications/scripts/intake.mjs <id> --rejected <the email's Date, UTC> --from "<sender>" --template` (or `--personal`).
   It updates only that row of `profile/outcomes.csv`, keeping CRLF and every other byte: outcome, date, `replied_at`, `hours_to_reply` (from `applied_at`; pass `--applied <time>` with the receipt's time if `applied_at` has only a date), `reply_kind`, `reply_route` (a no-reply sender means `none`; override with `--route`), `--reason "<their words>"` if they gave one, and a dated note. `--dry-run` shows the changes first. The same works for `--interview`, `--assessment` and `--offer`.
2. **Classify the email.** Template: standard text, no name, no reason. Personal: a person wrote. Reply route: can he answer it, and to whom.
3. **Start the post-mortem.** Intake copies `templates/rejection-analysis.md` to `applications/<id>/rejection-analysis.md` with the timeline started, and fills `post_mortem`. Finish it by hand: compare the posting with `form-answers-submitted.md`, the CV and the letter. End with a one-line "What we'd do differently"; the review quotes it.
4. **Fill any blank "what was sent" columns** from the saved answers, so the outcome counts on every dimension.
5. **Update `tracker.csv`** (status, last update, a note) and the role's `notes.md`.
6. **Fix and propose.** A rule that was simply wrong is fixed the same day. Anything that is a pattern goes to the person as a proposed lesson, with its evidence, and only at three or more outcomes (or a stated reason).

## What counts as "it didn't work"

Rejected, no reply after the full follow-up ladder, or dropped after an interview. Each one gets a line in its role's `notes.md` with what was sent, so the review can compare like with like.
