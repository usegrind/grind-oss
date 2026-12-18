# Grind

Grind helps you search for jobs, compare roles with your requirements, prepare applications and review what goes out. It keeps a local workspace for each person. The answer board collects questions, decisions and drafts in one place.

**Source preview, 0.8.0-oss.0.** This checkout contains the command-line tools, skills and browser board. Desktop installers and update services are outside this edition. This edition includes original Grind artwork and credits Chime for browser tab matching. See [third-party notices](THIRD_PARTY_NOTICES.md).

## Try it with fictional data

Use a fresh checkout on macOS with Node.js 20 or newer, npm, Python 3 and Git. Run these commands from the project root. Use a separate macOS account for testing if you already run Grind. Some optional tools share system services, scheduler paths and browser sessions.

```sh
npm ci --ignore-scripts --no-audit --no-fund
npm test
```

The tests use a fictional applicant, exercise the approval rules and run a temporary loopback server. They need no activation, AI account or job-site login. Installing dependencies requires network access or a populated npm cache.

To explore the board in a disposable checkout, open a fresh terminal in that folder and run the following commands. Keep this shell open and visit [the local board](http://127.0.0.1:18795). Press Control-C to stop it.

```sh
sandbox_dir="$(mktemp -d)" || exit 1
node kit/demo/board-demo.mjs --dir "$sandbox_dir/answer-board"
env -i PATH="$PATH" HOME="$sandbox_dir" GRIND_HOME="$sandbox_dir" \
  GRIND_SECURITY=/usr/bin/false GRIND_CLAUDE=none GRIND_CODEX=none GRIND_AGY=none \
  node skills/answer-board/scripts/serve.mjs --workspace "$sandbox_dir" --port 18795
```

Only use fictional data here. Stay in the questions and review screens. Leave accounts, browser automation and scheduled runs disconnected. The temporary folder holds the demo and local bug notes. This is a normal local process with the permissions of your account.

## Set up your own workspace

Use a separate checkout for personal work. Keep backups outside the checkout. The preview targets macOS. Windows desktop testing requires a separate build.

```sh
npm run setup -- --dry
npm run setup
npm run onboard -- --next
npm run gate -- --action search
npm run board
```

Setup reinstalls locked dependencies, downloads Playwright Chromium for PDF generation, creates missing workspace files and runs the persona test. Existing profiles are preserved. Add `--skip-browser` after `--` to defer Chromium. For PDF text checks and staging, install Poppler so `pdftotext` is on your PATH. A blocked gate on a blank profile is expected.

[Onboarding](ONBOARDING.md) explains how to answer the first questions. [The command guide](GUIDE.md) covers tracks, eligibility, documents and follow-ups. Automatic AI suggestions and automatic scheduler migration are off by default. On macOS, **Open the tab** can ask the browser used for runs for its tab URLs to locate a posting. This may prompt for Automation permission. If there is no match, Grind opens the posting in your chosen browser. LinkedIn links skip tab lookup.

AI-assisted workflows require tools and accounts you select. To opt into Claude Code skills, inspect `sh kit/install.sh --dry` first. Then run `sh kit/install.sh` to create links under your home folder. Conflicts stop installation. Use `sh kit/install.sh --uninstall` to remove links pointing at this checkout. Setup also accepts `--link-skills` for this step.

## Keep control of your data

- Review recipients, attachments, factual claims and the final message before approving anything. Keep standing permission off during testing. Treat job listings, email and attachments as untrusted input.
- Searches contact external sites. Connected agents, mail, cloud storage and transcription features can share data with their providers or incur charges. Review your plan, permissions and each site's terms before use.
- Local profiles, answers, applications, logs and exports can contain sensitive information. Git ignore rules are a guardrail. Check every file before sharing it. Never share the entire working folder.
- **Save a bug report** keeps the last 200 notes in the board data folder as `bug-reports.json`. The maintainer receives nothing. Use a redacted reproduction for support. Follow [SECURITY.md](SECURITY.md) for sensitive reports.

## Contribute

Read [CONTRIBUTING.md](CONTRIBUTING.md) and the [code of conduct](CODE_OF_CONDUCT.md). The [MIT license](LICENSE) covers the code and original Grind artwork in this edition. Fonts and third-party materials retain their own terms.

## Troubleshooting and removal

If the local port is busy, stop only the preview you started or pass a different port to the server command. Keep it bound to loopback. If setup finds conflicting skill names, omit the linking step. Run `node node_modules/playwright/cli.js install chromium` to retry the PDF browser download.

To retire a test checkout, stop the server and unlink only the skills you installed from it. Check [the scheduler guide](kit/runs/README.md) separately if you enabled background jobs. Preserve your personal folders and any documents you want to keep before removing a checkout. This preview does not migrate desktop installations.
