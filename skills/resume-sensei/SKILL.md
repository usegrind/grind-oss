---
name: resume-sensei
description: A guided CV method for any field. Explains what a CV method is (families of CV by role type, versions of each such as one page or full length with results, an optional A/B/C test dealt from a deck, results tracked per version) and then helps the person define their own, a carpenter or a designer alike, saving their answers in their profile. Use when the person asks to set up, review or change their CV method; when a CV is written, tailored, shortened or chosen and no CV method is set yet (profile/config.json has no cv key); when a role does not fit any of their CV families; or when the CV test's results are read. Works alongside the job-applications skill, which runs the rest of an application.
---

# resume-sensei

A CV method is a small set of decisions made once, so that every application gets the right CV without judgement on the day: which **family** of CV fits which kind of role, which **versions** of each family exist, whether to **test** versions against each other, and the person's own **rules** for what goes on the page. This skill explains the method, then asks the person to define theirs. It ships no one's families, versions, numbers or rules: every value comes from the person.

Facts never live here. Every claim on a CV comes from the person's own `profile/facts.md`; a number not there does not go on the CV.

## When the method is not set yet

`profile/config.json` has no `cv` key, or `cv.families` is empty. Then:

1. **Explain the method in plain words**, short, with an example from the person's own field (`profile/targeting.md`, "What to go for"). Use `references/method.md`. Say plainly that everything is optional except one family.
2. **Ask the questions** in `references/questions.md`, a few at a time, in the person's pace (`questions.pace` in `profile/config.json`). Offer "later", "skip" and "not sure" on every one. Suggest, never decide: when they are unsure, offer the simplest choice (one family, one version, no test) and say they can change it any time.
3. **Save the answers** as an onboarding answer for area E1 (and E2 for page rules), so they are dated, logged word for word and counted in coverage:

   ```
   node kit/onboarding/onboard.mjs --workspace . --answers <answers.json>
   ```

   with `{"confirmed_by": "<their name>", "answers": {"E1": {"status": "complete", "values": {"cv": { ...the cv object... }, "families": "...", "rules": "..."}}}}`. The `cv` value goes to `profile/config.json` `cv`; the rest go under "CV method" in `profile/cv-method.md`. The shape of `cv` is in `references/method.md`, "Where the answers go".
4. **Make the variants they asked for** in `resume/content/variants.mjs` (one entry per family and version, ids as in `cv.versions`), from their facts only. Show each new version to them before any application uses it.
5. **Read it back** in five lines: families and what each is for, versions, test on or off with its split, their rules. Change anything they correct, the same way.

## When the method is set

- **Choosing a CV for a role:** the order is always role first (on fit, as before), then family (whose "for" matches the posting's top requirement; if two are close, say which and why in one line), then group, then version. With the test on, the version is dealt by `npm run russian-roulette -- --family <family> --role <role-folder>` (`job-applications` skill, `references/russian-roulette.md`); never pick it by hand.
- **A role fits no family:** use the closest one and say so, or ask the person whether to add a family. Never invent one silently.
- **Writing and editing:** follow the person's own rules in `profile/cv-method.md` and their voice (`adaptive-voice` skill). The general rules in `references/method.md`, "Rules that hold for everyone", apply too.
- **Reading results:** `npm run review` compares outcomes by `cv_format`. Compare test families only. Never call a winner on thin numbers; changing the split, the groups or the versions is the person's decision. Propose it with the evidence.
- **Changing the method:** ask what changed, update `cv` through an E1 answer as above, and say what it affects (cards already dealt stay; a new split applies from the next fresh deck).

## References

| File | Read it when |
|---|---|
| `references/method.md` | Explaining the method, building versions, the `cv` config shape, the rules that hold for everyone |
| `references/questions.md` | Asking the person to define their method: the questions, in order, with examples for different fields |
