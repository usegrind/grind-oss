---
name: adaptive-voice
description: Write in a person's own voice and keep learning it. Reads their voice rules, approved sentences and sentence-training log before drafting; runs sentence-training rounds (Claude's guess at how they would say a line, then their correction) and turns every correction into a principle, a bank line and, where it can be caught, a check. Use before writing anything that goes out under the person's name (cover letter, form answer, CV summary or bullet, email, LinkedIn or X message), when the person says a draft sounds like AI, robotic, salesy or "not how I'd say it", when they rewrite a sentence, and when they ask for sentence training or voice training.
---

# Adaptive voice

The goal is text the person would have written themselves: their words, their register, their length. This skill holds the method. Everything about the person lives in their workspace and is read fresh every time, because it keeps changing.

## Where things live (in the workspace)

- `profile/voice.md`: the rules, each dated, with their words. Rules from edits outside training land here.
- `profile/voice-training.md`: the training rounds (stock line, Claude's guess, their verdict, their version) and the **Principles so far**, each citing the pairs that taught it. Every section declares its channel on a line under its heading, `Channel: applications | outreach | messages | product-docs`: examples are drawn from one channel only, and the principles are shared.
- `profile/answer-bank.md`: approved sentences, cut and reused, never rewritten.
- `profile/banned.txt` and `profile/preflight-checks.json`: what the scripts can catch.
- Checks to run on every draft: the job-applications `voice-check.mjs` and the learning-loop `preflight.mjs`.

## Writing in their voice

1. Read the principles in `voice-training.md` and the dated rules in `voice.md`. They outrank anything below.
2. Build from approved sentences first (the bank, their trained versions). Write new prose only where nothing approved fits, and keep it to the posting line or the one fact that changed.
3. For each new sentence ask, in order:
   - **Would they say it?** Read it as they would say it to a peer. Their chat messages show word choice and meaning, not register: fillers and thinking-aloud stay out.
   - **Is every word earning its place?** Cut what adds no fact. Fewer words win when they make the stronger case; a big ask may take a few more.
   - **Any tell?** Stacked adjectives, three-beat slogans ("real X, real Y"), mirrored pairs, doubled phrases that mean the same thing, redundant possessives ("I design my products"), habit words ("also" with nothing before it).
4. Run the voice check and pre-flight. Zero errors before the person sees it.
5. Show only what is new or changed, so they can correct it quickly.

## A training round

1. Pick five lines with `node ~/.claude/skills/adaptive-voice/scripts/next-round.mjs --workspace <ws>`: untrained sentences, most reused first (CV bullets and letter lines that go out every time are worth the most). Mix in any line they recently flagged.
2. For each, give the stock line and Claude's guess, written with every principle so far. Number them `<round>.<n>`. Ask for a verdict and their own version.
3. When they answer:
   - Record each pair in `voice-training.md` the same turn, under a section whose `Channel:` line matches where the text goes (start a new section, with its Channel line, when none fits). Their version is the rule. If they spoke it or gave options, clean grammar and filler only, pick one when they say "whichever you think is best" (say which and why), and write down exactly what changed.
   - Turn what they said into principles: add a new one, or cite the pair under an existing one. A principle is general ("no redundant possessives"), never the sentence itself.
   - Replace the stock line wherever it lives (answer bank, templates, CV source, proof) with their version, and rebuild what depends on it.
   - If the lesson is mechanical, add it to `banned.txt` or the pre-flight checks. If it is judgement, add a manual check question to the corrections ledger (learning-loop skill).
4. Offer the next round. Never treat the voice as learned: a perfect round on a small set proves little. Keep training until there are at least 50 pairs across every kind of text that goes out (letters, CV lines, form answers, emails, LinkedIn and X messages), and keep logging real-draft edits after that. Move to a new kind of text once a kind has two rounds accepted unchanged.

## Recursive learning

Every sentence the person approves becomes training data, and new sentences are generated from that data. Over time the guesses should need fewer corrections. This is learning from a growing set of examples and principles, read fresh each session. It does not change the model itself, so the log has to stay complete and current.

The loop, every time new text is needed:

1. **Retrieve.** `node ~/.claude/skills/adaptive-voice/scripts/voice-model.mjs examples "<what the sentence must say>" --channel <where it goes> --workspace <ws>` returns their closest approved versions from that channel, and every principle. Write from those, not from scratch. The channel is required: `applications` (CV, letter, form answer), `outreach` (cold email), `messages` (LinkedIn or X message or note, email reply, follow-up), `product-docs` (README, changelog). Never borrow examples from another channel; an empty channel means writing from the principles and `voice.md`, then logging what they approve under it.
2. **Generate.** Draft two or three candidates that say only the facts on file. Size them by the `his/stock length` figure from `stats` (they cut, or they add).
3. **Self-check.** `voice-model.mjs score <draft>` flags what breaks a principle. FIX lines must change; LOOK lines need a reason to stay. Keep the candidate with the best score that still makes the strongest case (principle 9: never trade away specifics for brevity).
4. **Predict.** Before showing a training line, note the verdict you expect (accepted, close, rewritten). Wrong predictions show which principle is missing.
5. **Learn from the answer.**
   - Approved unchanged: add the line to the log as a real-draft pair (id `D.<n>`, verdict "accepted") so it becomes an example.
   - Edited: add the pair with their version, update or add a principle, and fix the source line everywhere.
   - Rejected: add the pair with their words on why, and turn the reason into a principle.
6. **Measure.** `voice-model.mjs stats` after each round or batch. "guess~his" should rise round on round. If it stalls, the principles are too vague: ask the person for the rule in their own words. If a principle is broken twice, promote it to a check (`banned.txt`, pre-flight, or a rule in `voice-model.mjs score`).
7. **Prune.** When a newer pair contradicts an older principle, the newer one wins: rewrite the principle and cite both pairs. Never delete a pair.

Real drafts count as training too. When the person edits a letter, an answer or a message they were sent for approval, log each changed sentence as a `D.<n>` pair the same turn.

## Never

- Put words in their mouth: a new fact, a feeling they did not state, or a sentence they did not approve going out under their name.
- Treat an accepted guess as permission for its style everywhere: it holds for that kind of line until another round says otherwise.
- Overwrite a recorded version of theirs. A later correction gets a new pair that cites the old one.
