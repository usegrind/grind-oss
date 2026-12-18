# Getting through applicant tracking systems

An applicant tracking system (ATS: Greenhouse, Lever, Ashby, Workday, SmartRecruiters, iCIMS, Taleo and others) turns the CV into text, splits it into fields (name, contact, jobs, dates, skills, education), and lets a recruiter search and filter. Two things decide the first review: **can it read the CV correctly**, and **does the CV contain the words the recruiter searches for**. Design only matters to the human who opens it next, so keep the person's design and make the text underneath clean.

## Measure, don't guess

```
node ~/.claude/skills/job-applications/scripts/ats-check.mjs <cv.pdf> --source <cv.txt> --keywords <role>/keywords.txt
```

- **Parse score** (aim for 95 or more): text layer, fonts, contact details as text, standard headings, dates on their role's line, no running headers or footers, readable links, bullets, length.
- **Fidelity** (aim for 98% or more): how many words of the source text come out of the PDF intact. Merged or split words ("AItooling", "E D U C A T I O N") fail here.
- **Match score** (aim for 75 or more, and every must-have): how many of the posting's terms appear in the text.

These are the script's own measures, not a vendor's number. Vendors do not publish one. Say that when reporting a score.

## What makes a CV parse cleanly

1. **Real text.** Never a scan or an image of text. Fonts embedded with a Unicode map.
2. **One reading order.** Single column for the body. A right-aligned date on the same line as the role is fine. Side columns, text boxes and tables get read in the wrong order.
3. **Contact details in the body**, as text: name alone on the first line, then location, phone with country code, email, and profile URLs written out (`linkedin.com/in/name`, `github.com/name`). A word like "Portfolio" that only links somewhere is invisible to a parser. Avoid link shorteners.
4. **Standard headings:** Summary, Experience, Projects, Skills, Education (Certifications, Awards also fine). Not "Selected builds" or "My story".
5. **Each job as: Company, location, dates on one line; title on the next; bullets after.** Dates as "Apr 2022 – Apr 2024" or "Apr 2022 to Present", the same format everywhere.
6. **No running headers or footers.** Their text lands in the middle of a job.
7. **Bullets that exist as characters** ("- " or "•"), not only as styling.
8. **Modest letter-spacing.** Wide tracking on headings splits words into letters.
9. **Plain characters.** No icon fonts or symbols standing in for words (a phone icon instead of "Phone").
10. **File:** PDF unless the posting asks for .docx, under 2 MB, two pages or fewer, named "First Last - CV - Company - Role.pdf".

## Keywords: true words, in their words

1. Read the posting and write `keywords.txt` in the role folder: 10 to 20 terms. Mark must-haves (the requirements list, the job title, tools named twice) with a leading `!`.
2. Run the check. For each missing term, decide:
   - **True and on file:** add it where it belongs, in the posting's own words. The job title in the headline and summary. Tools in Skills. Domains in the bullets ("fintech" next to the fintech job).
   - **Not true, or not on file:** leave it out and name it as the honest gap in the fit map. Never add a keyword for a skill the facts do not support, and never hide keywords in white text or tiny type. Recruiters read what the parser found.
3. Keep the person's design. Keyword work changes words, not layout.

## Cover letters

Many systems store the letter as text next to the CV, and recruiters search it too.

- Run `ats-check.mjs <letter> --letter --keywords <role>/keywords.txt`. Name the company and the exact role title. Carry three to five must-have terms naturally.
- Plain text or a simple single-column PDF. No header graphics. One page.
- When a form has a text box for the letter, paste plain text: no markdown, no bullets that turn into symbols.

## Learning from real systems

Every application is a test. The workspace keeps `profile/ats-log.md`:

1. When a form offers "autofill from resume", let it parse the CV, then compare every field it filled with the truth before changing anything. Log what it got wrong (system, field, what it read, why).
2. When a recruiter, a rejection or a tool shows how the CV was read, log that too.
3. When the same fault shows twice, fix the cause in the CV build or this guide, and add a check to `ats-check.mjs` if it can be tested.
4. When a posting asks for something new (a format, a section, a file type), note it with the date and system.

Read the log before tailoring. It is how the rules stay current.

## What actually rejects an application (research, 31 Oct 2026)

Read after two fast rejections (one in about 29 hours, Datanite in 18.6), both after "no work rights, needs sponsorship or relocation" answers. Most sources are vendor docs or career blogs; the strength of each point is marked.

- **Knockout questions are the real auto-reject (strong: vendor docs).** Greenhouse "Application Rules" reject an applicant on the answer to a yes/no, single- or multi-select question; Greenhouse's own example is a relocation question answered "No" ([Greenhouse help](https://support.greenhouse.io/hc/en-us/articles/360000653472)). Ashby has per-job and global auto-reject rules on application questions ([Ashby docs](https://docs.ashbyhq.com/global-application-questions-and-global-auto-reject-rules)). Work authorization, sponsorship, location ("are you based in X") and relocation questions are the usual targets. Answers stay true; what changes is the forecast: a select question the person cannot truthfully answer the "right" way is a likely auto-reject, so say so in the ranking and the daily report, and spend effort on roles without one.
- **CV text rarely auto-rejects; it ranks (medium: recruiter survey).** In one survey only 2 of 25 recruiters had their ATS reject on content or match score ([HR.com](https://www.hr.com/en/app/blog/2026/04/ats-rejection-myth-debunked-92-of-recruiters-confi_mntajhyq.html), [Enhancv](https://enhancv.com/blog/what-is-ats/)). A weak keyword match buries a CV in recruiter searches rather than deleting it, and volume (hundreds to thousands of applicants) is the bigger reason for silence. Keep the parse and keyword checks; they decide where the CV sits in a search.
- **AI review reads criteria, people decide (medium: Ashby's own materials).** Ashby's AI-assisted review marks which recruiter-set criteria an applicant meets, with citations, and can check long free-text answers against them; a person advances or rejects ([Ashby](https://www.ashbyhq.com/blog/product/ai-assisted-application-review), [docs](https://docs.ashbyhq.com/ai-assisted-application-review)). So free-text answers should name concrete evidence for the posting's must-haves. Ashby's fraud detection flags fake candidates ([release](https://www.ashbyhq.com/product-updates/introducing-fraudulent-candidate-detection-and-management-to-help-you-focus-on-legitimate-candidates)): keep phone, location and history consistent.
- **"AI-written" detection: no ATS feature confirmed; human suspicion is real (medium).** No major ATS is confirmed to detect AI text, and in a controlled test recruiters did no better than chance on AI-written cover letters, yet many hiring managers say they dismiss applications they suspect ([summary with sources](https://www.gettailor.ai/blog/ai-resume-detection), [Resume Genius](https://resumegenius.com/blog/ai-impact-on-hiring-2026)). What triggers suspicion is generic wording and missing specifics, so the person's own sentences and real numbers are the defence, not tricks.
- **File names: not a ranking signal; keep them plain (weak: guides agree, no vendor data).** Guides recommend "First Last - Resume.pdf"; none shows an ATS scoring the name ([Jobscan](https://www.jobscan.co/blog/writing-a-resume-pay-attention-to-the-file-name/), [VisualCV](https://www.visualcv.com/blog/how-to-name-your-resume-file/)). A name that copies the posting's title reads as templated to a person. Use plain names from a verified per-application copy (`forms.md`).
- **Apply early (weak to medium: consistent direction, old or secondary data).** Applying in the first few days after posting is linked to more interviews (SmartRecruiters via [Dice](https://insights.dice.com/2019/10/30/best-times-days-submit-resume), TalentWorks via [secondary](https://jobstrack.io/blog/first-mover-advantage-applying-early-tech-jobs)). Shortlists form early; a role 3 weeks old has weaker odds. Rank fresh roles first.
