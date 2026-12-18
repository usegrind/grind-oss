# learning-loop

Catches mistakes before you see them, and gets better from every correction you make.

## What it does

- **A corrections ledger.** Every time you correct, reject or rewrite something, it is recorded in `profile/corrections.md`: the date, your words, what was done, the kind of failure, and where the rule now lives.
- **A pre-flight check for each correction**, where one can be written (`profile/preflight-checks.json`). The pre-flight runs on every application, letter and message before you see it, and its errors are fixed first.
- **Asks why a check missed** whenever you still have to correct something, and tightens it.
- **Retires rules** that a newer instruction from you replaced, so old rules never fight new ones.

## Use it

- Automatic: the other skills run the pre-flight before showing you anything to approve or send.
- By hand: `node skills/learning-loop/scripts/preflight.mjs applications/<folder> --profile profile`, or `--file <draft.md> --as message|letter|answers` for one draft.
- Say "that's wrong", "I told you", or "don't ever ..." and the correction is logged with its check.

## Files

| File | What it is |
|---|---|
| `SKILL.md` | The method, for Claude |
| `scripts/preflight.mjs` | The pre-flight runner |
| `checks.example.json` | The shape of a checks file |
| `references/failure-modes.md` | The kinds of failure a correction is filed under |

Your ledger and checks live in your `profile/`, never in the skill.
