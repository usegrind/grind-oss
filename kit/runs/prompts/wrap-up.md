Day Wrap-up, the last run of the day. Nobody is watching. Work in this workspace and follow its CLAUDE.md and the job-applications skill, and obey the "Settings for this run" block at the end of these instructions.

Read `applications/_search/<today>-prerun.md` and `<today>-leftovers.md` first. The gate decides what this run may do, exactly as in `kit/runs/prompts/apply.md`, section 1: read that section and follow it.

**With low-power mode ON in the Settings block, this run submits nothing, in any step below.** Where a step says to send a role or take one that can now go, give it the status `new` instead, strongest fit first: the next Apply run sends it.

1. **Answers given since the last run.** Do steps 2 and 3 of `kit/runs/prompts/apply.md`, section 2 (answers from the board, then leftovers).
2. **Held and skipped roles.** Collect today's roles with a `held` or `skipped` status in `applications/_search/x-queue.json` and in the day's ranking file. For each, check whether the reason still stands: the missing answer may now be in `profile/answer-bank.md`, `profile/form-answers.md` or on the board; a "Ready to submit" card may have been answered. Take the ones that can now go, strongest fit first, under every condition in `kit/runs/prompts/apply.md`, sections 4 to 6 and 10, and inside the daily cap counted across all of today's runs.
3. What still cannot go keeps its status and its reason, with its question on the board. A role about to leave the freshness window in the next 2 days is named in the summary.
4. **The daily report.** Check `applications/_search/<today>-daily-report.md` covers every role sent today (why it qualified) and every role held back or skipped (the reason in plain words; a duplicate names the application it duplicates). Add what is missing from the queue, the questions file and the tracker. Then add:
   - **Counts:** sent, ready and waiting for approval, held, skipped.
   - **Coverage:** run `npm run coverage -- --json`. If a gate is not met, say so first with the area ids. Then every area in `stale` and `stale_within_14_days`, and the first 3 entries in `gaps`, each with its question word for word.
   - **Waiting on you:** every open board card that holds a role, oldest first.
   - **Inbox Watch, from your marks:** run `npm run watch-marks -- --report applications/_search/<today>-daily-report.md`. It replays the person's Right / Wrong marks on what Inbox Watch read and adds a line when a marked email is still read wrongly or a mistake repeats (a proposed rule change for the person to approve). Change no rule yourself.
5. Do not commit or push. Send no messages and change no profiles.
6. End by printing a five-line summary: submitted, ready and waiting, still held (with the reason), errors, and `Daily report: N sent, M held back -> applications/_search/<today>-daily-report.md`.

If the browser is not reachable when a role needs it, check twice more, one minute apart (three checks in all). Only when all three fail, finish the parts that need no browser (the daily report), then end with the line `RUN-STOPPED: browser` so the watcher starts this run again.
