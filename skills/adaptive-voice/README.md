# adaptive-voice

Writes in your own voice, and keeps learning it.

## What it does

- **Reads before it writes.** Before any letter, answer, summary or message, it reads your voice rules (`profile/voice.md`), your approved sentences (`profile/answer-bank.md`) and your training log (`profile/voice-training.md`).
- **Keeps channels apart.** Applications, outreach, messages and product writing each have their own examples, so a cover-letter habit never leaks into a direct message.
- **Sentence training.** On request ("let's do voice training"), it guesses how you would say a line, you correct it, and each correction becomes a principle, a bank line and, where it can be caught, a check.
- **Checks drafts** against the principles learned from your corrections, and finds your closest approved sentences from the same channel to write from.

## Use it

- Automatic: the job-applications skill loads it before writing anything that goes out under your name.
- Say "this sounds like AI" or "that's not how I'd say it", or rewrite a sentence, and it learns from it.
- `node skills/adaptive-voice/scripts/next-round.mjs` picks the next training round. `voice-model.mjs stats` shows how close Claude's guesses have come round by round, `examples "<topic>" --channel <channel>` gives your closest approved sentences, and `score <file>` checks a draft.

## Files

`SKILL.md` (the method), `scripts/voice-model.mjs` (the voice model, with `voice-model.test.mjs`), `scripts/next-round.mjs` (training rounds). Your samples and rules live in your `profile/`.
