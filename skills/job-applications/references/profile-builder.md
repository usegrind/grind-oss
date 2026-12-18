# Building a person's profile from their data

This is how the skill learns anyone. Feed it a person's documents and it produces the files every other step reads. It never stores the person's data inside the skill.

## The workspace it produces

```
<workspace>/
  CLAUDE.md rules and an index, loaded by every session opened in the folder
  profile/
    facts.md the claims ledger: what can be said, how, and what never
    voice.md the measured voice, by channel, with approved samples
    links.md every link, plus the links block exactly as the person lays it out
    targeting.md roles, levels, industries, places, pay, deal-breakers, scoring rubric
    proof.md the proof bank: stories with numbers, indexed by theme
    sources.md every source read, its kind, date and trust level
    banned.txt phrases the voice check must reject (one per line)
    form-answers.md answers for the fields application forms ask (ASK where unknown): links by field type, screening questions, standing diversity answers
    answer-bank.md the person's own answers to free-text form questions, reused across applications
    outcomes.csv every application and outreach with what was sent and what happened (learning.md)
    lessons.md lessons from outcomes: watching, proposed, approved, retired (learning.md)
    platforms.md application limits, verification codes and form quirks by company
    open-questions.md claims in dispute, not used until the person answers
    ats-log.md how real tracking systems read the CV, and what was changed
  resume/ the CV source and build, if any
  applications/<company>-<role>/ one folder per application
  tracker.csv one row per opportunity, never deleted
```

A workspace that already exists keeps its own layout. Add only the missing files, and ask before restructuring.

## Step 1. Inventory the sources

List everything the person gives you and classify each source by kind:

| Kind | Examples | Used for |
|---|---|---|
| resume | CVs, old and current | facts, timeline, proof |
| credentials | awards, certificates, press, payroll or metrics screenshots | evidence for claims |
| work | case studies, portfolio copy, repos, product pages | proof bank |
| voice | emails they wrote and approved, posts, DMs, social archives | voice |
| brief | targeting notes, what they want next, pay, places | targeting |
| company | their own company's facts, decks, raise details | outreach, with confidentiality |
| history | who they already contacted and what happened | avoiding repeats |

Record each in `sources.md` with its path, date, kind and trust level. Never read places the person has put off limits.

## Step 2. Rank trust

When sources disagree, use this order and write down which one won:

1. What the person said in chat, dated.
2. Writing they approved and sent.
3. Signed or official documents (contracts, payslips, awards).
4. Their current CV.
5. Their public profiles and portfolio.
6. Older posts and older CVs.
7. Your inference. Mark it as inference and ask before using it.

Newer beats older for anything that changes: title, location, employer, availability, company status. If a conflict touches a draft, ask one short question instead of picking.

## Step 3. The claims ledger (`facts.md`)

One row per claim:

| Claim | Say it like this | Evidence | Status | Checked |
|---|---|---|---|---|
| Led a team of 9 | "built and led a team of 9 at its peak" | org chart, payroll, 2025 | verified | 2026-10-24 |

Status is one of: verified (evidence on file), confirmed by the person (no document, but they said so, dated), needs evidence (do not use yet), never use. Then three lists:

- **Do not say:** wrong or risky phrasings and the reason ("never call it a bank").
- **Confidential:** things that exist but never go into outreach (investor names, terms, disputes).
- **Volatile:** facts to reconfirm when older than 60 days (title, location, visa, pay, company role).

## Step 4. The voice (`voice.md`)

Measure, do not describe. From the person's own writing, separated by channel (formal email, professional posts, casual posts, DMs):

- average and longest sentence length, share of sentences under 12 words;
- paragraph length in sentences;
- how they open (greeting, first-line patterns) and how they sign off;
- punctuation rates per 100 sentences: em dashes, semicolons, exclamation marks, questions, parentheses;
- emoji and hashtag rates; contractions; "I" versus "we";
- how they use numbers (digits, rounding, units);
- words and phrases they repeat; words they never use;
- humour: whether, where and what kind.

Write the result as:

- **Keep:** five to ten rules drawn from the measurements, each with a short real example.
- **Never:** what they never do, plus what they have rejected in drafts, each with the date.
- **By channel:** what changes between email, LinkedIn, X and DMs. Outreach uses the most professional register even when casual posts are looser.
- **Approved samples:** one to three pieces they approved, verbatim, as the reference.
- **Sign-off and links block:** exactly as they write them.

Then put the hard bans in `banned.txt` so the voice check enforces them.

## Step 5. The proof bank (`proof.md`)

For each piece of work worth citing: the context, what the person did (first person), the result with a number, the source, and the themes it proves (for example fintech, onboarding, leadership, AI building, community growth, fundraising). Add a small index from theme to the best two stories. This is what the fit map draws from.

When the person's design files are reachable (Figma and the like), read them for evidence with `references/design-files.md`: what exists, counts, and which parts are theirs to claim. Record the verb they confirm ("made" or "led") with each story.

## Step 6. Targeting (`targeting.md`)

Roles and levels, industries ranked, company stage, locations and remote rules, work authorization by country, pay floor and target with currency, contract type, deal-breakers, and the 0 to 10 scoring rubric with its threshold. Add the outreach targets if the person also does cold outreach (investor profile, client profile, offer and price).

## Step 7. When the data is thin

Ask at most these, in one message, then build from the answers and say what is still missing:

1. What roles are you going for, at what level, and where can you work?
2. What pay do you need, and what would you like?
3. Paste your CV, or point me to it.
4. Paste one email or message you sent that you were happy with.
5. What are the two pieces of work you are proudest of, and what changed because of them?
6. Anything I must never say about you or your past employers?

## Step 8. Keep it alive

- Every edit the person makes to a draft becomes a dated rule in `voice.md` (see SKILL.md section 4).
- Every corrected fact goes into `facts.md` first, with the date and who confirmed it.
- Re-measure the voice when a large new writing sample arrives (an archive export, a batch of approved emails).
- Keep `CLAUDE.md` short. It holds the rules and the index, and points to the files above for detail.
