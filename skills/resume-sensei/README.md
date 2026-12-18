# resume-sensei

Your CV method, defined by you. It explains what a CV method is, asks you to define yours, saves it in your profile, and then applies it to every application.

## The method in one minute

| Piece | What it is | Example (a carpenter) |
|---|---|---|
| **Family** | One CV per kind of role, with its own headline, summary and lead results | Site carpentry; fine joinery; site supervisor |
| **Version** | A way of presenting the same facts | One page; full length with results first; your original |
| **Test** (optional) | Versions tested against each other: each application is dealt a card from a deck with your own split | 2 one-page, 2 full-length, 1 original in every five |
| **Group** | Which families are in the test, which always get one fixed version, which are left out | Supervisor roles always get the full-length version |
| **Your rules** | What always or never goes on your CV | Never a photo; licence number always first |

Results are recorded per version (`cv_format` in `profile/outcomes.csv`) and compared by `npm run review`. A winner is never called on thin numbers, and any change is yours.

## Use it

- Say **"set up my CV method"**. It asks a few questions at a time (`references/questions.md`) and saves your answers as onboarding area E1: the settings in `profile/config.json` under `cv`, the same choices in words in `profile/cv-method.md`.
- With the test on: `npm run russian-roulette -- --family <family> --role <role-folder>` deals the version; `--status` shows the counts; `--release <role-folder>` puts a card back when a role is not sent.
- Nothing is built in: with no method set, the dealer refuses and points here.

## Files

| File | What it is |
|---|---|
| `SKILL.md` | The guided flow, for Claude |
| `references/method.md` | The method explained, the `cv` settings shape, the rules that hold for everyone |
| `references/questions.md` | The questions, in order, with an example answers file |
