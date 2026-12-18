# russian-roulette: which CV version an application gets

An optional test. When a person keeps more than one version of their CV (for example a one-page version, a full-length version with results in bold, and their original), russian-roulette decides which version each application uses, by a fixed rule and never by judgement on the day, so the outcomes can later say which version works. The script is `scripts/russian-roulette.mjs`; the workspace runs it as `npm run russian-roulette`.

Everything personal (the families, the versions, whether the test is on, and its split) is the person's own, set with the `resume-sensei` skill and saved in `profile/config.json` under `cv`. The script has no built-in values: with no CV method set, it refuses and says what to answer.

## The pieces

- **Family:** a CV for one kind of role (for a designer: product roles, research roles; for a carpenter: site work, workshop joinery). Each family is a variant in the workspace's `resume/content/variants.mjs`.
- **Version:** a way of presenting the same facts (one page, full length with impact, the original). Each version names its variant id, such as `{family}-1p`.
- **Group:** `test` families draw from the deck; `fixed` families always get one chosen version and stay out of the comparison (roles whose readers study the whole story); `none` keeps the default version.

## How a card is drawn

1. Pick the role exactly as before (fit, score, window, no duplicates), then the family.
2. Only once the role is going ahead: `npm run russian-roulette -- --family <family> --role <role-folder>`. It prints the card as JSON: `version` and `variant` (the id to build with `npm run cv`).
3. Never choose the version by hand and never redraw. The same folder always gets the same card.
4. If the drawn CV misses a true must-have keyword, add the true word to its skills line as for any CV. Never switch versions to pass the ATS check.
5. If the role is then not sent (held, skipped, a question for the person): `npm run russian-roulette -- --release <role-folder>`. The card goes back on top of the deck, so the split holds among applications actually sent.
6. Record the application with `cv_variant` (the variant built), `cv_format` (the card's version) and `found_via` in `profile/outcomes.csv`. The review (`scripts/review.mjs`) groups outcomes by `cv_format` and `found_via`.

`npm run russian-roulette -- --status` shows the counts so far and the cards left in the deck.

## Why a deck and not a coin

A deck with exactly the person's counts (say 2, 2 and 1 in every five) hits the split exactly, whatever the day's volume turns out to be; independent random draws drift. The deck carries over between runs and days and is reshuffled when it runs out.

## Reading the results

Compare by version, test families only: how often an organisation replies at all, how often a rejection comes back within 48 hours (usually an automatic screen), then interviews and offers once there are enough. Interviews are rare, so it can take hundreds of applications per version before interview rates can name a winner. Never call a winner on thin numbers; any change to the split or the groups is the person's call.

## Files

- `scripts/russian-roulette.mjs`: the dealer. Pass `--workspace <dir>` when not run from the workspace.
- `profile/config.json`, key `cv`: the person's families, versions and test settings.
- `data/russian-roulette.json`: the deck and every card dealt. Never edit it by hand.
- `resume/content/variants.mjs`: when present, every dealt variant must be one of its ids.
