# Defining the person's CV method: the questions

Ask a few at a time, in this order, at the person's pace. Every question can be answered "later", "skip" or "not sure"; when unsure, offer the simplest choice and say it can change. Use examples from their own field (`profile/targeting.md`, "What to go for"), not from anyone else's. Record the answers as area E1 (and E2 for page rules) with `kit/onboarding/onboard.mjs --answers` (`SKILL.md`, step 3).

## 1. Families

1. "What kinds of roles do you go for that would want a different CV? Name each in a few words." Offer: one CV for everything is fine to start.
2. For each family: "Which roles is it for?" (the `for` line) and "What true title should its headline carry?" (from `profile/facts.md`, Title).

## 2. Versions

3. "Do you want one version of each CV, or more than one? The usual ones are a one-page version, a full-length version with results first and numbers in bold, and your original." Let them name their own.
4. "Which version should go out when nothing else decides?" (the default version)

## 3. The test (only with two or more versions)

5. "Would you like to test your versions against each other, so the results can show which works better? It is off unless you say yes."
6. If yes: "In every few applications, how many of each version?" (the deck split; for example 2, 2 and 1 in every five). Check it adds up to the deck size they chose.
7. "Are there roles that should never be in the test, because the reader studies the whole story (leadership, fellowships, senior posts)? Which version do they always get, and how do we tell them from the posting?" (the fixed group, its version and the group rule)

## 4. Their own CV rules

8. "Anything you always or never want on your CV: a photo, date of birth, home address, references, a licence or registration number, certificates first?" (E2)
9. "Any wording you never want, or rules from feedback you have had?" These go to `profile/cv-method.md` as their rules, and banned phrases to `profile/banned.txt`.

## 5. Read back

10. Read the method back in five lines and ask "Is this right?". Save corrections the same way.

## Example answers file

```json
{
  "confirmed_by": "<their name>",
  "answers": {
    "E1": { "status": "complete", "values": {
      "families": "site carpentry; site supervisor",
      "versions": "one page, full length with impact, my original",
      "test": "on, 2 / 2 / 1 in every five; supervisor roles always get the full-length version",
      "cv": { "families": [ { "id": "site-carpentry", "for": "site carpenter roles", "group": "test" }, { "id": "site-supervisor", "for": "foreman and supervisor roles", "group": "fixed" } ],
              "versions": [ { "id": "A", "name": "one page", "variant": "{family}-1p" }, { "id": "B", "name": "full length with impact", "variant": "{family}-impact" }, { "id": "C", "name": "my original", "variant": "{family}" } ],
              "default_version": "C", "test": { "enabled": true, "deck": { "A": 2, "B": 2, "C": 1 }, "fixed_version": "B" } } } },
    "E2": { "status": "complete", "values": { "never": "a photo; date of birth", "always": "trade licence number" } }
  }
}
```

The example is a shape, not a default: never fill a person's method from it.
