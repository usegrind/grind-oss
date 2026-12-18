# Leads run, clients group (manual mode)

1. `npm run gate -- --action search`. If blocked: `--write-questions`, tell the person, stop.
2. `node kit/tracks/leads/leads.mjs --workspace . --due`: replies to read and follow-ups due.
3. Find new signals from the person's sources (`kit/tracks/leads/sources.json`, as they confirmed it in `profile/sources.md`). Research each organisation (skill reference research.md) and add it: `leads.mjs --workspace . --add --org "<Org>" --segment <segment> --signal <kind> --link <url> [--note ...]`. Check `outreach/history.md` first.
4. `leads.mjs --workspace . --list`: the best leads first.
5. For each lead worth it: `npm run gate -- --action draft`, then draft the first email in `applications/lead-<org>/`, voice check and pre-flight. Show it to the person.
6. Only after the person approves the exact text: send it from their address, one at a time, then `leads.mjs --workspace . --set <id> --status contacted` (the script runs the send gate and refuses a second cold contact).
7. Report: leads added, drafts waiting, follow-ups due, questions for the person.
