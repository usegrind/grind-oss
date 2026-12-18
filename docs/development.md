# Working on Grind

Start with the [source preview](../README.md#try-grind) and a fresh clone. Keep personal records in a different checkout. Read [Contributing](../CONTRIBUTING.md) before starting work on a change.

## Follow one answer through the board

1. **Generate a workspace.** `npm run demo` runs [start.sh](../kit/demo/start.sh). It creates a new temporary folder and asks [board-demo.mjs](../kit/demo/board-demo.mjs) to populate it. The fictional records use relative dates so they stay useful as time passes.
2. **Read the question.** Search the fixture for `demo-notice`. One question names two roles. The [server](../skills/answer-board/scripts/serve.mjs) reads `answer-board/questions.json` and `answer-board/answers.json` from the temporary workspace. `GET /api/state` supplies the current state to the board.
3. **Inspect the interface.** The [board](../skills/answer-board/board/index.html) holds the view, styles and browser logic. Open **Top unlocks**, pick the start-date question and select an answer. Check the affected roles and the unsaved state before saving.
4. **Verify the result.** Save the answer and reload. Inspect the temporary workspace printed in the terminal. The answer should survive the reload. A new demo starts from the original fictional data. Stop each preview with Control-C.

The server binds to loopback. The page receives a token for local writes. Do not copy it into a screenshot, sample request or bug report. The demo uses a fresh home for the board process and omits inherited credentials. It still runs as your user. Use the review screens only and leave integrations disconnected.

## Choose a test

| Change | Run from the project root | What to check |
| --- | --- | --- |
| Setup, launch, port handling or report privacy | `node --test kit/tests/source.test.mjs` | A fresh workspace, no changes to the user's home, local write checks and complete coverage output. |
| Browser tab selection | `node --test skills/answer-board/scripts/tabs.test.mjs` | An ambiguous match must never choose a tab for the user. |
| Approval or retry logic | `node skills/answer-board/scripts/once.test.mjs` | Repeated actions cannot reuse approval or send twice. |
| Opportunity types | `npm run tracks-check` | Each track has the files required for its declared status. |
| Profile and permission rules | `npm run test-persona -- --scan all` | The [fictional applicant](../kit/tests/personas/product-designer/persona.md) can progress through onboarding, with incomplete or conflicting answers handled explicitly. |

Run `npm test` before opening a PR. See [the CI workflow](../.github/workflows/source.yml) for the Node matrix. A local test cannot establish that an external job site still accepts the same form or that a connected service works. Use test doubles and describe unverified integrations in the PR.

## Refresh the screenshots

The [README](../README.md) uses real browser captures from the fictional demo. Launch `npm run demo` in a fresh checkout. Open the printed loopback address in a clean browser profile with no signed-in accounts or extensions. Keep the viewport at 1350 × 930 CSS pixels and the device scale at 1 for these images. Wait for fonts to load.

| File in `docs/screenshots/` | View to capture |
| --- | --- |
| `detail-light.png`, `detail-dark.png` | Applications → Northpeak Health, in both board themes. |
| `search.png` | Activity log → Search, with the search field empty. |
| `brightloom.png` | Top unlocks → Why do you want to work at Brightloom? |
| `sent.png` | Resume → Log, with the six fictional applications. |
| `practice.png` | Next steps → First call with the recruiter. |
| `log.png` | Activity log, with the new Brightloom question selected. |

Capture only the page. Review every image at full size, including the sidebar, employer names, browser overlays and any visible text. Confirm that the data comes from the demo generator. Check image metadata for identifying information. The repository ignores other PNGs by default. Keep any new exception limited to an individual reviewed file.

## Report a problem

Include the revision, Node version, operating system, exact navigation steps and expected result. A screenshot of the fictional board is helpful. Omit real applicant data, messages, tokens, sign-in codes and local paths. Use the [security reporting route](../SECURITY.md) for anything sensitive.
