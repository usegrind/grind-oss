# Grind command guide

Start with the [fictional board](README.md#try-grind). For your own records, follow [workspace setup](README.md#set-up-your-workspace) in a separate checkout. Keep approvals on.

## Tracks

A track is a kind of opportunity. You choose one or more in the first session; areas that belong only to other tracks are marked not applicable and never asked.

| Track | Status | What you get today |
|---|---|---|
| **Jobs** | Ready | Search, ranking, CV and letter tailoring, form filling with your approval, follow-ups, outcome learning. `kit/tracks/jobs/` |
| **Leads** | First version for clients | Everything that is not a job, a grant, a scholarship or a hackathon, in groups you choose: clients, investors and funding, collaborations, speaking and events, press, mentoring, community notes, meeting invites. For clients: a lead list with signals of need (funding, hiring for your skill, a launch), first-contact drafts, and a send gate that refuses a second cold message that does not acknowledge the first. For investors and funding: the questions it needs (the raise, who must approve, banned claims). `kit/tracks/leads/` |
| **Grants** | Questions only | The questions it needs (eligibility, referees, the smallest award worth the effort); search and drafting to come. `kit/tracks/grants/` |
| **Scholarships** | Questions only | The questions it needs (eligibility, referees, deadlines); search and drafting to come. `kit/tracks/scholarships/` |
| **Hackathons** | Questions only | The questions it needs (themes, team, time, past entries); search and entry documents to come. `kit/tracks/hackathons/` |

`npm run tracks-check` checks that every track is complete for its status.
## Onboarding and the two-tier gate

The first session is nine questions, asked a few at a time (`ONBOARDING.md` has all of them): your names and contact, what you are going after and what it is called, your documents, where you can legally work, your minimum pay, your hard no's, what must never be said or opened, one piece of writing you were happy with, and how you want to work together. At the end, Claude tells you that runs start only when you ask (see [Manual and scheduled runs](README.md#manual-and-scheduled-runs)).

Then come the set-up questions, asked once (`ONBOARDING.md`, section 1): how the board names you, which spaces you use and their colours, your Claude plan and the hours your Mac is on, which kinds of run you would want, job sites of your own, X bookmark folders, LinkedIn actions, mail reading and, after a plain notice, the speech model for interview practice. They make the board and the run installer yours from the first day, install nothing, and can all be changed later on the board's Settings page.

The gate then decides what may run:

| Action | Needs |
|---|---|
| Search, rank, draft | **Tier 1:** names, contact, where you live, your goal, your field, your work rights |
| Submit or send, each approved by you | Tier 1 and **tier 2:** the facts you can claim and what must never be said, your no-go lists, your pay floor and what to type about pay, your approval level |
| Submit without asking each time | Both tiers, at least **half the coverage map answered** (a complete area counts 1, a partly answered one half), every **safety-critical** area complete (work rights, pay, facts, never-say, the no-go lists, approval level), and your own **standing permission**, offered only after five sends you approved |

`npm run gate -- --action <search|draft|submit|send|auto-submit>` answers allowed or blocked, with the reasons and the questions that would unblock it.

## Coverage map and question pace

`profile/coverage.json` tracks 63 areas, from identity to approvals, each complete, partial, unknown or not applicable, with the question for any gap and when it should be reconfirmed. `npm run coverage` shows the state; `npm run coverage -- --weighted` adds the weighted share the gate uses.

- **Pace:** steady (3 questions a day, the default), fewer (1 a day), or "ask me more" for a catch-up session at any time, ordered by what unlocks the most.
- **Blocking questions come first:** anything the gate is holding goes to the top of the day's questions.
- **Every answer is logged word for word** in `profile/questions-log.md` and written, dated, into the file it belongs to.
- **Volatile answers are reconfirmed** in one line when they go stale (where you live, work rights, pay).
- You can always answer "later", "skip", "not applicable" or "don't know".

## Commands

Run from the repository root. Arguments go after `--`.

| Command | What it does |
| --- | --- |
| `npm run demo` | Start a fresh fictional board on port 18796. Use `npm run demo -- 18797` for a different port. |
| `npm run board` | Open the local server for your own workspace on port 18795. |
| `npm run setup` | Install locked dependencies and Chromium, initialize a blank profile if needed and run the persona test. Skill links are opt-in. |
| `npm run onboard -- --init` | Makes your blank profile and coverage file |
| `npm run onboard -- --answers <file.json>` | Records answers (Claude writes the file from what you said) |
| `npm run onboard -- --next` (`--pace steady\|fewer\|more`) | The next questions, at your pace |
| `npm run onboard -- --features` | Optional features that fit you, and whether each is on |
| `npm run gate -- --action <action>` | Whether an action may run, with reasons and the questions that unblock it |
| `npm run coverage` (`-- --json`, `-- --weighted`) | What is known about you, area by area |
| `npm run find` | Fresh openings from the boards in your sources, last 28 days |
| `npm run discover` | New organisations hiring in your field, from public feeds |
| `npm run same -- --company "<C>" --title "<T>"` | Whether you already applied to this opening |
| `npm run knockout -- <posting-url>` | Form questions that could auto-reject a true answer |
| `npm run cv -- <variant> --company "<C>" --role "<R>"` | Builds one tailored CV; `npm run build` builds every variant |
| `npm run letter -- --file <letter.md> --company "<C>" --role "<R>"` | Builds the cover letter PDF and text |
| `npm run stage -- <role-folder> --company "<C>" --role "<R>"` | Plain-named upload copies, proved to be the tailored files |
| `npm run pay -- <amount> <CUR> --mode <mode>` | Checks pay against your own floor for that mode; refuses until you set one |
| `npm run russian-roulette -- --family <f> --role <folder>` | The CV version for an application when you test versions (`--status`, `--release <folder>`); `npm run deck` is the same |
| `npm run review` | Follow-ups due, post-mortems due, patterns in your outcomes |
| `npm run intake -- <id> --rejected <time> --from "<sender>"` | Logs a reply on its outcome row |
| `npm run lessons` | Ranking lessons adopted, tracked or vetoed (`--list`, `--undo <id>`) |
| `npm run leads -- --add\|--list\|--set <id> --status <state>\|--due` | The lead list (leads track, clients group) |
| `npm run speech` (`-- install`) | The speech model for interview practice: what is on this Mac, and the model download, which says what the file is and asks first. `-- remove` deletes it; `-- notice` prints the notice |
| `npm run bookmarks` (`-- guide`, `add "Folder"`, `remove "Folder"`, `on --accept-risk`, `off`) | X bookmark folders the Bookmark Reader reads ([Manual and scheduled runs](README.md#manual-and-scheduled-runs)) |
| `npm run sites` (`-- add "Name" <address> --accept-risk`, `on\|off\|remove <id>`) | Job sites of your own that Site Reader reads ([Manual and scheduled runs](README.md#manual-and-scheduled-runs)) |
| `npm run runs -- plan\|install\|status\|test\|hold <hours>\|release\|uninstall` | Scheduled runs: the guided installer and its uninstaller ([Manual and scheduled runs](README.md#manual-and-scheduled-runs)) |
| `npm run tracks-check` | Checks every track folder |
| `npm run test-persona` | The sealed persona test |
