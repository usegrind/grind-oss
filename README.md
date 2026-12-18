<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="skills/answer-board/brand/out/app-dark.svg">
    <img src="kit/images/grind.svg" width="112" height="112" alt="Grind app icon">
  </picture>
</p>

<h1 align="center">Grind</h1>

<p align="center">
  <strong>A local workspace for your job search, from the first shortlist to the interview.</strong><br>
  Compare openings, answer repeated questions once, prepare a CV for each role<br>
  and keep track of what you sent and who replied.
</p>

<p align="center">
  <a href="https://github.com/usegrind/grind-oss/actions/workflows/source.yml"><img src="https://github.com/usegrind/grind-oss/actions/workflows/source.yml/badge.svg?branch=main" alt="Source checks on main"></a>
  <a href="LICENSE"><img src="https://img.shields.io/badge/license-MIT-343434" alt="MIT license"></a>
  <img src="https://img.shields.io/badge/source_preview-macOS-343434" alt="Source preview for macOS">
  <img src="https://img.shields.io/badge/Node.js-20%2B-343434" alt="Node.js 20 or newer">
</p>

<p align="center">
  <a href="#try-grind">Try Grind</a> ·
  <a href="#a-tour-of-the-board">Board tour</a> ·
  <a href="#what-you-can-do">Features</a> ·
  <a href="#set-up-your-workspace">Setup</a> ·
  <a href="#privacy-and-approvals">Privacy</a> ·
  <a href="#development">Development</a> ·
  <a href="#troubleshooting">Troubleshooting</a>
</p>

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/screenshots/detail-dark.png">
    <img src="docs/screenshots/detail-light.png" width="100%" alt="Applications board with six fictional applications. Northpeak Health is selected, showing the role, submission date, pay range, fit score and current status.">
  </picture>
  <br>
  <sub>Applications · Select a role to see what you applied for, where you found it and when you sent it.</sub>
</p>

## Try Grind

**This is the macOS source preview.** You get the browser board, command-line tools and skills. There is no desktop installer in this repository. You can run the demo without a license key, AI subscription, mailbox or job-site account.

Start with Git, Node.js 20 or newer, npm and Python 3. Use a separate macOS account if you already run Grind. Optional tools can share browser sessions and system services.

```sh
git clone https://github.com/usegrind/grind-oss.git
cd grind-oss
npm ci --ignore-scripts --no-audit --no-fund
npm run demo
```

Open [127.0.0.1:18796](http://127.0.0.1:18796) when the terminal prints the board address. Leave the terminal open. The demo uses a fictional product designer named Ines Valcarce. The dates move with the day you run it.

**Try this first.** Open **Top unlocks**, select **When could you start a new role?** and expand **Show more**. Brightloom and Fennel AI ask the same question. Ines has two different start dates on file. Pick **In 1 month** and save the answer. You just resolved a question shared by two roles. Saving the answer sends neither application.

Press **Control-C** to stop. Each launch creates a fresh temporary workspace and prints its location. A previous session stays in its own temporary folder. Use fictional data only. Leave account connections, external sites, agent actions and scheduling off. The process still runs with your macOS permissions.

## A tour of the board

### Find the questions that hold up several applications

Press **⌘K** or use **Search**. You can jump to a company, an application, a question or another view. The demo salary question affects three roles. The start-date question affects two. You can see which answer will move the most work forward before opening a form.

![Search shows each question alongside the names and number of roles waiting for an answer.](docs/screenshots/search.png)

### Keep company-specific answers separate

Open **Top unlocks** and select **Why do you want to work at Brightloom?** The details pane shows the title, deadline and role behind the question. A start date can be shared. Your reason for joining Brightloom belongs with that application.

![A Brightloom question is selected beside a text field for the applicant's own answer and a card for the Lead Product Designer role.](docs/screenshots/brightloom.png)

### Check which CV a company received

Open **Resume → Log**. Find Quillstone and follow its row across to the CV version and outcome. You can compare that copy with the one Northpeak Health received. **Which works** groups results by version so you can review the evidence before changing your CV.

![The CV log lists six applications with the version sent, screening score and outcome for each company.](docs/screenshots/sent.png)

### Prepare for the next conversation

Open **Next steps** and choose **First call with the recruiter**. The invitation asks Ines about her background, notice period and pay. The practice list turns those topics into questions and keeps a count of attempts. You can read the prompts without a microphone or speech model.

![Quillstone recruiter call with a preparation timeline, invitation notes and three questions to practise.](docs/screenshots/practice.png)

<details>
<summary><strong>See what happened between runs</strong></summary>

The **Activity log** puts requests for help next to applications and replies. Select the Brightloom entry to reopen the exact question. A request for a sign-in code is a cue to take over on the employer's website. Never include real codes in a demo or bug report.

![Activity log showing the question that interrupted a run, a submitted application and a recruiter reply.](docs/screenshots/log.png)

</details>

## What you can do

| Stage | What Grind helps with | Where to look |
| --- | --- | --- |
| Find | Read fresh openings from employer boards and feeds, then check for duplicates. | [Job search](kit/tracks/jobs/README.md) |
| Decide | Compare location, pay and work rights against your requirements. Identify form questions that could rule you out. | [Command guide](GUIDE.md#commands) |
| Prepare | Match requirements to evidence, build a tailored CV and letter and stage the files for upload. | [CV workflow](skills/resume-sensei/README.md) |
| Review | Resolve missing answers, check the exact role and review a submission before it goes out. | [Approval rules](kit/gate/gate.json) |
| Follow up | Review replies, follow-ups and patterns in the results of earlier applications. | [Learning loop](skills/learning-loop/README.md) |
| Practise | Prepare for a specific interview using its invitation and the material you sent. | [Interview workflow](skills/interview-skill/README.md) |

### Beyond jobs

<p align="center">
  <img src="skills/answer-board/art/illus/leads.svg" width="22%" alt="Leads">
  <img src="skills/answer-board/art/illus/grants.svg" width="22%" alt="Grants">
  <img src="skills/answer-board/art/illus/scholarships.svg" width="22%" alt="Scholarships">
  <img src="skills/answer-board/art/illus/hackathons.svg" width="22%" alt="Hackathons">
</p>

Grind calls each type of opportunity a **track**. Jobs have the most complete workflow. The [leads track](kit/tracks/leads/README.md) includes a client list, first-contact drafts and checks against duplicate outreach. Investor outreach is at the questionnaire stage.

[Grants](kit/tracks/grants/README.md), [scholarships](kit/tracks/scholarships/README.md) and [hackathons](kit/tracks/hackathons/README.md) collect preferences and eligibility answers. Search and application drafting for those three tracks are still pending.

## Set up your workspace

Use a fresh checkout for your own records. Keep a backup outside Git. From the root of that checkout, preview the setup before running it.

```sh
npm run setup -- --dry
npm run setup
npm run onboard -- --next
```

Setup installs locked dependencies, downloads Chromium for PDF rendering, initializes missing profile files and runs the fictional persona checks. It preserves an existing profile. Use `npm run setup -- --skip-browser` to defer Chromium. PDF text verification and staging also need Poppler's `pdftotext` on your path.

[Onboarding](ONBOARDING.md) explains the nine first-session questions, where the answers go and how to record them. Start with the work you want, where you can work and the facts you're willing to use. You can defer questions you cannot answer yet.

```sh
npm run coverage
npm run gate -- --action search
npm run board
```

The gate reports what is still missing. A blank profile should be blocked. Run the board command separately even if the gate blocks a search. Your own board opens at [127.0.0.1:18795](http://127.0.0.1:18795). The demo uses a different port and folder.

### Everyday commands

Run these from your workspace. A gate check reports whether an action is allowed. It does not perform the action.

| Command | When to use it |
| --- | --- |
| `npm run onboard -- --next` | Ask for the next unanswered profile questions. |
| `npm run coverage -- --weighted` | See which parts of your profile are complete or partial. |
| `npm run gate -- --action draft` | See what is missing before drafting. |
| `npm run same -- --company "Brightloom" --title "Lead Product Designer"` | Check for an earlier application to the same role. |
| `npm run find` | Read configured external sources for recent openings. |
| `npm run review` | Find follow-ups and outcome reviews that are due. |

The [full command guide](GUIDE.md) covers document generation, pay checks, leads, interview speech tools and scheduled work.

## Privacy and approvals

- **Review what leaves your Mac.** Searches contact external sites. Agents, email, storage and transcription providers can receive data and may charge for use. Connect only the services you need.
- **Check the exact action.** Search and drafting require basic facts. Sending or submitting requires additional facts, exclusions, pay rules and approval. Unattended submission has extra [eligibility and permission checks](ONBOARDING.md#3-the-two-tier-gate). Keep standing permission off while testing.
- **Treat incoming material as untrusted.** Check claims, recipients, attachments and final text yourself. On macOS, **Open the tab** can request Automation permission to inspect a browser's tab URLs. A missing match opens the posting. LinkedIn links skip tab matching.
- **Keep your workspace private.** Profiles, CVs, messages, logs and exports can contain sensitive data. A Git ignore rule cannot protect a folder you upload. Never share the entire workspace.
- **Report safely.** The board's **Save a bug report** action keeps up to 200 notes locally. To reach a maintainer, open an [issue](https://github.com/usegrind/grind-oss/issues/new/choose) with fictional steps. Use [private vulnerability reporting](https://github.com/usegrind/grind-oss/security/advisories/new) for sensitive findings.

### Manual and scheduled runs

Start manually while setting up. The demo does not install background jobs. Review the [scheduler guide](kit/runs/README.md) before installing any. `npm run runs -- status` shows what is installed.

Skill links are optional. Inspect `sh kit/install.sh --dry` before opting in with `npm run setup -- --link-skills`. To remove links created by that installer, use `sh kit/install.sh --uninstall` from the same checkout. Scheduler removal is separate.

## Development

```sh
npm ci --ignore-scripts --no-audit --no-fund
npm test
```

Run tests from a clean checkout on macOS. They use fictional data and need permission to listen on loopback. The [source workflow](.github/workflows/source.yml) runs the suite on Node 20, 22 and 24. It covers setup, the demo workspace, local write permissions, browser tab matching, coverage output, tracks, persona rules and repeated approvals.

| If you want to change… | Start here |
| --- | --- |
| The board layout, search or navigation | [Board HTML](skills/answer-board/board/index.html) and [local server](skills/answer-board/scripts/serve.mjs) |
| The example data or demo launcher | [Fictional records](kit/demo/board-demo.mjs) and [launcher](kit/demo/start.sh) |
| Profile questions or permission checks | [Onboarding](kit/onboarding/) and [gate](kit/gate/) |
| How opportunities are handled | [Track definitions](kit/tracks/) and [skills](skills/) |
| PDF rendering and upload files | [Document tools](resume/) |
| Background jobs | [Scheduler](kit/runs/) and [run instructions](kit/runs/prompts/) |

See [the contributor walkthrough](docs/development.md) for a focused test loop and screenshot checklist. Before opening a PR, read [CONTRIBUTING.md](CONTRIBUTING.md), [SECURITY.md](SECURITY.md) and the [code of conduct](CODE_OF_CONDUCT.md).

## Troubleshooting

| Symptom | What to do |
| --- | --- |
| The demo address is busy | Run `npm run demo -- 18797` and open the printed address. Leave other instances running. |
| My board has none of the example jobs | The demo and your workspace are separate. Use `npm run demo` for Ines and `npm run board` for your workspace. |
| Search or drafting is blocked | Run the gate for that action, then answer the missing questions in [onboarding](ONBOARDING.md). |
| PDF generation cannot find a browser | Run `node node_modules/playwright/cli.js install chromium`. For extraction errors, check `pdftotext -v`. |
| A skill name is already in use | Leave linking off. Check the existing link before making changes. |

**Before retiring a checkout**, stop its board, check for scheduled jobs and unlink only the skills you installed. Back up your personal folders and documents. This source preview does not migrate a desktop installation.

## Credits and license

Chime contributed the [browser tab matching](skills/answer-board/scripts/tabs.mjs). The [MIT license](LICENSE) covers the original code, documentation and Grind artwork in this edition. Fonts, tools and third-party materials retain their own terms. See [third-party notices](THIRD_PARTY_NOTICES.md).
