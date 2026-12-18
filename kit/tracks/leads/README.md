# Leads track

**Status: first version for clients; questions only for investors and funding; the other groups are filled from your mail once you turn mail reading on.**

Leads are everything that is not a job, a grant, a scholarship or a hackathon. They sit in groups, chosen at onboarding and changed in Settings:

| Group | What it holds | Built so far |
|---|---|---|
| Clients | Organisations that show a sign they need your skill now | The lead list, drafts and the send gate (below) |
| Investors and funding | A raise: who to approach, and what may be said | Questions only (see "Investors and funding" below) |
| Collaborations | Partnerships on your own projects | Shown on the board from your mail |
| Speaking and events | Invitations to speak, judge or join a panel | Shown on the board, with prep and practice |
| Press and features, Mentoring asks, Community notes, Meeting invites, Other | What their names say | Shown on the board from your mail |

## Clients

Builds a list of organisations that show a sign they need your skill now, researches each one, and drafts a first message for you to approve and send.

## How a lead moves

`researched` → `contacted` → `replied` → `call` → `proposal` → `won` or `lost`. A sign of need (they raised money, they are hiring for your skill, they launched, their site is broken) is worth acting on for about six weeks.

| Step | What happens | Gate |
|---|---|---|
| Find | Organisations in the segments you named, with a dated signal of need | search (tier 1) |
| Research | Who decides, what they have said in public, and one observation about their product or work | search |
| Draft | A short first message built from your approved sentences, your offer and your price (area G4), one real line about them | draft (tier 1) |
| Contact | You approve and send. `npm run leads -- --set <id> --status contacted` records it, and is refused while the send gate is closed, or for a second cold contact that does not acknowledge the first (`--ack-first`) | send (tier 2, each message approved) |

## The lead list

`npm run leads` (`leads.mjs`) keeps the list in your workspace:

| Command | What it does |
|---|---|
| `npm run leads -- --add --org "<name>" --segment "<segment>" --signal <raised_money\|hiring_for_skill\|launch\|broken_or_outdated\|other>` | Adds a lead (also `--link`, `--signal-date`, `--budget`, `--fit`, `--note`) |
| `npm run leads -- --list` | Lists leads and their states |
| `npm run leads -- --set <id> --status <state>` | Moves a lead; contacting checks the send gate first |
| `npm run leads -- --due` | Leads whose signal is about to go stale, or that are due a follow-up |

## Files

`track.json` (definition and groups), `questions.json` (the areas asked first, the slots that complete G4 for clients and G5 for investors: segments, signals, offer and price, capacity, case studies), `rubric.json`, `sources.json`, `documents.md`, `run-prompt.md`, `leads.mjs`.

## Investors and funding

**Questions only.** The questions an investor outreach needs are ready and counted in your coverage once you choose this group; research lists, drafting and run prompts are planned.

- **Unit:** the raise size, and the terms you will not go below.
- **States:** `researched` → `intro_asked` → `contacted` → `meeting` → `diligence` → `committed` or `passed`.
- **Asked first:** your goal (B1), the raise (G5: the company, stage, amount, who else must approve each message, what can never be said), never-say rules (C4), terms (D8), and regions (D5).

Investor outreach is often bound by others (co-founders, a board, confidentiality): every message needs the approvals you list in G5, and nothing is claimed that is not in your facts.
