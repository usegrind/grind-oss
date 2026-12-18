# Scheduled runs

Background jobs that start a run at set times. Nothing here is switched on until you install it, and the installer takes out everything it put in. `README.md` ("Manual and scheduled runs") and `ONBOARDING.md` (section 7) say what they are and what they need.

| File | What it is |
|---|---|
| `runs.mjs` | The guided installer: `npm run runs -- plan`, `install`, `status`, `test`, `hold <hours>`, `release`, `uninstall`. |
| `catalogue.json` | Every kind of run, how many a day are suggested for each Claude plan, the LinkedIn limits, the job sites limits and the X bookmarks limits. |
| `sites.mjs` | Job sites of your own: `npm run sites` lists them; `add`, `on`, `off`, `remove`. The list is kept with the board's settings, so the Settings page shows the same. |
| `bookmarks.mjs` | X bookmark folders of your own: `npm run bookmarks` shows them; `guide`, `add`, `remove`, `on --accept-risk`, `off`. Kept with the board's settings, so the Settings page shows the same. |
| `timetable.mjs` | Suggests the day's times from your plan and the hours your Mac is on. `timetable.test.mjs` checks it. |
| `run.sh` | One run: the checks before it, Claude with the run's instructions, the board refresh after it. |
| `watch.py` | Every 5 minutes: retries failed runs, waits out a 5-hour usage limit, keeps runs during a hold, tells the board. When times were changed while a run was going, it loads that run's new times once the run has ended. |
| `prompts/` | The instructions each kind of run follows: `apply.md`, `search.md`, `linkedin.md`, `sites.md`, `wrap-up.md`. |

## How a run goes

1. At the run's time launchd starts the installed copy of `run.sh` (in `~/Library/Application Support/grind/runs/`). With the Grind app installed, the app starts it (`Grind --run <kind>`): no window opens, and macOS asks for what a run needs in Grind's name. Without the app it starts as a plain background job; a Terminal window is used only when the folder is somewhere a background job cannot read (Documents, the Desktop, another drive). The installer picks, says which, and records it. A start that finds a run of its own kind still going is dropped, and the queue of retries holds one line for each kind, so runs can never pile up.
2. The script stops at once if that kind of run is off in Settings on the board, waits if a usage limit is in force or another run is going, and ends early (to be retried) if you are using the browser in a chat.
3. It runs the checks that need no judgement (the gate, coverage, lessons, leftovers) and writes them to `applications/_search/<today>-prerun.md`.
4. It starts Claude Code with the run's instructions and your choices from the Settings page (the daily cap, mail reading, each LinkedIn action). Every run uses one fixed model, so changing the model in a chat never changes the runs. With Low-power mode on, see below.
5. It refreshes the board, tidies finished tabs, records the end in `~/Library/Logs/grind/runs.log`, and sends a notification.

## Low-power mode

A switch on the board's Runs page, for leaving more of your Claude plan to your own work. Every step of a run reads again everything before it, so a long run costs far more than its length suggests. With the switch on:

- An Apply run ends after 1, 2 or 3 applications (your pick, 2 to start with) and the watcher starts the next one fresh a few minutes later. With timed runs, the runs that follow one start stop after about 6 applications, around what a normal run sends; with back to back they go on to your number for the day. While submits are not yet allowed, they stop after about 6 prepared applications per start either way. No follow-up starts outside the hours you chose. The gap between two applications stays the same.
- Forms are checked by reading their fields, with one screenshot just before Submit, and one form is open at a time.
- Scout, LinkedIn Scout, Site Reader, Bookmark Reader and Day Wrap-up use Claude Sonnet. Apply stays on your plan's model, and the Day Wrap-up leaves sending to it.
- A run starts with this folder's instructions, skills and settings only, not your own Claude Code settings, plugins, hooks and connectors. That alone can halve what a run reads at its start. Grind's skills are linked in this folder (`.claude/skills`) for it. If you keep rules for Claude in your own settings, such as folders it must never read, repeat them in this folder's `.claude/settings.json`.
- If you pay per use, the cap is for one run, and one start can now lead to several (3 with 2 applications a run, 6 with 1).

Every rule, check and limit stays the same. The numbers are in `catalogue.json` (`low_power`). If your runs were installed before this switch existed, install them again (the Runs page, or `npm run runs -- install`) so the installed copies have it.

## X bookmark folders

If you save hiring posts on X, Bookmark Reader can read them: your own bookmark folders, in your signed-in browser, one post at a time, at most 40 posts a folder and 3 folders. It reads only. It never posts, likes, follows, bookmarks, messages or signs in, and it never opens the timeline, search or profiles. It checks every site a post names before using it, queues the roles that fit, and adds companies that raised money to your search.

It is off until you do two things: name a folder exactly as X shows it, and turn the reading on after its warning (X forbids automated reading and can limit or suspend an account for it). `npm run bookmarks -- guide` shows how to make a folder; X offers folders to Premium subscribers, and "All Bookmarks" works without them. At the first warning, limit or sign-in check, the run switches the reading off (`bookmarks.mjs pause`) and puts a card on the board; you turn it on again when you have checked your account. With the reading off or no folder named, the run does not start Claude.

## Job sites of your own

Scout reads company boards and careers pages. Site Reader reads job sites you chose, the way you would: your signed-in browser, one page at a time, at most 4 searches and 12 job pages a site, 2 sites a run (the ones that have waited longest first). It only searches and queues roles; Apply then applies on the company's own posting.

- **Adding one** takes a name and the address of its jobs page, after a warning that some sites forbid automated reading. The address must be a public https one. LinkedIn is refused (it has its own run), and so is a mailbox.
- **A warning from the site** (a sign-in page, a CAPTCHA, a block, a notice about automated activity) stops the run on that site at once. The site is paused, a card on the board quotes what appeared, and nothing reads it until you turn it on again in Settings.
- **With no site on**, the run ends before Claude is started, so it uses none of your plan.
- **How many:** 1 on Pro, 3 on Max (5x), 5 on Max (20x), so each is read at least once a day. These are starting points, not measurements.

## Using the browser yourself

A run and a chat cannot share the browser extension. Before a chat session uses it for a while, `npm run runs -- hold 2` keeps runs waiting for up to two hours; `npm run runs -- release` lets them go, one at a time, oldest first. Nothing is lost during a hold.

## Changing things

- **A kind of run, mail reading, a LinkedIn action or one of your job sites, on or off:** the board's Settings page. It takes effect at the next run.
- **The times, the plan or the kinds installed:** `npm run runs -- install` again. It replaces its own jobs.
- **The instructions:** edit the files in `prompts/`. A run reads them fresh each time.
- **After updating the kit:** `npm run runs -- status` says when the installed copy of the scripts is older than the folder's; `install` again updates it.
