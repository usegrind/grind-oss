# Sending and replying by email

Most of these rules come from real sends that went slightly wrong. Follow all of them for every message, including short replies.

## Before anything is typed into a mail client

1. Show the user the exact draft in chat: subject, To, CC, BCC, body, and what will be attached.
2. Ask the choices that are theirs: Reply or Reply all, who to copy, which attachment. Recommend one and say why.
3. Wait for a clear yes. A yes to the text and recipients is the approval to send. Anything you change afterwards, even a word, needs a new yes.

## Replying to an existing thread

- Open the newest message in the thread and use its Reply or Reply all button. Never write a new email for a reply, even with the same subject.
- Check the compose header before typing: subject starts with "Re:" and is unchanged, the "Replying to" line names the right message, To and CC are what the user approved.
- Do not add a new person to a thread that carries earlier messages. They would see the whole quoted history. If someone new needs to know, offer a separate fresh email, or ask the existing recipients to contact them.
- After sending, prove the reply sits in the thread. Open the sent message's raw source (often a `</>` or "Show original" button) and check that `In-Reply-To` equals the `Message-ID` of the message you replied to, and that `References` carries the earlier IDs. Tell the user what you found.
- Some webmail clients do not group conversations, and sent replies live only in Sent. A reply can look like a new email in the list and still be correctly threaded. Explain that with the header evidence, not with reassurance.

## Signature and sign-off

- Check whether the client inserts a signature in the compose box. If it already has the sign-off ("Best regards", name, logo), do not type another one. If the person's voice file has a set sign-off ("Thanks for your time." then name), use it and remove the client's duplicate only if the user agrees.

## Attachments

- Before pressing Send, look at the attachment area and list what is there.
- Webmail often counts inline images as attachments: the person's signature logo and images inside the quoted thread (the other side's logo, for example). Tell the user before sending that these will show as attachments, and that they are not files you added.
- For an intended attachment (a CV), check the file name shown is the tailored version for this role, and open or preview it once if the client allows.
- If an attachment shows up that you did not expect after sending, say so straight away with what it was, and check it rather than guess.

## Other people's details

- Put a third party's contact details (a referral's phone, email or links) in a message only when the user supplied them, and confirm the third party is happy to be shared if that is not already clear.
- Never copy a third party on a thread to save a step (see above).

## After sending

1. Open Sent and confirm the message is there, with the time and recipients.
2. Run the thread check above for replies.
3. Update the tracker row and the role's `notes.md` with the date, who it went to and what was attached.
4. Report it in two or three lines: what was sent, to whom, when, attachments, thread status. Close the browser tabs you opened.

## Choosing the tool

- If the account is connected through a mail API or tool (for example a Gmail connector), prefer creating a draft there, then let the user or an approved send step send it. It leaves less to chance than clicking in a browser.
- Otherwise use the browser (load the `chrome-browser` skill first). Work in a new tab and close it when done.

## Client notes

### Namecheap Private Email (webmail)

- Webmail lives at `https://privateemail.com/spm/mail/`. The marketing site `privateemail.com` and `mail.privateemail.com` both lead there when signed in.
- Search with the box at the top, then open the message. The message body sits in a frame that page-text tools often cannot read, so read it from screenshots, or from the source view (the `</>` button in the message toolbar), which also shows the headers.
- The message toolbar has Reply, Reply all and Forward icons on the left; Reply all opens the compose box inline with From, To, Cc, Bcc and the subject filled in, and the person's signature already inserted.
- Typed text with blank lines between paragraphs keeps its paragraphs in the compose box.
- Send is the blue button at the bottom right of the compose box. Discard sits next to it, so look before clicking.
- There is no conversation view. Each message is its own row, and sent replies appear only in Sent.
- Inline images (signature logo, logos in the quoted thread) appear as attachments on the sent message.
