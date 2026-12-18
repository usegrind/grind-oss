# The CV method, explained

Four decisions, made once and changed only by the person: families, versions, the test, and their own rules. Then results are recorded per version so the method can improve on evidence, not on hunches.

## 1. Families: one CV per kind of role

A family is a CV aimed at one kind of role. The facts are the same in every family; what changes is the headline (the true title that fits), the summary, which results lead, and which skills are listed.

- A product designer might keep "product roles", "design engineering roles" and "design leadership roles".
- A carpenter might keep "site carpentry", "fine joinery and furniture" and "site supervisor".
- A nurse might keep "ward nursing", "theatre" and "community health".

Start with one. Add a family only when a kind of role keeps coming up that the existing CVs do not lead with. Each family has a short "for" line (the roles it is for), which is how a role is matched to it.

## 2. Versions: ways of presenting the same facts

A version changes the presentation, never the facts. Common ones:

- **One page:** the summary, then results first; older roles one line each. For readers who skim many CVs.
- **Full length with impact:** every role and project, with results-led lines and the numbers that show scale in bold.
- **The original:** the CV as the person had it before, kept as the control.

Others are fine (with a photo or without, a European CV format, a skills-first layout). Each version has an id (A, B, C are the usual), a name, and a variant pattern such as `{family}-1p`, which is the id built by `npm run cv`.

## 3. The test (optional, off by default)

With two or more versions, the person can test them against each other. Families are put into groups:

- **test:** each application draws a card from a shuffled deck holding the person's own split (for example 2 A, 2 B, 1 C in every five). The deck is exact at any volume and carries over between days (`job-applications` skill, `references/russian-roulette.md`).
- **fixed:** roles whose readers study the whole story (leadership, fellowships) always get one chosen version and stay out of the comparison.
- **none:** the default version, not compared.

Which group a role falls in is decided from the posting before any card is drawn, by a rule the person sets (for example: "titles with Head of, Director or Manager are fixed"). Never by judgement on the day.

## 4. Results tracked per version

Each application records `cv_variant`, `cv_format` (the version dealt, or `<id>-fixed`, `<id>-untested`) and `found_via` in `profile/outcomes.csv`. `npm run review` groups outcomes by version. Compare, in order: replies at all; rejections within 48 hours (usually an automatic screen); interviews and offers once there are enough. Interviews are rare, so a winner needs many applications per version. Never call one on thin numbers.

## Rules that hold for everyone

- Employers, titles held, dates and numbers never change between families or versions. The headline, summary, framing, order and which lines appear may.
- Every claim comes from `profile/facts.md`. Never round a number up, never drop "about" or "over".
- Results, not activities: a line says what the person did and what it changed, with the number when there is one.
- Keep the person's voice; build summaries from their own sentences (`adaptive-voice` skill).
- The version never changes to pass an ATS check; a missing true keyword goes into the skills line.
- A one-page version must render on exactly one page: read the page count after every build.
- Show the person any new or changed version before an application uses it.

## Where the answers go

`profile/config.json`, key `cv` (read by `russian-roulette.mjs` and this skill):

```json
"cv": {
  "families": [
    { "id": "site-carpentry", "for": "site carpenter and formwork roles", "group": "test" },
    { "id": "site-supervisor", "for": "supervisor and foreman roles", "group": "fixed" }
  ],
  "versions": [
    { "id": "A", "name": "one page", "variant": "{family}-1p" },
    { "id": "B", "name": "full length with impact", "variant": "{family}-impact" },
    { "id": "C", "name": "my original", "variant": "{family}" }
  ],
  "default_version": "C",
  "group_rule": "Head of, Director, Manager or Foreman in the title: fixed",
  "test": { "enabled": true, "deck": { "A": 2, "B": 2, "C": 1 }, "fixed_version": "B" }
}
```

The values above are an example of the shape only; every person's are their own. `profile/cv-method.md` holds the same answers in words, dated, with the person's own CV rules ("never a photo", "certificates before experience", "always the licence number").

## Building the versions

All versions are built by `npm run cv` (`resume/build.mjs`) from the person's content in `resume/content/` (`base.mjs` holds the lines, `variants.mjs` the families and versions; the blank template ships with the kit). A full-length-with-impact version can be derived from the original by swapping in results-led lines and setting `impact: true` (the builder then bolds numbers that carry a sign of scale: a `+`, a `%`, a currency, K or M, a thousands comma). A one-page version is hand-picked: cut sections and older detail before cutting a result or the person's voice; never shorten a proper name to win a line.
