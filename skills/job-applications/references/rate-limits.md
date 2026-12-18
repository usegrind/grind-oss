# Rate limits: why a site blocks, and what to change

Every call the scripts make to someone else's server goes through `scripts/polite-fetch.mjs`. It paces each host on its own, reads the limits the host announces, and learns from blocks. What it has learned is in `~/Library/Application Support/Grind/host-limits.json`; `node scripts/polite-fetch.mjs --report` prints it.

## Reading a block

A block is the host telling you something. Work out which of these it is before changing anything:

| What came back | What it means | What to change |
|---|---|---|
| 429 with `Retry-After` | "Too many; come back in N seconds." | Wait exactly that long. Long waits rest the host for the run. |
| 429 without it | Too many calls too close together (a burst limit). | **Slow down:** double the gap between calls to that host. |
| `RateLimit-Remaining` / `X-RateLimit-Remaining` near 0 | An allowance per window, with a reset time. | Wait for the reset, then carry on at the same speed. |
| Blocks that come back day after day at the same point | A daily or hourly quota, not a burst limit. | **Call less often:** fewer calls per day (`perDay`), or fewer names per run. Slowing down does not help a quota. |
| 403, a CAPTCHA page, a sign-in wall | The site does not want automated reading at all. | Stop. Use the site in the person's browser at a person's pace, or not at all. |
| 503 or 5xx | The server is struggling, not you. | Back off and retry a little later; do not count it as a limit you broke. |

Two rules hold whatever the cause: **never press on after a second block in a run** (that is what turns a minute's block into an hour's), and **never work around a block** by changing addresses or disguising requests. Slow down, call less, or stop.

## What each platform does (keep this current)

- **Workable** (`apply.workable.com`): a burst limit that locks the whole connection out for about an hour once tripped. Use these limits: one call at a time, six seconds apart, and at most four name guesses per company. If it blocks again, check fewer new companies per day rather than slowing further.
- **Greenhouse, Ashby, Lever, Gem**: public board APIs built for this; no blocks seen. Four at a time, 300 ms apart.
- **SmartRecruiters**: public API; two at a time, 500 ms apart.
- **Workday** (`*.myworkdayjobs.com`): each company's careers search; two at a time, 800 ms apart, at most five pages of 20 per company.
- **BambooHR**: per-company subdomains, so each company is its own host.
- **Remotive**: its notice asks for at most 4 calls a day (and its free API returns the same 12 jobs whatever the filter, so it is not used).
- **Jobicy, We Work Remotely, TechCrunch, Himalayas, Hacker News (Algolia), Dribbble Jobs, cryptocurrencyjobs.co, Arbeitnow**: read once a day by `discover.mjs`; capped at 12 calls a day each. **Remote OK**: one call a day (4 at most); its terms ask for a link back, so its leads keep the Remote OK link and name it as the source.
- **Wellfound, X, LinkedIn**: their terms ban automated reading. Never called by a script. Used only in the person's own signed-in browser, a few read-only visits a day (`setup/wellfound-run-prompt.md`, `setup/x-bookmarks-run-prompt.md`).

## When a new block shows up

1. Read the block in `host-limits.json`: status, `Retry-After`, the time, and what the run was doing.
2. Decide which row of the table above it is: a burst (slow down), a quota (call less often), or "no automation" (stop).
3. Change the host's starting point in `START` in `polite-fetch.mjs` (gap, concurrency, `perDay`) or the caller's volume (names per run, pages per company), and write the reason and date next to it and in the platform list above.
4. Say in the run's summary that a host was blocked, why, and what was changed.
