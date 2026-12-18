# Replies and follow-ups

Two jobs: notice when a company writes back, and follow up when it doesn't. Neither ever sends anything on its own. Every reply or follow-up is drafted, shown, approved and sent by the rules in `sending.md`.

## Watching the inbox

`scripts/inbox-watch.py` signs in to the person's mailbox over IMAP, reads new messages without marking them read, and keeps the ones about applications. Those are messages whose sender or text names a company in `tracker.csv`, that come from an applicant tracking system (Ashby, Greenhouse, Lever, Workday and others), or whose subject reads like a hiring email. Each match goes into `<workspace>/inbox/<date>.md`: sender, subject, date, Message-ID, an excerpt, and a guess at the kind (received, rejection, unsure, unclear, interview, assessment, offer, linkedin-hiring, linkedin-message, other). Anything other than a plain receipt or a plain LinkedIn message raises a macOS notification. It keeps no full mail bodies and never writes to the mailbox. Mail that names no company on file yet is put aside (sender and subject only, four days, in `state.json`) and read again as soon as the tracker gains the company, so a receipt or request that arrives minutes after an application is not lost. A message that came back undelivered is logged as `BOUNCED`, with the address. A delay notice ("will retry") is not a bounce. An email that names a next step is logged even when it also holds a code: an access code for an assessment is not a verification code. A no from a sender that did not check out is announced as "needs reading", never as a no.

It reads the spam folders too, and checks every hiring email for whether it really comes from the company (`mail-trust.md`). Each log entry says which folder it was in and gives a `Trust:` verdict; a fake is logged as `SUSPECTED-FRAUD`, never under the company's name, and a code is never saved from spam. Never open links in these messages.

A notification only says "next stage" when the email earns it (`mail-trust.md`, "What a notification can claim").

### Setting it up for a person

1. `inbox/config.json` in the workspace: `host`, `port` (993), `user` (the address), `keychain_service`, `notify`. Keep `inbox/*` out of git except the config.
2. **The person adds their mailbox password to the Keychain themselves.** Never ask for it, type it or see it. In their own Terminal:

   ```sh
   security add-generic-password -a <address> -s <keychain_service> -T /usr/bin/security -w
   ```

   It prompts for the password twice. If the mail provider offers app passwords, use one.
3. Test: `python3 ~/.claude/skills/job-applications/scripts/inbox-watch.py --workspace <folder> --test`. It signs in, counts messages and writes nothing.
4. Schedule it with a LaunchAgent (template in the workspace's `setup/` folder): copy it to `~/Library/LaunchAgents/`, then `launchctl load ~/Library/LaunchAgents/<label>.plist`. It runs every 5 minutes (so a verification code reaches the person quickly) and at login. Log: `~/Library/Logs/job-inbox.log`. To stop: `launchctl unload` the same file. Installing it is a standing change on the person's Mac, so do it only after they agree.
5. If the workspace is on an external drive, macOS does not let a background job read it. Pass `--data-dir` with a folder in the home directory (for example `~/Library/Application Support/Grind/inbox`) and keep `config.json` there. The watcher caches the tracker's company names in that folder whenever it can read the workspace, and uses the cache when it can't.

## Verification codes

Some forms email a code after submit "to confirm you're a human". That check is the person's to complete: never type the code into a form for them, and never request fresh codes on a timer. The watcher saves each code to `inbox/codes.json` (company, code, time received, status) and shows a notification. Keep that application's tab open until they have pasted it. Then capture the confirmation, mark the code used, and close the tab. Record in the workspace's `platforms.md` which platforms ask and how long codes last, and plan code-asking submits for times the person is at their desk.

The watcher keeps each code's status true: "used" once a reply from that company (a receipt or anything later) arrives after the code, or the application is logged as sent after it (`outcomes.csv` applied_at; some companies send no receipt), with the proof in `evidence`; "expired" after 48 hours with neither. Codes saved before the tracker had the row are matched by the email's subject ("Security code for your application to Keyly"). `inbox-watch.py --settle-codes --workspace <folder>` re-checks every saved code and prints company, time and status, never the code.

## When a reply comes in

At the start of every session, and when the person says "check my inbox":

1. Read the newest `inbox/*.md` entries with `Status: new`. Read the `Trust:` line first: act only on "looks legitimate"; show "unsure" ones to the person with the reasons; never act on `SUSPECTED-FRAUD`. For a real one found in spam, tell the person to mark it Not spam.
2. For each one: update the tracker row (status, last update, a note), and add a dated line to the role's `notes.md`.
3. Decide what it needs:
   - **Received:** nothing. Note it.
   - **Rejection:** note it. Offer one short thank-you only if a person (not a system) wrote, and keep the door open.
   - **Interview or scheduling:** draft the reply with times from the person's booking page or the slots they give. Never accept a time on their behalf without asking.
   - **Assessment:** note the deadline in the tracker. Check the skip list (an unpaid test before any conversation is a skip for some people).
   - **Offer:** tell the person straight away. Draft nothing about pay.
4. Draft replies in the person's voice (`writing.md`, their own words first). Replies go in the same thread (`sending.md`).
5. Mark the entry `Status: handled` with the date.

## Following up when there is no reply

Persistent, not pushy. `scripts/review.mjs` lists what is due each day from the workspace's `profile/outcomes.csv`.

- **No reply, named contact:** three steps in the same thread. First 7 to 10 working days after sending (for example: "Did you get a chance to look through the links?"). Second a week later, a nudge with a date. Third a week after that, closing the loop politely (for example: "I take it that you no longer want to proceed with this."). Investors and clients: the same, ten days apart.
- **No reply, no contact** (a form with a no-reply address): no email. Draft a short LinkedIn note to the hiring manager for the person to send themselves.
- **Rejected without a reason:** if a person wrote or the address takes replies, send one short thank-you that asks for a line or two of feedback. If none comes, one gentle reminder ten days later. Then stop and log "no reason given". Many companies don't give feedback for legal reasons, and asking more than twice can mark the person in the company's tracking system for every future role there.
- **Rejected with a reason:** a short thank-you, no argument. Log the reason in their words.
- Never more than three follow-ups, never after an interview invitation (answer that instead), and never a second message to someone who asked not to be contacted.
- Log every follow-up in `outcomes.csv` (`followups`, `followup_last`, `feedback_asks`, `feedback_last`).

Every follow-up is an email send: it follows `sending.md` and the workspace's approval rules.
