---
name: interview-skill
description: Prepare a person for a call or meeting from their own files and public research. It researches the people and the company, maps the person's own work to what the other side cares about, writes a one-page brief and a conversation guide (questions, observations, their story, the ask, what to keep out), keeps a meeting folder per company, and handles notes and follow-up after the call. Use for calls with founders, clients, investors, hiring managers, mentors, or anyone the user wants to learn from. Triggers include meeting prep, call prep, interview prep, "I'm meeting with", "I have a call with", "prepare me for", a calendar invite, or a DM thread that set up a call.
---

# Meeting prep

This skill holds the method. The person's facts, voice and limits live in their own profile, and each meeting lives in its own folder. Read both fresh every time.

## 1. Load the person and the meeting folder

1. Read `workspaces.md` (next to this file) for the meetings folder and the person's profile. If the drive is not mounted, stop and say so.
2. Load the person's profile before writing a word about them: `facts.md`, `voice.md`, `links.md`, `targeting.md` (and `proof.md` if present). **Only approved facts go into anything they might say.** The "do not say" lists are absolute.
3. Find or create the meeting folder: `<meetings>/<SHORT CODE>/` (an acronym the user picks, for example `ACME`). Inside it, one subfolder per company or product involved (`<Company>/`, `<product>/`). Copy the files from `templates/`.
4. Add a row to `<meetings>/meetings.csv` (never delete rows).

## 2. Capture how the meeting happened

Write `interaction/how-this-meeting-happened.md`: who reached out, on what channel, the exact messages (transcribe screenshots, they live in temp folders that vanish), the date, time **in both time zones**, length, who sent the invite, and the stated purpose. Then two or three lines on what the thread tells you about the other person (speed, what they responded to, what they will probably ask first).

## 3. Research (about 20 minutes, public and professional only)

Follow the job-applications research method (`~/.claude/skills/job-applications/references/research.md`) with these changes:

- **Company:** what they make in one line (their words), stage and funding (dated), team size, and **the product's timeline**: versions, pivots and what changed. The latest docs and pricing page often show a pivot the homepage hides.
- **The people:** the person you're meeting first: their role, their earlier companies, what they have written or said in the last 12 to 18 months (quote ≤ 25 words, link, date). Then whoever else is relevant to the person's reason for meeting (for a design chat: who actually designs the product, including agencies credited in the footer).
- **Values and hiring:** the careers page in their own words, plus the live job board (the Ashby, Greenhouse or Lever public API) to check which roles are really open. A role on the careers page but missing from the board is a question worth asking.
- **First-hand product observation:** if the person agrees, have them try the product before the call. One real observation beats five researched ones.
- Mark every line **[V]** verified on their own pages, **[S]** secondary, or **[?]** unconfirmed. Never state an [S] or [?] about a person's past as fact in anything the user will say. Turn it into a question.

Write `<Company>/research.md` and `<product>/product.md`. Keep LinkedIn to search results only, and skip anything personal.

## 4. Map the person to the meeting

Build the bridge in this order:

1. **Why this meeting exists**, from the person's side (curiosity, a role, a sale, a raise, advice). If there is more than one reason, rank them. A conversation goal comes before the ask.
2. **Their two or three strongest proofs for this audience**, each a fact from `facts.md` tied to something the other side cares about (a value they wrote, a product problem, a role).
3. **The honest gaps and touchy topics:** location and visa, why they left, things under NDA or not public, private projects, overlap with the other company (a competing side project).
4. **Decisions the person must make before the call** (relocation, pay range, what they'll share). List them. Don't decide for them.

## 5. Write the brief and the conversation guide

- `brief.md`: one page, read five minutes before the call. Who, when (both time zones), the company now, the one-line answer to "what did you want to talk about?", the story in 60 seconds, the top five questions, the ask, the "don't say" list, and the links to have open.
- `conversation-guide.md`: the time plan for the call, openers, questions grouped by theme with the top five starred, observations to offer (each tied to the person's proof), the story at 60 seconds plus the expanded version, the questions they will probably be asked with answers, the ask and close, what to keep out, and after-call steps.
- Anything the person might say aloud follows `voice.md` (for example: no em dashes, short sentences, no slogans). Run the job-applications voice check on the spoken lines: `node ~/.claude/skills/job-applications/scripts/voice-check.mjs <file> --profile <profile dir>`.
- **Always make PDFs too** (the person preps from them): `node ~/.claude/skills/interview-skill/scripts/to-pdf.mjs "<meeting folder>"`. It writes a PDF next to every `.md`, plus `<CODE> - Prep pack.pdf` with everything in read order. Re-run it after any edit to the markdown, so the PDFs never go stale. Look at a rendered page before saying it's done.

### By meeting type

| Type | Lead with | The ask | Watch for |
|---|---|---|---|
| Founder or builder (learning, relationship) | Their product and their writing | A next step: an intro, a role, a follow-up | Don't turn it into a pitch in the first 20 minutes |
| Hiring manager or interview | The role's needs mapped to proof (use the job-applications fit map) | The next round, a clear timeline | Visa, location, pay: have the answers ready |
| Client | Their problem and one specific improvement | A small paid first step (audit, sprint) | Don't lead with price, don't give away the work |
| Investor | Traction in numbers, why this investor (a dated thesis or portfolio fit) | The next meeting or data room | Say only what the company has cleared |
| Mentor or expert | One real problem you're stuck on | One concrete piece of advice, who else to meet | Respect the time, don't send a reading list |

## 6. After the call

- `notes.md` within the hour: what was said, names, next steps with owner and date, outcome.
- Draft the thank-you in the channel used, in the person's voice, as a template they edit. **Never send anything without approval of the exact text.**
- If a role or a deal came out of it, hand off to the job-applications skill (application or cold outreach) and link the meeting folder in its notes.
- Update the `meetings.csv` row (outcome, follow-up date). Add anything the person corrected to their profile (`facts.md` or `voice.md`) with the date, following the job-applications learning rules.

## Rules that never bend

- No invented facts about either side. Every claim traces to the profile or a source with a date.
- Nothing is sent, booked, accepted or posted for the person without approval of the exact thing.
- Public, professional research only. Never personal life, family or home location. Never browse LinkedIn signed in.
- Say what is unknown. A brief that says "not found" is better than a guess.

## Files

| File | Use |
|---|---|
| `workspaces.md` | Where the meetings folder and the person's profile live |
| `templates/brief.md`, `templates/conversation-guide.md`, `templates/notes.md`, `templates/how-this-meeting-happened.md` | Copied into each new meeting folder |
| `scripts/to-pdf.mjs` | Markdown to PDF for a meeting folder (pandoc and Playwright), plus the combined prep pack |
| `~/.claude/skills/job-applications/references/research.md` | The people and company research method |
| `~/.claude/skills/job-applications/scripts/voice-check.mjs` | The voice check for anything the person will say |
