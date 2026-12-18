#!/usr/bin/env python3
"""Checks for how inbox-watch.py saves an email's text: python3 mail_text_test.py

Every saved
email had been squeezed onto one line. These check the text keeps its paragraphs, lists and links, and that --resave
rewrites old files safely. Every fixture is synthetic. No network, no mailbox; files only in a temporary folder.
"""
import email, importlib.util, io, os, sys, tempfile, unittest
from contextlib import redirect_stdout
from email.message import EmailMessage

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
spec = importlib.util.spec_from_file_location("inbox_watch", os.path.join(HERE, "inbox-watch.py"))
W = importlib.util.module_from_spec(spec)
spec.loader.exec_module(W)

PLAIN = ("Hi the person,\r\n\r\nGood news: you're moving forward for *Product Designer*.\r\n\r\n*Role details*\r\n"
         "- Role: Product Designer\r\n- Hybrid\r\n\r\nHere's what to expect:\r\n1. *Video interview*: 4 questions.\r\n"
         "2. *Numerical test*: about 10 minutes.\r\n\r\nStart your interview <https://example.com/l/abc>\r\n\r\n\r\n\r\n"
         "Warmly,​‌\r\nSam   \r\n")
HTML = ("<html><head><style>p{color:red}</style><title>x</title></head><body><div style='display:none'>preview‌‌</div>"
        "<p>Hi the person,</p><p>Thanks for applying.<br>We'd like to talk.</p><ul><li>One</li><li>Two</li></ul>"
        "<ol><li>First</li><li>Second</li></ol><p><a href='https://jobs.example.com/x?t=1'>Book a time</a> or "
        "<a href='https://example.com/a'>https://example.com/a</a> or <a href='mailto:a@b.c'>write</a>.</p>"
        "<table><tr><td>Left</td><td>Right</td></tr></table><script>var a=1</script><p>Best,<br>Sam</p></body></html>")


def read(p):
    with open(p) as f:
        return f.read()


def mail(plain=None, html=None, subject="Your interview", sender="Sam <sam@example.com>"):
    m = EmailMessage()
    m["From"], m["To"], m["Subject"] = sender, "you@example.com", subject
    if plain is not None:
        m.set_content(plain)
    if html is not None:
        if plain is None:
            m.set_content(html, subtype="html")
        else:
            m.add_alternative(html, subtype="html")
    return email.message_from_bytes(m.as_bytes())


class ReadableText(unittest.TestCase):
    def test_plain_keeps_its_shape(self):
        t = W.readable_text(mail(PLAIN))
        self.assertIn("Hi the person,\n\nGood news", t)
        self.assertIn("*Role details*\n- Role: Product Designer\n- Hybrid", t)
        self.assertIn("1. *Video interview*: 4 questions.\n2. *Numerical test*", t)
        self.assertIn("<https://example.com/l/abc>\n\nWarmly,\nSam", t)
        self.assertNotIn("\r", t)
        self.assertNotIn("\n\n\n", t)
        self.assertNotIn("​", t)
        self.assertFalse(t.endswith(" "))

    def test_html_keeps_paragraphs_lists_and_links(self):
        t = W.readable_text(mail(html=HTML))
        self.assertTrue(t.startswith("preview\n\nHi the person,\n\nThanks for applying.\nWe'd like to talk."), t)
        self.assertIn("- One\n- Two", t)
        self.assertIn("1. First\n2. Second", t)
        self.assertIn("Book a time <https://jobs.example.com/x?t=1> or https://example.com/a or write.", t)
        self.assertIn("Left Right", t)
        self.assertIn("Best,\nSam", t)
        for junk in ("color:red", "var a", "<title>", "mailto:"):
            self.assertNotIn(junk, t)

    def test_stub_plain_part_loses_to_full_html(self):
        t = W.readable_text(mail("View this email in your browser.", HTML))
        self.assertIn("Thanks for applying.", t)

    def test_plain_part_drawn_as_tables_loses_to_html(self):
        boxy = "+------+\n| +--+ |\n| | Hello the person! This is a | |\n| confirmation | | |\n+------+\n\n+------+\n| | submitted | |\n+------+"
        t = W.readable_text(mail(boxy * 3, HTML))
        self.assertIn("Thanks for applying.", t)
        self.assertNotIn("+--", t)

    def test_plain_part_wins_when_it_has_the_text(self):
        t = W.readable_text(mail(PLAIN, HTML))
        self.assertIn("*Role details*", t)
        self.assertNotIn("Book a time", t)

    def test_style_rules_in_plain_text_are_dropped(self):
        t = W.readable_text(mail(".btn { color: #fff; }\nHi the person,\n\nThanks for applying."))
        self.assertNotIn("color", t)
        self.assertIn("Hi the person,\n\nThanks for applying.", t)

    def test_link_rule_takes_brackets_too(self):
        self.assertEqual(W.LINK.sub("[link removed]", "Start <https://x.io/a?b=1> or www.x.io/b now"),
                         "Start [link removed] or [link removed] now")


class FakeConn:
    def __init__(self, messages):
        self.messages, self.selected, self.fetched = messages, None, []

    def select(self, name, readonly=False):
        assert readonly, "resave must open folders read only"
        self.selected = name
        return "OK", [b"1"]

    def uid(self, cmd, uid, what):
        assert cmd == "fetch" and what == "(BODY.PEEK[])", "resave must leave mail unread"
        self.fetched.append(uid)
        raw = self.messages.get((self.selected, int(uid)))
        return ("OK", [(b"1 (BODY[] {1}", raw)]) if raw else ("OK", [None])


HEAD = ("From: Sam <sam@example.com>\nSubject: Your interview\nDate: Sun, 8 Nov 2026 18:48:53 -0500\nFolder: INBOX\n"
        "Trust: {trust}\nAuthentication-Results: x; dkim=pass\nReturn-Path: <sam@example.com>\n\n")


class Resave(unittest.TestCase):
    def setUp(self):
        self.dir = tempfile.mkdtemp()
        os.makedirs(os.path.join(self.dir, "mail", "2026-11-09"))

    def put(self, name, trust="looks legitimate", body="Hi the person, Good news: you're moving forward."):
        p = os.path.join(self.dir, "mail", "2026-11-09", name)
        with open(p, "w") as f:
            f.write(HEAD.format(trust=trust) + body + "\n")
        return p

    def run_resave(self, conn, dry=False):
        out = io.StringIO()
        with redirect_stdout(out):
            W.resave(conn, self.dir, dry)
        return out.getvalue()

    def test_rewrites_text_keeps_headers_and_a_copy(self):
        p = self.put("inbox-7.txt")
        before = read(p)
        out = self.run_resave(FakeConn({("INBOX", 7): mail(PLAIN).as_bytes()}))
        after = read(p)
        self.assertTrue(after.startswith(HEAD.format(trust="looks legitimate")))
        self.assertIn("Hi the person,\n\nGood news", after)
        self.assertIn("<https://example.com/l/abc>", after)
        self.assertEqual(read(os.path.join(self.dir, "mail-before-resave", "2026-11-09", "inbox-7.txt")), before)
        self.assertIn("1 rewritten", out)
        # a second run finds nothing to do and keeps the first copy
        self.assertIn("0 rewritten, 1 already readable", self.run_resave(FakeConn({("INBOX", 7): mail(PLAIN).as_bytes()})))
        self.assertEqual(read(os.path.join(self.dir, "mail-before-resave", "2026-11-09", "inbox-7.txt")), before)

    def test_failed_sender_check_keeps_links_out(self):
        p = self.put("inbox-8.txt", trust="unsure: check before acting")
        self.run_resave(FakeConn({("INBOX", 8): mail(PLAIN).as_bytes()}))
        after = read(p)
        self.assertNotIn("https://", after)
        self.assertIn("Start your interview [link removed]", after)

    def test_another_message_under_the_uid_is_left_alone(self):
        p = self.put("inbox-9.txt")
        before = read(p)
        out = self.run_resave(FakeConn({("INBOX", 9): mail(PLAIN, subject="Something else").as_bytes()}))
        self.assertEqual(read(p), before)
        self.assertIn("another message now", out)
        out = self.run_resave(FakeConn({("INBOX", 9): mail(PLAIN, sender="Eve <eve@evil.example>").as_bytes()}))
        self.assertEqual(read(p), before)

    def test_folded_subject_is_matched_and_put_on_one_line(self):
        p = os.path.join(self.dir, "mail", "2026-11-09", "inbox-11.txt")
        with open(p, "w") as f:
            f.write(HEAD.format(trust="looks legitimate").replace("Subject: Your interview", "Subject: Your interview\r\n for the Senior Designer role")
                    + "Hi the person, Good news.\n")
        long = "Your interview for the Senior Designer role"
        self.assertIn("1 rewritten", self.run_resave(FakeConn({("INBOX", 11): mail(PLAIN, subject=long).as_bytes()})))
        after = read(p)
        self.assertIn(f"\nSubject: {long}\nDate: ", after)
        self.assertNotIn("\r", after)

    def test_gone_from_server_and_dry_run_write_nothing(self):
        p = self.put("inbox-10.txt")
        before = read(p)
        self.assertIn("no longer on the server", self.run_resave(FakeConn({})))
        self.assertIn("(dry run: nothing written)", self.run_resave(FakeConn({("INBOX", 10): mail(PLAIN).as_bytes()}), dry=True))
        self.assertEqual(read(p), before)
        self.assertFalse(os.path.exists(os.path.join(self.dir, "mail-before-resave")))


if __name__ == "__main__":
    unittest.main(verbosity=1)
