# Tailoring the CV and saving the deliverables

A tailored CV reframes true material for one role. It never adds anything that is not already true and recorded.

## What may change and what may not

| Never changes | May be reframed for the role |
|---|---|
| Employers and clients | The headline title under the name, to match the role applied for, as long as the proof bank supports that kind of work |
| Job titles actually held, and their dates | The summary or bio |
| Numbers, and what they measured | How each role is described: which responsibilities and results lead, and the words used for them (the posting's words where they are true) |
| Education, awards, certifications | Which roles, projects and bullets appear, and in what order |
| Anything in the facts file's "do not say" list | Which skills are listed, from the ones the facts allow |

The headline title is a positioning line, not a claim about a past job. "Creative Director" as a headline is fine when the CV's proof shows creative direction. "Creative Director, Halcyon Games" as a job entry is not, unless he held that title there.

## Where the files go

Deliverables live in the person's deliverables folder (named in `workspaces.md`), one folder per company, kept apart from the working notes:

```
<deliverables>/
  CV/
    <the general CV>
    <Company>/
      <Name> - CV - <Company> - <Role>.pdf
      <Name> - CV - <Company> - <Role>.txt (plain text, for pasting into forms)
  Cover Letters/
    <Company>/
      <Name> - Cover Letter - <Company> - <Role>.txt
      <Name> - Cover Letter - <Company> - <Role>.pdf (only when a form wants an upload)
```

Use the company's own spelling and capitals for folder names. Two roles at one company share the company folder and differ by role in the file name. Working notes (posting, fit map, research, drafts) stay in the workspace's `applications/<company>-<role>/`. If the person has no deliverables folder, save everything in the role folder.

## If the workspace has a CV build (preferred)

1. Pick the variant whose lead matches the fit map's two strongest proofs. If two are close, say which and why in one line.
2. Build it with the company and role filled in. The build should write to the deliverables folder (see the workspace README for the command).
3. When the role needs a different framing than any variant gives:
   - a different order or selection of bullets: change the variant;
   - different wording of a fact: add a new bullet to the bullet library with the same fact in the new words, and use it in the variant. Keep the old one. Show the user the new wording before building.
   - a fact that is not in the facts file: stop and ask. It never goes in on inference.
4. Rebuild and check.

## If there is no build

Work from the person's current CV and the facts file. Produce a PDF and a plain-text version. Keep the person's layout unless they ask for a new one.

## What to change for a role

- **Headline and summary:** name the role as the posting writes it, and lead with the proof that matches their top requirement.
- **Order:** the most relevant experience or projects first. Older or unrelated roles can shrink to one line.
- **Bullets:** keep the ones that answer the posting's requirements. Each says what the person did and, where the facts allow, one number.
- **Keywords:** use the posting's words for things the person really did. Never add a keyword for a skill the facts do not support. Applicant tracking systems read plain text, so keep keywords in the text, not only in graphics.
- **Skills:** only what the facts file allows. Respect "never list" rules (a person who builds with AI agents but does not write code does not list programming languages as their skills).

## Checks before calling it done

- Open the PDF and look at it: page count (two pages or fewer), no overflow, no orphaned headings, links work and stay underlined if the person wants them so.
- Search the text version for placeholders (`[`, `{{`) and for the wrong company or role name.
- Employers, titles held and dates match the facts file exactly.
- File and folder names follow the pattern above.
- Run the voice check on the summary paragraph and on the cover letter.
