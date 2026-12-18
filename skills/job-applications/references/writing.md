# Writing in the person's voice

The person's `profile/voice.md` always wins over this file. This file covers what holds for anyone: how to be bold without selling, specific without stalking, and correct without sounding generated.

## The person's own words first

Drafted prose, however clean, can read as generated to the person it is written for. What survives is their own sentences. So:

1. **Free-text form questions** ("tell us about a time...", "why us?", "what did you like or dislike..."): use the workspace's `profile/answer-bank.md`. Match by meaning, not wording. Trim by cutting their sentences; never add new ones.
2. **A question the bank does not cover:** it goes to the person word for word (batched with the day's other questions), and only what they save goes out; voice-note style is fine. The card always carries a suggestion they can start from: an answer built from their approved ones, or advice on what to say when only they know the answer or the form wants no help from AI (the `answer-board` skill, "Every question card carries a suggestion"). Never send a suggestion they have not saved.
3. **Editing their answer:** fix grammar, spelling and speech-to-text errors; cut spoken filler ("basically", "you know", "Okay, for question two"); add only what a reader needs to follow (a company name the answer assumes). Keep their words, their order, their repetition and their long sentences. Show every change you made beyond spelling, and flag anything that contradicts their facts file or itself (for example "sole designer" next to "one other designer") as a question, not a fix.
4. **Cutting for length:** offer cuts as a list of removed sentences, plus the cut version. Never rewrite to shorten.
5. **Save it:** once approved, add it to the answer bank with the question, the questions it also fits, and where it was used. Save the raw version in `voice.md` as a sample.
6. **Letters and emails:** build from their approved sentences (the bank, past approved emails) and keep any new connecting text to a minimum, then run the checks below.

## Cover letters with every application

Include a cover letter whenever a form accepts one: an upload field, or a text box for a letter, a note or "anything else". Find the person's past letters first (their Sent folder, their documents, earlier applications) and treat the ones they actually sent as the source: their shape, their sentences. Flag anything in those letters that is no longer true and never reuse it. A new letter is their sentences with current facts, the company and role swapped in, and one sentence about the posting in their own pattern. Save it as PDF and text in the deliverables folder, and run the voice check and `ats-check.mjs --letter` on it.

## The shape of an application email or cover letter

1. **Who and what, in two lines.** Name, what they do, the role as the posting writes it. If the hook is strong, it can lead instead.
2. **The strongest proof for their top requirement.** Name the product or employer, say what the person did, give one real number. One thought per sentence.
3. **The second proof, or what only this person brings.** The angle a hundred other applicants cannot claim.
4. **The hook.** What they said or did, and how it connects to the applicant's work (see `research.md`). Or the product observation and what the applicant would like to work on.
5. **Logistics, only if they matter.** Location, time zone, visa, relocation, availability, in one or two plain sentences.
6. **Close.** CV line, the links block exactly as the person lays it out, the person's sign-off.

Lengths: application email 180 to 300 words. Cover letter 250 to 400. Note to a hiring manager under 110. Referral ask under 120. Public comment under 45. LinkedIn connection note under 300 characters.

Subject line: the role as written, plus the hook or the strongest proof when it fits in a few words. No clickbait, no all caps.

## Bold, not salesy

- **Lead with the best true thing.** The most impressive relevant fact goes in the first paragraph, not the fourth. Do not bury numbers.
- **State it.** "I led the redesign" not "I was fortunate to be part of". No hedges: "I think", "I feel", "hopefully", "I might be".
- **Show fit, never claim it.** Cut "I'd be a great fit", "perfect candidate". The proof says it.
- **Ask plainly.** "I'd like to talk about the role" not "I'd be grateful for any opportunity".
- **One confident line is allowed** where the person states what they want to do or build, as long as the next sentence carries proof.
- **Handle a gap once.** Name it in a sentence, give the closest real proof, move on. Never apologise.
- **Do not undersell.** If the facts file allows a big claim (money raised, a team led, a named award), use it where it is relevant. Don't hedge it.

## Specific, not stalking

- One hook per message, tied to the role.
- Say what they said or did, then what the applicant did. The applicant stays the subject.
- Never write as if you know their internal problems. Say what was noticed, and that the person wants to work on it.

## Sounding like a person

Write how the person writes (their measured sentence length, openers, sign-off, punctuation). Then remove the tells of generated text:

- Em dashes, and en dashes used as dashes.
- "It's not X, it's Y" and "not just X, but Y".
- A tidy line that sums up the paragraph at its end. End on the fact. Also no clause tacked onto the end of a sentence ("..., and the team was busy").
- Mirrored pairs: "no X and no Y", "when it was clear... when it was loose", "I liked... I disliked..." in matching sentences.
- Writerly words the person never uses ("drifted", "the world's rules"). If you would not hear it in their voice note, cut it.
- Lists of three where two or four is the truth.
- Every paragraph the same length. Vary them.
- Colon reveals ("Here's the thing: ...") and rhetorical questions.
- Intensifiers: truly, genuinely, deeply, incredibly.
- Essay connectives at the start: Furthermore, Moreover, Additionally.
- Resume-generator verbs: spearheaded, orchestrated, honed, fostered.
- Stock phrases: "I hope this finds you well", "I am writing to express", "passionate about", "proven track record", "looking forward to hearing from you".

## Grammar

Correct, plain and conversational. Contractions are fine. Use the person's spelling (British or American) from their voice file. Numbers as digits for counts (20,000, 4.5 stars), words for small numbers in prose (three continents). Read the draft aloud in your head: anything you would not say out loud to the hiring manager comes out.

## Before showing a draft

1. Run `scripts/voice-check.mjs` with `--profile`. Zero errors. Every warning fixed or knowingly kept. For a cover letter, also run `scripts/ats-check.mjs <letter> --letter --keywords keywords.txt`: the company and the exact role title named, three to five must-have terms carried naturally (`ats.md`).
2. Check every fact against `profile/facts.md`. Every number has a source.
3. Check the hook against `research.md`: quote exact, link live, date recent.
4. Check names: the company, the role title as they write it, the person's name spelled right.
5. Check length against the targets above.
6. Show it with a short "Why it says what it says" note: hook and source, the two proofs and their sources, any assumption.

If you are unsure about the opening, give one alternative first line under the draft, not two full drafts.
