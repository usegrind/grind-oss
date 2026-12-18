# How Claude fails, and the question that catches each one

Use the class name in a correction entry to connect it to the check that can catch it.

| Class | What it looks like | Detector question | Usual checks |
|---|---|---|---|
| `literal-rule` | A standing rule applied word for word where it hurt this case. | If the user watched me apply this rule here, would they say it helps *this* case? | `countries_match_posting`, `work_mode_match_posting`, `field_expect` |
| `stale-rule` | An older rule or claim left live after a newer instruction, often in a second file. | Is there a newer instruction on this topic (ledger, dated rules, this session)? Did I search every rule file for the old wording? | `superseded`, `pattern` |
| `over-correction` | The fix for one mistake swings to the opposite extreme. | Does my fix forbid something the user still wants in some cases? In which cases does the old way still apply? | `title_for_role`, manual |
| `guessed-fact` | A claim, number, date or attribution not on file. | Can I point to the line in the facts file, or the user's own words, for every claim, number, date and attribution? | `numbers_sourced`, `years_claim`, `pattern` |
| `no-whole-review` | Each part checked, the whole never read as the recipient sees it. | Have I read the whole thing end to end, as the recipient would, against what they asked for? Does any part contradict another? | `answers_saved`, `cover_letter`, `title_for_role` (CV match), manual |
| `wrong-framing` | True, but framed below the person's level or with the wrong emphasis. | Does the framing give them the best true chance with *this* reader? Is the strongest proof first? | `title_for_role`, `pattern` with `first_chars` |
| `ignored-preference` | The user already answered; Claude asked again or did otherwise. | Did they already say this? Search the ledger and the rule files before asking or deciding. | `field_required`, `pattern` |
| `voice-drift` | Prose that reads as machine-made, not the user's. Mirrored pairs, punchlines, writerly words, banned phrases. | Is every sentence theirs (bank, sent letters, raw answers), or a fact line? Did the voice check pass? | `from_bank`, `banned_list`, `external` voice check |
| `scope-creep` | Changing what was not asked: another repo, a public profile, fields that were already right. An explanation read as an order. | Did they ask for this change, or explain something? Is every file I touched in scope? | manual |
| `silent-side-effect` | An action changes or wipes something unnoticed. | What did it look like before, and does everything that was right still look the same after? | manual (before/after compare) |
| `false-blocker` | Refusing or deferring something the user already authorised. | Is there a standing permission that covers this? Quote it before saying "I can't". | manual |
| `missing-step` | A downstream need not recorded now. | After this goes out, what will we need to know later, and is it written down now? | `answers_saved`, manual |
| `tick-everything` | Every option allowed is ticked instead of the ones that are true and help. | Did I pick each option because it is true and fits, or because it was allowed? (Discovery settings such as profiles and alerts are the exception: there, wide is right.) | `max_options`, `countries_match_posting` |
| `new-preference` | Not a failure. A preference the user stated through a correction. Captured so it is never missed. | Have I recorded it where the next draft will read it, with a check? | any |

## Patterns to watch across classes

- **Check for stale copies.** After a rule changes, search the other rule files and templates for its old wording.
- **Standing answers are defaults, not answers.** Literal-rule and tick-everything both come from filling a field from a list without reading the posting. The pre-flight's posting-aware checks exist for this.
- **Check for overcorrection.** Specify the cases where the original rule still applies.
- **Check templates.** Keep saved answers and reusable snippets in sync with the current rules.
