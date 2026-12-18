# Connecting with the hiring side (LinkedIn and X)

Only when the person's workspace `CLAUDE.md` allows it. Without that permission, prepare the list and the drafts, and the person clicks.

## Who

After each application, from public sources (`research.md`, section 2):
In this order:
1. **The recruiter or talent partner** who hires designers there, or whoever posted the role.
2. **The hiring manager:** the design manager or design lead over the role's area.
3. **One or two designers on that team.** Prefer people whose work touches the role over random staff: their answers are more useful and the connection makes sense to them.

Executives (CEO, chief design officer, head of design) only at companies of about 50 people or fewer, or when they posted the role themselves. At larger companies they rarely accept invites from strangers.

Check every person's current employer on their own profile (headline, current company, or the current entry under Experience) before inviting. No invite on a name match alone.

## LinkedIn

- Connection requests only, from the person's signed-in browser. Never click Follow. Never send a message.
- Stay under the workspace's daily cap and LinkedIn's weekly invitation limit (roughly 100 to 200 a week). Stop at the first limit or warning screen and tell the person.
- Leave a human pace between invites (tens of seconds, varied).
- Send without a note unless the person says otherwise.
- If LinkedIn asks for the member's email to connect, skip them. Never guess an email. Common on very senior profiles.
- Where Connect is: in the profile header for many 2nd-degree members; under the "More" (…) menu when the header shows Follow. Search result pages often have no Connect button: open the profile.
- Read the About section before inviting. Skip anyone who asks not to get requests from strangers, and anyone whose role does not fit (a recruiter for a different field).
- If Connect does nothing, reload the profile once and try again. Element references in the sticky top bar can point at the wrong link: zoom and click by place on screen, and close any tab that opens by mistake.
- The invite dialog may not appear in the accessibility tree. Click "Send without a note" by its place on screen, after zooming to check it, then confirm the "Invitation sent" toast or the "Pending" button.

## X

Never follow. If the person's DMs are open, type the draft into the DM box and leave it unsent. If closed, skip them.

## Drafts and tracking

- `outreach/connections.csv` in the workspace: one row per person (company, role applied, name, title, why them, profile links, public email if published, source, invited date, accepted, draft placed, sent by the person).
- `outreach/connections.md`: per company, who they are and the drafts. First messages build rapport, peer to peer: glad to be connected, a line that shows real attention (a launch they shared, their work, from their recent activity checked at the moment they accept), and "keep in touch". Short and professional. No pitch, no questions they owe an answer to, nothing pushy: they have a life outside work. Key people may get one light line that the person applied. Follow up only after they reply. Build it from the person's own phrases in their voice file; run the voice check.
- LinkedIn only allows messages to accepted connections. Keep drafts in the file until then; when someone accepts, put the draft in the message box unsent.
- The person sends every message. Write the number of unsent drafts to the reminder's count file so the Mac reminder can nudge them.

## Checking for acceptances

LinkedIn lets you message only people who accepted. So the drafts wait until they do, then go into a message window unsent.

- **How:** a recurring check inside a Claude session (`CronCreate`, every 5 hours, cron `17 */5 * * *`), driving the person's signed-in browser. A background script cannot do it: LinkedIn has no API for this, and signing in from a script breaks its terms and risks the account.
- **Limits:** the check lives only as long as the session (it ends when Claude Code closes, and recurring jobs expire after 7 days). At the start of each session, if `connections.csv` has people invited but not accepted, schedule it again.
- **Each run:** read the Sent invitations page; open the profile of anyone who left it (1st degree = accepted); add one real line from their activity to the draft; run the voice check; type it into a message window and leave it unsent; update `connections.csv`, the drafts file and the `drafts-pending` count; notify. Never Follow, Withdraw, InMail or send.
- **Email as a trigger (not set up yet):** LinkedIn can email "accepted your invitation". If the person points them at the watched inbox, `inbox-watch.py` could flag acceptances even when no session is open.
