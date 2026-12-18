---
name: learning-loop
description: Catch Claude's own mistakes before the user does, and get better from every correction. Keeps a corrections ledger in the user's workspace, turns each correction into a pre-flight check, runs the pre-flight on every deliverable before the user sees it, asks why a check missed whenever the user still corrects something, and retires rules a newer instruction replaced. Use before showing the user anything to approve or send (an application form, CV, cover letter, email, LinkedIn or X message, profile edit); whenever the user corrects, rejects or rewrites something Claude did ("that's wrong", "I told you", "why did you", "don't ever"); after a rejection or failed outcome; and when the user says "learn from this" or asks Claude to improve itself.
---

# Learning loop

The user should never have to point out the same mistake twice, and ideally not once. This skill holds the method. The person's ledger and checks live in their workspace and are read fresh every time.

## Where things live

- **Ledger:** `<workspace>/profile/corrections.md`. One entry per correction: date, the user's words, what Claude did, failure class, where the rule now lives, the check, status.
- **Checks:** `<workspace>/profile/preflight-checks.json`. Data, not code. Each check has an id the ledger names. Kinds are documented in `checks.example.json` next to this file.
- **Pre-flight:** `scripts/preflight.mjs`. Run from the workspace:
  - a role folder: `node ~/.claude/skills/learning-loop/scripts/preflight.mjs applications/<role> --profile profile`
  - any draft: `node ~/.claude/skills/learning-loop/scripts/preflight.mjs --file <draft.md> --as message|letter|answers --profile profile`
- **Failure classes and detector questions:** `references/failure-modes.md`.

If the workspace has none of these yet, create the ledger with the header from an existing one (or the fields below) and copy `checks.example.json` to `profile/preflight-checks.json`, keeping only checks that fit the person.

## The loop

### 1. Capture (the same turn as the correction)

When the user corrects anything, before doing anything else with it:

1. Fix the thing they named.
2. Add a ledger entry, next number, newest at the bottom:
   - **His/her words:** a short exact quote. Never paraphrase inside quote marks. If the source is a file, say which.
   - **What Claude did:** plainly, no excuses.
   - **Class:** one or two from `failure-modes.md`. The class matters more than the instance: it is what the next check generalises from.
   - **Lives in:** the rule file(s) changed to hold the rule.
   - **Check:** check ids in backticks, and/or `manual: <question>`.
   - **Applies to:** application, form, letter, cv, message, email, profile, rule-edit, or any.
   - **Status:** active.
3. Tell the user in one line what was recorded.

Not every correction is a mistake. A new preference stated through a correction is captured the same way with class `new-preference`, so it is never missed later.

### 2. Convert (before the turn ends)

Every entry gets a check. Prefer automated:

- A phrase or claim that must never appear: a `pattern` check (or a line in the person's banned list if the workspace has one).
- A field that must be filled, or must agree with the posting or the CV: `field_required`, `field_expect`, `countries_match_posting`, `work_mode_match_posting`, `title_for_role`.
- Words that must be the user's own: `from_bank`.
- A number or fact: `numbers_sourced`, `years_claim`.
- An old rule wording that must not survive: `superseded`.

If no existing kind fits and the mistake can recur, add a kind to `preflight.mjs` (small, generic, documented in `checks.example.json`). If it truly cannot be automated (judgement, tone, whether an edit was asked for), write `manual: <question>`. The pre-flight prints every manual question that applies, so it is still asked every time.

Run the pre-flight once on the deliverable that was corrected: the new check must fire on the old version. If it does not, the check is wrong.

### 3. Pre-flight (every deliverable, before the user sees it)

1. Run `preflight.mjs` on the role folder or the draft.
2. Fix every error. Read every warning, and fix it or say why it stands.
3. Read "Fields no check covered" as the reader would (a recruiter, a hiring manager). This is the whole-form review: nothing goes out that was only checked field by field.
4. Answer every manual question for real, not by ticking. If one fails, fix it.
5. Then show the user, and say in one line that the pre-flight passed (or which warnings remain and why).

The pre-flight does not replace the person's other checks (voice, ATS); the checks file can call them as `external` checks.

### 4. Review misses (whenever the user still corrects something)

A correction after a clean pre-flight is a miss. Before writing the new entry, run the pre-flight on the version they corrected and find which case it is:

- **No check existed:** add one (step 2).
- **A check existed but did not fire:** sharpen it (wider pattern, more fields, a new posting signal). Test it fires now.
- **A check fired and was ignored:** raise it to error, and add a line to the entry saying it was ignored.
- **A rule existed but in only one file:** the stale copy elsewhere won. Add a `superseded` check for the old wording and fix every copy.

Record this under **Missed by:** in the entry: why it slipped and what changed. A class with three or more entries is a pattern: say so to the user and propose a stronger guard (a hard error, a step in the workflow, a question asked earlier).

### 5. Retire (newest instruction wins)

When a new instruction conflicts with an older rule:

1. The newest statement from the user wins. Change the rule files, then search all of them for the old wording (`grep`), not just the file in front of you. Every copy goes.
2. Mark the old ledger entry `Status: superseded by C-0xx`. Never delete it: the history shows how the rule moved.
3. Add a `superseded` check with the old wording, so the pre-flight's rule scan fails if it ever comes back.
4. Watch for over-correction: the fix for one mistake must not forbid what the user still wants elsewhere (failure class `over-correction`). Ask "in which cases does the old way still apply?" before writing the new rule.

## Rules for the loop itself

- **Quotes are real.** Only the user's actual words go in quote marks. If the session is lost, quote the file that recorded it, and say so.
- **No private data in the ledger.** No passwords, codes, tax or ID numbers, home addresses, mail server details. Describe the mistake, not the data.
- **The ledger is about Claude's behaviour, not the person's outcomes.** Patterns across outcomes (which applications worked) belong to a separate log; link to it, don't merge them.
- **Lessons change method, never facts.** A correction about a fact goes into the person's facts file first; the ledger records that Claude got it wrong and what check catches it next time.
- **Small and honest.** One entry per correction. If a check produces false positives, fix the check; don't teach yourself to ignore it.

## Files

| File | What it is |
|---|---|
| `scripts/preflight.mjs` | Runs the checks on a role folder or a draft. Node, no dependencies. Exit 1 on errors. |
| `checks.example.json` | Every check kind, with an example and what each option does. |
| `references/failure-modes.md` | The failure classes, each with a detector question and the checks that usually catch it. |
