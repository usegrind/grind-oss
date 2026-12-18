# Jobs track: documents

- **CV:** built by `npm run cv` from the person's own content (`resume/content/`), in the families and versions the person defines with the `resume-sensei` skill (E1; saved in `profile/config.json` `cv` and `profile/cv-method.md`). Testing versions against each other (russian-roulette) is optional, off until they say yes, and uses their own split.
- **Cover letter:** whenever the form accepts one, built from the person's own sent letters and approved sentences (E3); the only new sentence is the line about the posting.
- **Form answers:** from `profile/form-answers.md` and `profile/answer-bank.md`; anything not covered goes to the person word for word.
- **Checks before the person sees anything:** ATS check on the CV (parse 95+, every true must-have keyword), voice check and pre-flight on every text.
