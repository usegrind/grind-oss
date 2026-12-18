# Reading a person's design files for evidence

Use this when a proof needs more than the person's word: a "proud of" answer, a case for a role, counts for a CV line. The files show what exists. They do not show who made it, and they are not results.

## 1. Know what you can reach

- **Which account sees which team.** A person can have several Figma accounts. Each MCP server is signed in as one of them. Run `whoami` on each and note the seat per team: a Full or Dev seat allows about 200 reads a day; a View or Collab seat about 20 a month. Use the account with the Full seat on that team, and record the mapping in the workspace's `profile/sources.md`.
- **Budget before reading.** Count the files, plan about two or three calls each, and say the total before starting.

## 2. Get the file list

The MCP reads files, not folders or teams. A folder or team link needs the browser:

1. Open the folder or team page in the browser. If Figma shows a login page, close the tab and ask the person to sign in. Never type their password.
2. Tiles have no links. Fetch the lists from inside the page instead (same origin, the person's own session):
   - `fetch('/api/teams/<team id>/folders')` gives `meta.folder_rows` with `id` and `path`.
   - `fetch('/api/folders/<folder id>/paginated_files?sort_column=touched_at&sort_order=desc&page_size=100')` gives `meta.files` with `key`, `name`, `editor_type`, `touched_at`.
3. Return only keys, names, types and dates. The extension blocks output that looks like cookies or query strings, and truncates long output: keep the result in a `window` variable and read it in slices.
4. Save the index (key, name, type, last touched, by folder) to a file before reading anything. Close the tab.

## 3. Read each file with the right tool

| File type | Tool | Notes |
|---|---|---|
| Design (`/design/`) | `get_metadata` on the page, then `get_screenshot` on the frames that matter | Metadata gives frame names and counts cheaply |
| FigJam (`/board/`) | `get_figjam` | `get_metadata` fails on boards |
| Slides (`/slides/`) | `get_screenshot` on node `0:1` for a contact sheet, then single slides | Small text on a contact sheet is not readable |

Screenshots come back as short-lived URLs. Download each one to the scratchpad, look at it, and delete it after. Never copy a screenshot into the repo.

Large teams can be split across parallel agents by folder, only if the person agrees to more than one agent. Agents cannot write to the scratchpad: ask them to return findings as text, and save the reports yourself.

## 4. Separate what is theirs

For every file, write down what it shows and put it in one of these:

- **Theirs to claim:** made by them, or led by them. The files rarely say which. Look for bylines ("Presented by <name>"), credit lines, team maps. Then **ask the person** what their role was, and record the verb: "made" or "designed" only for what they made themselves. "Led", "directed" or "worked with the X team" for team work.
- **Someone else's:** contractor or teammate work credited to them (they may have directed it, but the art is not theirs), stock kits, tutorials, other companies' logos, reference moodboards.
- **Not evidence:** empty or near-empty files, thin design systems (say what is there, never "a full component library"), placeholder numbers in mock-ups.
- **Never quote:** confidential names, story, pricing, people's details, recipient names in file titles. Leave them out of every note.

Files show what was designed, never whether it shipped, launched or worked. Ask for outcomes (for example, how many people it reached) and record the answer with the date.

## 5. Record it

- A source note in `profile/sources/<project>-figma.md`: what the files show, grouped by area, the person's stated role, a "not theirs to claim" section, and the file index (keys and names only).
- New claims in `profile/facts.md` with the date and "confirmed by <name>", then proof entries and theme rows in `profile/proof.md`.
- Anything ambiguous goes to `profile/open-questions.md`, not into a draft.
- Raise loose ends with the person: things that need consent before public use (photos of real people), stray files that don't belong, confidential names visible in a file they might show.

A proof the person has not chosen to lead with stays in the proof bank. Whether it becomes a "proud of" answer is their call: on 28 Oct the person parked two well-evidenced Halcyon Games drafts because campaign work did not feel like a design feat for a design role.
