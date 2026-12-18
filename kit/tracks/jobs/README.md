# Jobs track

**Status: ready.** Finds fresh roles, vets and ranks them, prepares the CV, letter and form answers in your own words, and submits each one with your approval.

## How a role moves

`found` → `vetted` → `drafted` → `applied` → `replied` → `screen` → `interview` → `offer`, or `rejected`, `withdrawn`, `closed`. Every step is logged in `tracker.csv` and `profile/outcomes.csv`.

| Step | What happens | Gate |
|---|---|---|
| Find | `npm run find` reads company boards and feeds for roles first published in the last 28 days; `npm run discover` finds new organisations hiring in your field | search (tier 1) |
| Vet | The posting is saved word for word; knockout questions are read from the board's public data (`npm run knockout`); duplicates are caught (`npm run same`); scam signs checked | search |
| Rank | Scored with `rubric.json` and your own weights (area D11); below your threshold, you get two lines on why before any work is done | rank (tier 1) |
| Prepare | Fit map (each requirement to real evidence), research on the organisation and the people hiring, the CV from your method (`resume-sensei`), the letter from your approved sentences, ATS and voice checks | draft (tier 1) |
| Submit | The form is filled in your browser; every answer is read as the recruiter would; you approve; the final answers are saved beside the application | submit (tier 2) |
| After | Replies read in full; one follow-up where the address takes replies; a post-mortem for every rejection | send (tier 2) |

## Files

| File | What it is |
|---|---|
| `track.json` | The track's definition: status, unit of pay, the 28-day freshness window, outcome states, the areas that block it, the gates |
| `questions.json` | The coverage areas this track asks first, in order |
| `rubric.json` | How a role is scored |
| `sources.json` | Where roles come from, by field (boards, feeds, careers pages) |
| `documents.md` | What gets prepared for each role and the checks each document passes |
| `run-prompt.md` | What Claude does in one jobs run, step by step (manual mode) |

## Before the first run

Tier 1 must be answered (names, contact, where you live, goal, field, work rights). To submit, tier 2 too: the facts you can claim (C1 to C6), the no-go lists (D2, D4, D5), your pay floor and what to type about pay (D8, D9), and your approval level (J1). `npm run gate -- --action submit` tells you what is missing.
