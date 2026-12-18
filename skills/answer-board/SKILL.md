---
name: answer-board
description: A live answer board, a local web page where the person answers every question that holds up work (form questions, yes/no screening answers, choices, uploads) and the open decisions about the system itself, with each answer saved where Claude and scheduled runs read it and act on it. One card per question, not per role, so one answer unlocks every role that asks it. Use when work is waiting on the person's answers, when a run holds a role for a question, when the person asks for the answer board or "a place to answer everything", or when a decision or paused feature needs to be parked for them to decide later.
---

# Answer board

The person answers in their browser; the work picks the answers up. Nothing waits in a terminal for them.

## Where things live (in the workspace)

- `answer-board/questions.json`: the cards. The board shows exactly this file.
- `answer-board/answers.json`: their answers, written by the server the moment they type, tick or upload. `answers.md` is the same, for reading.
- `answer-board/files/<card-id>/`: uploads (git-ignored).
- The board in `board/index.html` shows a list of questions and the selected card. Saved cards show the answer, any refinements and what happened next.
- `answer-board/config.json`: `port` (default 8795), `queue` (the work queue file), `queueList` (the list inside it), `bank` (where text answers are recorded), `dailyGoal` (applications a day for the rail's goal and streaks; 60 when absent).

## Cards

A card is one question, worded exactly as the form asks it. Same question, same card: a new role that asks it joins the card, and the card's count goes up.

```json
{ "id": "years-leading", "text": "How many years have you led design teams?", "type": "number",
  "group": "Experience", "help": "What's on file, so they can answer fast", "options": [], "maxChars": 300,
  "draft": "A draft built only from approved lines", "draftLabel": "Draft from your approved lines",
  "roles": [{ "company": "Acme", "title": "Product Designer Lead", "url": "https://...", "daysLeft": 12, "closes": "2026-11-18", "also": "other cards it needs" }] }
```

- `type`: `text` (default), `yesno`, `single`, `multi`, `number`, `file`. Every choice card (`yesno`, `single`, `multi`) ends with **Type my own answer**, which opens a text box; the person's words are saved as the value (added to the list on `multi`). `allowOther: true` says the card expects a typed answer, so own words count as the answer; without it they may be a note ("this looks like a bug, check it") and are read before the roles move.
- `id` never changes once made: answers are stored by it.
- **Decisions and paused features** (`"kind": "decision"`, no roles): system choices the person needs to make later, such as resuming a paused job, a fix to approve, a profile setting. Give `effect`: what happens once they answer. They show in their own tab.
- **Every question card carries a suggestion**. `--draft` is an answer they could save as it is. `--advice "<text>"` says what to answer and why; when only they know the answer (a favourite album), or the form wants no help from AI, it gives two or three ways in from what is on file and names the one thing to add. "Be creative" and "in your own words" are no reason for an empty card. Never an invented fact, never a draft with a blank in it. `add-question.mjs` refuses a card without one. Choice and yes/no questions about the person get Claude's pick by themselves; "apply yourself, or skip it?" does not, so its `--advice` says which to pick and why. A card for an action (a code, a sign-in, something at their desk) needs none.
- **Cards that ask him to choose a figure or a strategy (salary above all) carry `advice`**: `{ text, figures: [{ label, value, why }], sources: [{ label, url }], checked }`. Research the role's own city and level (posting first, then salary sites, the company's own pay data); give one figure per role when the roles differ; say how sure the data is and what the figure trades off against his rules. The board shows it as "My recommendation".
- **Anything that stopped a submit gets a card with `blocker`** (`captcha`, `code`, `bot`, `location`, `site`, `signin`, `account`, `easyapply`, `email`; ). The board labels it, counts it under the Blocked filter, and pins it under At your desk. Leave the form filled in a tab where the site allows, and say so on the card. Cards that ask whether he applied himself or skips show as "Apply yourself", never as a form's single choice.
- Add or join a card from a run: `node scripts/add-question.mjs --workspace. --id <id> --text "<question>" [--type ...] [--options "A|B"] --company "<Co>" --title "<Role>" --url "<posting>" [--days-left N]`.
- **A card that asks nothing any more is closed, never deleted or emptied** (13 Dec 2026): `node scripts/add-question.mjs --dir <board data> --close <card id> --why "<one plain sentence>"`, for a question the form no longer asks. It leaves every open list and count, sits at the end of Done with that sentence, no longer holds its role back, and can still be answered. Cards whose jobs have closed leave by themselves.
- **Every card carries its own explainer in `help`**: what the form asks and what any term in it means (Aboriginal, ASIC, super, BrightHire, GDPR), why the company asks, where any figure or claim comes from, the true answer when facts.md settles it, and what each answer makes the runs do. Plain words, no shorthand from the notes. `add-question.mjs` refuses a new card without `--help`. Drafts use only the person's approved lines; never put a guess in a draft.

## Applications view

`--sync` also writes `applications` to `status.json`: every row of the outcomes file with its state (waiting, rejected, next step, closed for an application that ran out of time or never arrived, withdrawn), where it was found, score, place, the form's title and letter, links, and its events in order: applied, receipt, LinkedIn invites and acceptances (the outreach log's rows for the same company and role), follow-ups, and the reply. A reply shows only **the sentence that decides it**, taken from the inbox log's "Read by Claude" line of the email the outcome points to: the same minute as the outcome's reply time, the same sender when the outcome names one, and an email whose own verdict matches (a hiring system sends for many companies from one address). No match, no quote: the board never guesses one. The rail shows it under "Your applications"; `fetch-logos.mjs` saves logos for these companies too.

## Round 3 (6 Nov 2026)

- **"I applied" on each role**: the board saves the tick to `applied.json` (`POST /api/applied`, undo until a run records it). `intake.mjs --write` sets the role's queue status to `applied: by the person himself, <date> (answer board tick)` and prints `ticked applied by him` lines; the run logs each in the outcomes file and the tracker.
- **Why rejections happened**: `--sync` adds `why` to each rejected application: the post-mortem's strongest cause sorted into one reason (visa or work rights, citizenship, location, salary, years or level, skills or role fit, automatic CV screen, other), the causes in the post-mortem's words with their strength, and its "what we'd do differently". With no cause written, the form answers decide, and the board says so.
- **Decisions**: rows with Approve and Decline (yes/no decisions save in one click), To do and History tabs, and an opened decision with Context, What happens, and the call at the bottom.
- **Role cards** with counts by status, and step pills on answered rows.

## Activity feed

`scripts/notify.mjs --text "<one line>" [--kind needs|draft|done|applied|fixed|info] [--card <id>] [--from "<before>" --to "<after>"]` adds a line to `activity.json`; the board shows it under Updates, Activity, with an unread count, and a "needs you" bar for `needs` and `draft` lines whose card is still open. `intake.mjs --done` and new cards from `add-question.mjs` write to it on their own; runs and chats add a line for anything else they do that he would want to know, and a `draft` line whenever they put a draft on the board for him to check.

## Serving it

`node scripts/serve.mjs --workspace <dir> [--port 8795]`. It listens on 127.0.0.1 only and refuses writes from other sites. The person's login item keeps it on (`setup/install.sh` installs the server and the reminders); otherwise start it in the background and open the address in their browser.

**Browsers (Settings, Browsers).** `scripts/browsers.mjs` asks macOS which browsers are on this Mac and which is the default. Links leave the board through `POST /api/open-link` in the person's choice (`browser.links`), or the Mac's default; nothing is opened by the board on its own. Runs ask `node scripts/browsers.mjs --runs --dir <board data>` before they start: it prints nothing when no browser was chosen for them (`browser.runs`), `go` and the name, or `stop`, the name and why, or `gone`, the name and where Claude is connected. A chosen browser that is gone, or that Claude's extension was taken out of, counts as no choice on the page and for the runner alike (`runsChoice`). In a Grind folder the choice is also written to `browser.app` in `profile/config.json`, and going back to "Where Claude is connected" puts back what that said before. "Open the tab" (`scripts/tabs.mjs`) looks in the runs' browser first and opens the page in the person's own only when no run left a tab.

## Acting on answers (every run, before it starts work)

1. `node scripts/intake.mjs --workspace. --list-new` prints new text answers. Clean grammar and filler only (the workspace's voice rules), then save the cleaned text and what changed: `--clean <id> --text "<cleaned>" --changes "a; b"`. The board shows both.
2. `node scripts/intake.mjs --workspace .` shows what would happen; `--write` does it:
   - a role whose cards are all answered goes back to the queue as `new`, with a note naming the cards;
   - a role with a skipped card is skipped with the person's reason;
   - text answers are recorded in the answer bank under "Answer board", cleaned text when there is one;
   - only roles whose queue status starts with `held` are touched.
3. Decisions it lists ("decision to act on") need a chat session: do what the answer says, then `--done <id> --note "<what was done>"`.
4. "read first" lines are the person's own words on a choice card that didn't ask for them. Read each as a message from them, not as an option: act on it when it is clear and within the rules, or take it to a chat session; then `--done <id> --note "<what was done>"`. Its roles stay held until then.

An answer typed or ticked on the board is the person's approval of that text for the cards' questions, as written (grammar and filler cleaned only). Drafts count only once the person uses or edits them.

## Never

- Write a card's answer for the person, or treat a draft nobody used as an answer.
- Put a question on the board that can be answered from the person's files.
- Rename a card id, or delete a card that has an answer.
