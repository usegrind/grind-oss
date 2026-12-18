# Filling application forms in the browser

Load the `chrome-browser` skill before the first browser step. Work in a new tab.

## Read the form before the browser

Most tracking systems publish postings, and often the form, without sign-in. Read them with `curl` first. It is faster and cheaper than a browser, and the form's questions decide whether the application is worth doing.

- **Ashby:** all of a company's postings, with pay: `https://api.ashbyhq.com/posting-api/job-board/<company>?includeCompensation=true` (the slug is in `jobs.ashbyhq.com/<company>/...`; `ashbyhq.com/careers?ashby_jid=<id>` is a posting on Ashby's own board, slug `ashby`). Form questions: POST to `https://jobs.ashbyhq.com/api/non-user-graphql?op=ApiJobPosting` with operation `ApiJobPosting`, variables `organizationHostedJobsPageName` and `jobPostingId`, selecting `jobPosting { title applicationForm { sections { title fieldEntries { isRequired field } } } }`.
- **Greenhouse:** `https://boards-api.greenhouse.io/v1/boards/<company>/jobs/<id>?questions=true` returns the posting and its questions. It can leave out questions the live form adds (country and work-rights questions, for example), so read the form in the browser too.
- **Knockout forecast:** `scripts/knockout-check.mjs <posting-url> --profile <profile>` reads those questions and names any yes/no or select question whose true answer can trigger an auto-reject rule (`ats.md`, "What actually rejects an application"). It never changes an answer or skips a role; it sets the expectation.
- **Lever:** `https://api.lever.co/v0/postings/<company>/<id>` returns the posting. The form is on the page.
- Save the posting text to the role folder (`job-description.md` or `postings/`) with the date read.

Then check before doing any work:

- **Knockout questions.** "Are you living in the country where this role is based?", "Do you have N+ years of X? If not, please save your time", "Have you written code used in production?". If the true answer screens the person out, stop and say so in two lines. Never shade an answer to get past one. If the person gives you new facts that make a "yes" true, record them in `facts.md` first.
- **Duplicates.** One role is often posted once per region with the same text. That is one role: apply to the single posting that fits where the person lives, or the one they choose.
- **Limits.** Many companies cap applications (Ashby shows a banner, for example "no more than 3 times per 60 days" and "not the same role within 180 days"). Read it, record it in the tracker notes, and plan within it.

## Before typing anything

1. Open the posting's own apply link. If it sends you to a third-party site that asks for personal data and is not a known applicant tracking system (Greenhouse, Lever, Ashby, Workday, SmartRecruiters, Teamtailor, Workable, BambooHR, the company's own domain), stop and ask.
2. Read the whole form first: every section, every page you can see without submitting. List the fields.
3. Map each field to a source:
   - From the profile: `profile/form-answers.md` first (contact, links, work authorization by country, salary, notice), then `facts.md` for work history and education. A field marked ASK there goes to the user, and their answer goes back into that file so it is asked once.
   - From this application: the tailored CV file (`.pdf`), the text CV (`.txt`) for paste boxes, the cover letter.
   - Needs the user: anything below.
4. Show the user the list of fields that need them, in one message, before you start filling.

## Fields that are the user's to answer

- **Account creation, passwords, sign-in, CAPTCHAs, email verification codes.** Hand over and wait.
  - **Hold account roles so one sign-up does the most.** Record which account a role needs (each company's Workday is its own account; one iCIMS profile or one Microsoft account covers all that company's roles) and the link where it is made. Show the person the held roles grouped by account, most roles per account first.
  - **Sign-ins happen in the browser the runs use** (for scheduled runs, the browser the extension drives), with "keep me signed in" ticked. A session that has expired holds the role again, with "sign in to X" in the day's questions.
  - **A password manager does not change this.** Never click its fill button for the person. The only exception is a dedicated credential tool in the session, where the person approves each fill in the password manager and the agent never sees the value.
- **Demographic, gender, ethnicity, disability, veteran.** Use only the standing answers in `form-answers.md`, which the person gave themselves. Where they said "prefer not to answer" for anything not covered, use that option when the form has it. A combined list ("disability, neurodivergent, veteran, parent, immigrant") where only some answers are known gets "prefer not to answer", not "none of the above". Never infer from a name, pronouns or nationality. If there are no standing answers, leave the survey blank and ask.
- **Criminal record.** Always the person's.
- **Salary expectations.** Propose the figure from the targeting file in the currency the form asks for, say how you got it, and wait for a yes.
- **Visa and sponsorship.** Answer only from the facts file. If the role's country is not covered there, ask.
- **Start date, notice, relocation, "how did you hear about us", referral name.** Ask unless the profile states it.
- **Free-text questions** ("Why us?", "Tell us about a project"). Write them with `writing.md`, run the voice check, and show them with the other answers.
- **Consent boxes** (privacy policy, data retention, future roles). Tell the user what each one says and let them choose. Do not tick marketing consent.

## Cover letter fields

An upload field takes the letter's PDF. A text box ("Cover letter", "Additional information", "Anything else?") takes the letter's text. If the form has neither, there is no letter for that application. Note which one was used in the role's notes.

## Links fields

Forms ask for links in different ways. Map each by its type from `form-answers.md` (one Portfolio field, an "other links" field, a free-text "links to your work" box, add-a-link rows). If a form does it in a way the file does not cover, ask once and add the rule.

**A public link to the CV (Drive for desktop, 20 Nov 2026).** When a form wants a link to the CV rather than an upload, and the person has set up Drive in Grind (Settings, Integrations, Drive), copy the tailored CV into their Drive first instead of uploading it in the browser:

```
node <skills>/answer-board/scripts/drive.mjs --copy "<the staged, tailored CV>" --company "<Company>" --role "<Role>" --dir <the board's data folder>
```

`<skills>` is the folder the skills live in (`skills/` in a Grind install, `~/.claude/skills` on a machine that loads them there); the board's data folder is the one the board runs from. Exit 0 prints the My Drive path, a tab, and the Google account: once Drive has synced it (usually within a minute), open exactly that path in Drive in the browser, check it is the account the person applies with, and make the share link (anyone with the link, viewer). Any other exit, a different account, or a missing script (node then exits 1): upload in Drive in the browser as before. It never replaces a different file already in that folder, so a link shared for one role keeps that role's CV. Work samples still go through the browser, and only after the person has approved what is shared.

## Filling

- Prefer the form tools that set a field by reference over typing with the keyboard. Type when a field rejects that.
- Upload a plain file name ("<Name> - Resume.pdf", "<Name> - Cover Letter.pdf"), not one that repeats the posting's title: a long name copied from the posting reads as templated. Keep the tailored original under its full name and upload a verified copy from a folder for that one application, if the workspace has a staging step (`npm run stage`), use it. Before uploading, confirm the copy is the tailored file for this company.
- Upload the CV with the file-upload tool, then check the file name shows on the page. The tool only uploads files the session may share. If it refuses a file on an external drive, copy the PDF into the session's scratchpad folder and upload that copy.
- Yes/no questions are often buttons rather than radio inputs: click the one you mean and check it shows as selected.
- Location fields are often autocompletes that want a city: type the city, then pick the "City, Country" option from the list.
- Set long text with the form tool, then scroll and look: the box should show the end of the text.
- Some forms ignore values set by the form tool or by clicking an element reference, even when the page shows them (seen on an Ashby form: email, phone and two yes/no answers flagged as missing). Type into text fields, click yes/no buttons where they appear on screen, and take a fresh screenshot to confirm each answer before submitting. If the first submit shows "missing entry", fix only the named fields and check them on screen again.
- The page can scroll between clicks. Never chain several coordinate clicks after a scroll; click, check, then click the next.
- Greenhouse may email a verification code to the applicant after submit ("to confirm you're a human"). That code is the person's to enter. Leave the tab open, tell them, and record the application as waiting on the code.

## One tab at a time

Work in one tab per application, never two for one role. Before opening a form, check the role is not already applied to and read the tab list: an applied role gets no tab, and a tab already on that posting is reused. When everything on that tab is done (submitted and confirmed by the success page or the receipt email, or handed to the person), check every task for that tab is complete, then close it before moving to the next: a filled form left open invites a second application. Read the tab list at the start and end of every run and close what is finished. Submitted with no proof yet: check the inbox, and if there is still none, keep the tab and say so. Leave a tab open only when it is waiting on the person (a code, a CAPTCHA, a sign-in), and say so. Close only tabs you opened; the browser tools reach the session's own tab group, so tell the person about any finished tab outside it.
- If the form fills fields from the CV ("autofill from resume"), let it, then compare every filled field with the truth before correcting anything. Each mistake is evidence of how that system reads the CV: log it in `profile/ats-log.md` (system, field, what it read) as described in `ats.md`, then correct the field.
- Fill job history from the facts file exactly: same titles, same dates. Never adjust dates or titles to fit the form.
- Do not use the browser's saved autofill or any stored passwords.
- Take a screenshot of each section once it is filled.

## Submitting

1. Pre-submit review. First save the answers (step 2) and run the pre-flight if the `learning-loop` skill is installed: `node ~/.claude/skills/learning-loop/scripts/preflight.mjs applications/<role> --profile profile`. Fix every error, answer its manual checks, then read every answer as the recruiter for this role would, and fix anything that works against this application even when a standing answer allowed it:
   - Countries: the role's own countries, not the person's whole preference list. A long list on a one- or two-country role reads as a mass application.
   - Title and employer match the CV and the role's level; never blank when the person has a current or last employer.
   - Remote or office: the answer the posting wants, unless the person has said otherwise.
   - Cover letter attached whenever the form accepts one.
   - No answer contradicts another or the CV.
   Check location eligibility, title, employer, required attachments and every answer before submitting.
2. Save the final answers to `applications/<role>/form-answers-submitted.md` (field, answer, as typed) before submitting, so a later rejection can be compared with exactly what was sent.
3. Put every answer in one message to the user: field, answer. Mark the ones they need to check.
4. Wait for an explicit "submit". Approval of the cover letter is not approval to submit the form. The exception is a standing auto-submit rule the person has written into their workspace `CLAUDE.md`. Follow it to the letter and update its counter.
5. Submit, then screenshot the confirmation page or message.
6. Record it: tracker row status "applied" with the date, and a line in the role's `notes.md` with what was uploaded and any reference number.

If a page errors, times out or loses what was typed, stop after two tries and tell the user what happened. Do not resubmit a form that may already have gone through.
