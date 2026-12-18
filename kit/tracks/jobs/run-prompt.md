# Jobs run (manual mode)

Run when the person asks for a jobs run. Work in the workspace folder.

1. `npm run gate -- --action search`. If blocked: run it again with `--write-questions`, tell the person what is missing, and stop.
2. `npm run review`: replies, follow-ups due, post-mortems due. Read every reply in full before saying what it is.
3. `npm run find`: fresh roles from the person's own sources, inside the freshness window. Rank them with `kit/tracks/jobs/rubric.json` as re-weighed in `profile/targeting.md`. Skip anything on the skip list, in an excluded industry or region, or already applied to.
4. For each role worth it: `npm run gate -- --action draft`, then the fit map, the CV, the letter and the form answers in `applications/<organisation>-<role>/`. Voice check, pre-flight, ATS check.
5. Before each submit: `npm run gate -- --action submit`. If allowed, show the person the exact answers and files and wait for their approval (or, only when `--action auto-submit` is allowed, submit within the pacing limits). If blocked, hold that role with its reason and carry on with the others.
6. Log every submit in `tracker.csv` and `profile/outcomes.csv` with its time. Close the tab once the application is confirmed.
7. End with a short report: what went out, what is held and why (every held role gets its reason), and the questions waiting for the person.
8. `node kit/onboarding/onboard.mjs --workspace . --next`: add the day's questions at the person's pace.
