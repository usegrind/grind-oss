#!/usr/bin/env python3
"""Checks for auto-intake.py: python3 auto_intake_test.py

What is logged on its own, what becomes a card on the board, and what is left alone (rejections sat in a
log, "not logged, for the person to confirm"). Everything is made up and written to a temporary folder;
intake.mjs and the board's add-question.mjs are stood in for.
"""
import contextlib, csv, importlib.util, io, json, os, sys, tempfile, unittest
from datetime import datetime, timedelta, timezone
from types import SimpleNamespace

os.environ["GRIND_NO_SECOND_READ"] = "1"   # no model is started
os.environ.pop("GRIND_BOARD", None)
HERE = os.path.dirname(os.path.abspath(__file__))
spec = importlib.util.spec_from_file_location("auto_intake", os.path.join(HERE, "auto-intake.py"))
A = importlib.util.module_from_spec(spec)
spec.loader.exec_module(A)

FIELDS = ["id", "kind", "company", "role", "date_sent", "applied_at", "outcome", "replied_at", "hours_to_reply"]
DAY = (datetime.now(timezone.utc) - timedelta(days=20)).strftime("%Y-%m-%d")      # older than the 14 days it used to look back
SENT = (datetime.now(timezone.utc) - timedelta(days=24)).strftime("%Y-%m-%d")
LEGIT = "looks legitimate: sender verified: really sent from acme.example (DMARC pass)"
UNSURE = "unsure: check before acting: names Acme but was not sent by Acme or a hiring system (mailer.example)"
FRAUD = "likely fraud: lookalike domain: acmejobs.example imitates Acme"
NO = "After careful consideration, we have decided to move forward with other candidates."
CARD = f"rejection-real-acme-{DAY.lower()}t1000"
PASS = "asp-relay.example; dkim=pass header.d=mailer.example; dmarc=pass header.from=mailer.example"


def row(id_, role="Senior Product Designer", company="Acme", outcome="applied", **kw):
    return {**dict.fromkeys(FIELDS, ""), "id": id_, "kind": "job", "company": company, "role": role, "date_sent": SENT, "outcome": outcome, **kw}


class Run(unittest.TestCase):
    def go(self, rows, body, asked=(), answers=None, **mail):
        """One email through main(). Returns (ids logged, card ids asked, what it printed, the entry afterwards)."""
        return self.many(rows, [{"body": body, **mail}], asked, answers)

    def many(self, rows, mails, asked=(), answers=None, times=1):
        """Several emails through main(), `times` times. intake.mjs is stood in for by one that records the outcome."""
        with tempfile.TemporaryDirectory() as d:
            ws, inbox, board = (os.path.join(d, x) for x in ("ws", "inbox", "answer-board"))
            for x in (os.path.join(ws, "profile"), os.path.join(inbox, "mail"), board):
                os.makedirs(x)
            path = os.path.join(ws, "profile", "outcomes.csv")

            def save(rs):
                with open(path, "w", newline="") as f:
                    w = csv.DictWriter(f, FIELDS); w.writeheader(); w.writerows(rs)

            save(rows)
            with open(os.path.join(ws, "tracker.csv"), "w", newline="") as f:
                csv.writer(f).writerows([["Company", "Role", "Status", "Last update", "Notes"]] + [[r["company"], r["role"], "applied", "", ""] for r in rows])
            json.dump({"questions": [{"id": x} for x in asked]}, open(os.path.join(board, "questions.json"), "w"))
            json.dump({"answers": answers or {}}, open(os.path.join(board, "answers.json"), "w"))
            day, log = os.path.join(inbox, f"{DAY}.md"), ""
            for n, m in enumerate(mails, 1):
                m = {"subject": "Your application", "trust": LEGIT, "company": "Acme", "read": "not yet (read the full text)", "status": "new", "auth": PASS,
                     "frm": "Acme <no-reply@mailer.example>", "clock": "10:00", "id": f"<{n}@mailer.example>", **m}
                open(os.path.join(inbox, "mail", f"{n}.txt"), "w").write(f"From: {m['frm']}\nSubject: {m['subject']}\nTrust: {m['trust'].split(':')[0]}\nAuthentication-Results: {m['auth']}\n\n{m['body']}\n")
                log += (f"\n## REJECTION: {m['subject']}\n\n- From: {m['frm']}\n- Date: {DAY} {m['clock']} UTC\n- Company in tracker: {m['company']}\n"
                        f"- Folder: INBOX\n- Trust: {m['trust']}\n- Message-ID: {m['id']}\n- Full text: mail/{n}.txt\n- Read by Claude: {m['read']}\n- Status: {m['status']}\n\n> x\n")
            open(day, "w").write(log)
            logged, cards = [], []

            def run(cmd, **kw):
                if any("\x00" in str(x) for x in cmd):
                    raise ValueError("embedded null byte")   # as subprocess does
                if cmd[1].endswith("intake.mjs"):
                    logged.append(cmd[2])
                    rs = list(csv.DictReader(open(path, newline="")))
                    for r in rs:
                        if r["id"] == cmd[2]:
                            r.update(outcome="rejected", replied_at=cmd[cmd.index("--rejected") + 1])
                    save(rs)
                if cmd[1].endswith("add-question.mjs"):
                    cards.append(cmd[cmd.index("--id") + 1]); self.card = cmd
                    qs = json.load(open(os.path.join(board, "questions.json")))
                    json.dump({"questions": qs["questions"] + [{"id": cards[-1]}]}, open(os.path.join(board, "questions.json"), "w"))
                return SimpleNamespace(returncode=0, stdout="", stderr="")

            keep = A.subprocess, A.watch.notify, A.os.path.exists, sys.argv
            real = os.path.exists
            A.subprocess, A.watch.notify = SimpleNamespace(run=run), lambda *a, **k: None
            os.path.exists = lambda p: True if str(p).endswith("add-question.mjs") else real(p)
            sys.argv = ["auto-intake.py", "--workspace", ws, "--inbox", inbox]
            out = io.StringIO()
            try:
                with contextlib.redirect_stdout(out), contextlib.redirect_stderr(out):
                    for _ in range(times):
                        A.main()
            finally:
                A.subprocess, A.watch.notify, os.path.exists, sys.argv = keep
            return logged, cards, out.getvalue(), open(day).read()

    def test_logs_a_clear_no_for_an_applied_row(self):
        logged, cards, _, after = self.go([row("acme")], NO)
        self.assertEqual((logged, cards), (["acme"], []))
        self.assertIn("- Status: logged", after)

    def test_a_note_that_it_was_not_logged_does_not_hide_it(self):
        note = "rejection text, but the sender is not verified. Not logged. Shown to the person."
        logged, cards, _, _ = self.go([row("acme")], NO, read=note, status="shown to the person")
        self.assertEqual((logged, cards), ([], [CARD]))
        logged, _, _, after = self.go([row("acme")], NO, read=note, status="shown to the person", answers={CARD: {"value": A.CARD_YES}})
        self.assertEqual(logged, ["acme"])
        self.assertIn(note, after)   # the run's own words are kept

    def test_a_run_that_read_something_else_is_believed(self):
        self.assertEqual(self.go([row("acme")], NO, read='received: "Thanks for applying"')[:2], ([], []))

    def test_unknown_sender_becomes_one_card(self):
        logged, cards, _, _ = self.go([row("acme")], NO, trust=UNSURE)
        self.assertEqual((logged, cards), ([], [CARD]))
        self.assertIn("Senior Product Designer", self.card[self.card.index("--text") + 1])
        self.assertEqual(self.go([row("acme")], NO, trust=UNSURE, asked=cards)[:2], ([], []))

    def test_a_suspected_fake_becomes_a_card_and_is_never_logged_alone(self):
        for trust, auth in ((FRAUD, PASS), (FRAUD, "asp-relay.example; dkim=none; dmarc=fail")):
            logged, cards, _, _ = self.go([row("acme")], NO + " This was for the Senior Product Designer role.", trust=trust, company="no match (claims to be Acme)", auth=auth)
            self.assertEqual((logged, len(cards)), ([], 1))

    def test_a_confirmed_address_is_not_yet_the_company(self):
        body = "Thank you for applying for the Senior Product Designer role. " + NO
        for trust in (UNSURE, "real sender, no application named: sender verified"):
            logged, cards, _, _ = self.go([row("acme")], body, trust=trust)
            self.assertEqual((logged, cards), ([], [CARD]), trust)

    def test_his_answer_settles_it(self):
        cid = CARD
        self.assertEqual(self.go([row("acme")], NO, trust=FRAUD, company="no match (claims to be Acme)", asked=[cid], answers={cid: {"value": A.CARD_YES}})[0], ["acme"])
        self.assertEqual(self.go([row("acme")], NO, trust=UNSURE, asked=[cid], answers={cid: {"value": A.CARD_NO}})[:2], ([], []))

    def test_two_open_roles(self):
        rows = [row("a"), row("b", role="Design Systems Lead")]
        self.assertEqual(self.go(rows, NO)[:2], ([], []))   # names neither: a person reads it
        self.assertEqual(self.go(rows, "Thank you for applying for the Design Systems Lead position. " + NO)[0], ["b"])

    def test_another_role_in_the_same_group(self):
        # One group of companies writes for several: an email about another company's role must not close this one.
        self.assertEqual(self.go([row("acme")], "Thank you for your interest in the Experience Lead position. " + NO)[:2], ([], []))

    def test_a_title_named_without_the_word_role(self):
        for s in ("Thank you for applying to Brand Designer. ", "Thank you for applying to Brand Designer at Acme. ", "Your application for Visual Designer, Growth was read with care. "):
            self.assertEqual(self.go([row("acme")], s + NO)[0], [], s)
        for s in ("Thank you for applying to Acme. ", "Thank you for applying to Senior Product Designer. ", "Thank you for your application for Product Designer. ", "Thank you for applying to join us. "):
            self.assertEqual(self.go([row("acme")], s + NO)[0], ["acme"], s)

    def test_one_title_inside_another(self):
        said = "Thank you for applying for the Senior Product Designer role. " + NO
        for other, more in (("Senior Product Designer, Growth", " We wish you success and growth in your career."),
                            ("Senior Product Designer, Platform", " You can see your application on our hiring platform."),
                            ("Lead Product Designer", "\n\nKind regards,\nAna Cole\nDesign Lead"),
                            ("Product Designer, Trust", " We trust you understand."),
                            ("Senior Product Designer, Design Systems", "\n\nBest regards,\nAna Cole\nHead of Design"),
                            ("Head of Design", "\n\nBest regards,\nAna Cole\nHead of Design")):
            rows = [row("short"), row("long", role=other)]
            # "Senior Product Designer" can be a company's short way of writing "Senior Product Designer, Growth": left.
            # A signature that names another application's title leaves it too.
            short = [] if other.startswith("Senior Product Designer") or other in more else ["short"]
            self.assertEqual(self.go(rows, said + more)[0], short, other)
            rows[0]["outcome"] = "rejected"; rows[0]["replied_at"] = f"{DAY}T08:00Z"
            self.assertEqual(self.go(rows, said + more)[0], [], other)   # the role it names is settled: the other stays open
            rows[0].update(outcome="applied", replied_at="")
            self.assertEqual(self.go(rows, f"Thank you for applying for the {other} role. " + NO + more)[0], ["long"], other)

    def test_a_longer_title_wins_over_its_short_form(self):
        for short, full in (("Senior UX Designer", "Senior UX Designer, AI"), ("Product Designer", "Product Designer (Berlin)"), ("Senior Product Designer", "Senior Product Designer - Core platform")):
            rows = [row("short", role=short), row("long", role=full)]
            for subject, body in ((f"{full} at Acme", f"Thank you for applying to the {short} role. "), (f"Your application for {full}", f"Thank you for applying to the {short} role. "),
                                  (f"Acme | {full}", f"Thank you for your interest in our {short} position. "), ("Your application", f"Role: {full}\n\nThank you for applying to the {short} role. "),
                                  (f"{full} at Acme", "Thank you for your interest. ")):
                self.assertEqual(self.go(rows, body + NO, subject=subject)[0], ["long"], (subject, body))
            for outcome in ("applied", "rejected"):   # only the short form: either could be meant, also when one is settled
                rows[0].update(outcome=outcome, replied_at=f"{DAY}T08:00Z" if outcome == "rejected" else "")
                self.assertEqual(self.go(rows, f"Thank you for applying to the {short} role. " + NO)[0], [], short)

    def test_three_places_one_title(self):
        rows = [row("a", role="Product Designer"), row("b", role="Product Designer (Berlin)"), row("c", role="Product Designer (Lisbon)")]
        self.assertEqual(self.go(rows, "Thank you for your interest in the Product Designer role at Acme. " + NO)[0], [])
        self.assertEqual(self.go(rows, "Thank you for your interest in the Product Designer (Lisbon) role at Acme. " + NO)[0], ["c"])
        self.assertEqual(self.go(rows, "Thank you for your interest. " + NO, subject="Product Designer (Madrid) at Acme")[0], [])

    def test_another_opening_is_not_the_one_applied_for(self):
        rows = [row("a", role="Brand Designer"), row("b", role="Senior Product Designer")]
        for more in (" You may be interested in our Senior Product Designer role.", " We are also hiring for the Senior Product Designer role.", " Feel free to apply for Senior Product Designer."):
            self.assertEqual(self.go(rows, "Thank you for your application. " + NO + more, subject="Brand Designer at Acme")[0], [], more)
            self.assertEqual(self.go(rows[:1], "Thank you for your application. " + NO + more, subject="Brand Designer at Acme")[0], ["a"], more)
            self.assertEqual(self.go(rows, "Thank you for your application. " + NO + more)[0], [], more)
        self.assertEqual(self.go(rows, "Thank you for applying to the Brand Designer role. " + NO + " Your application for the Senior Product Designer role is still under review.")[0], [])
        self.assertEqual(self.go([row("a", role="Brand Designer")], "Thank you. " + NO, subject="UX Researcher at Acme")[0], [])

    def test_the_role_in_the_sentence_that_says_no(self):
        a, b = row("a", role="Brand Designer"), row("b", role="Senior Product Designer")
        says_no = ("Unfortunately the {} role has been filled.", "The {} position has now been filled.", "Unfortunately your {} application was not successful.", "We won't be moving forward with your {} application.",
                   "Unfortunately you were not selected for {}.", "{}: unfortunately you were not selected.", "We have filled the {} role, so we will not be moving forward with your application.", "Your application for the {} role was unsuccessful.")
        goes_on = ("Your application for the Senior Product Designer role is with Ada, who will write to you next week.", "You remain in the process for the Senior Product Designer position.", "Ada will contact you about the Senior Product Designer role.",
                   "We have passed your CV to the hiring manager for the Senior Product Designer role.", "This does not affect your application for the Senior Product Designer role.")
        for no in says_no:
            for on in goes_on:
                for body in (no.format("Brand Designer") + " " + on, on + " " + no.format("Brand Designer")):
                    self.assertEqual(self.go([a, b], body, subject="Your applications to Acme")[:2], ([], []), body)
                    self.assertEqual(self.go([b], body, subject="Your applications to Acme")[:2], ([], []), body)   # the other one was never on file
            self.assertEqual(self.go([a, b], no.format("Brand Designer"), subject="Your application to Acme")[0], ["a"], no)
            self.assertEqual(self.go([b], no.format("UX Researcher"), subject="Your application to Acme")[0], [], no)
            self.assertEqual(self.go([b], no.format("Senior Product Designer"), subject="Your application to Acme")[0], ["b"], no)

    def test_company_news_about_a_role_is_not_a_no_to_him(self):
        for role in ("VP Design", "Design Lead", "Head of Product"):
            for s in ("A lot has happened this month. We recently filled the role of {}. More next month.", "The {} role has been filled, so we can now turn to yours. Ada will write to you on Monday.", "Now that the {} position has been filled, your application is next."):
                self.assertEqual(self.go([row("a")], s.format(role), subject="Acme in November")[:2], ([], []), s.format(role))

    def test_another_level_is_another_role(self):
        for mine, theirs in (("Product Designer", "Staff Product Designer"), ("Product Designer", "Lead Product Designer"), ("Senior Product Designer", "Associate Product Designer"), ("Lead Product Designer", "Product Lead")):
            rows = [row("a", role=mine), row("b", role="Design Engineer")]
            self.assertEqual(self.go(rows, f"Thank you for applying to the {theirs} role. " + NO)[0], [], theirs)

    def test_a_persons_title_is_not_a_role_he_applied_for(self):
        rows = [row("a", role="Design Lead"), row("b")]
        for subject, body in (("Your application", "In my role as Design Lead at Acme I read every application myself. "), ("Your application", "Ada, who holds the position of Design Lead, has read your portfolio. "), ("An update from Ana Cole, Design Lead", ""),
                              ("Your chat with Ana Cole, Design Lead", "Thank you for your time. "), ("Interview with our Design Lead", "Thank you for your time. "), ("Ana Cole, Design Lead at Acme", ""), ("Your application", "Thank you for speaking to the Design Lead about the role. ")):
            self.assertEqual(self.go(rows, body + NO, subject=subject)[0], [], (subject, body))

    def test_a_title_that_only_stands_in_a_signature(self):
        rows = [row("a", role="Head of Design"), row("b", role="Design Systems Lead")]
        for s in ("\n\nBest regards,\nAna Cole\nHead of Design", " Our Head of Design read your portfolio.", "\n\nAll the best,\nAna Cole, Head of Design", "\n\nTake care,\nAna Cole\nHead of Design, Acme",
                  "\n\nAna Cole\nHead of Design", "\n\nAna | Head of Design | Acme", " I'm Ana, Head of Design at Acme.", " We hired a Head of Design last week.", " Other open roles at Acme:\n- Head of Design\n- Data Analyst"):
            self.assertEqual(self.go(rows, NO + s)[0], [], s)
        self.assertEqual(self.go(rows, NO, subject="Message from Ana Cole, Head of Design")[0], [])
        self.assertEqual(self.go(rows, NO, subject="Head of Design: an update")[0], ["a"])

    def test_the_companys_own_wording_of_a_title(self):
        rows = [row("a", role="Product Designer, Garden Tools (Staff, L6)"), row("b", role="Product Designer, Kitchen Tools (Staff, L6)")]
        self.assertEqual(self.go(rows, "Thank you for your interest in the Product Designer, Garden Tools (Staff-Level / L6) role. " + NO)[0], ["a"])
        self.assertEqual(self.go(rows, "Thank you for your interest in the Product Designer, Billing role. " + NO)[0], [])

    def test_a_company_with_a_bracket_in_one_record(self):
        self.assertEqual(self.go([row("acme")], NO, company="Acme (Acme Retail, Acme Digital)")[0], ["acme"])

    def test_a_no_that_names_no_company_on_file_is_said(self):
        self.assertIn("names no company on file", self.go([row("acme")], NO, company="no match")[2])
        self.assertNotIn("no company on file", self.go([row("acme")], NO, company="no match", read="rejection: logged")[2])

    def test_two_emails_in_one_minute(self):
        a, b = ("Thank you for applying for the Senior Product Designer role. " + NO), ("Thank you for applying for the Design Systems Lead role. " + NO)
        two = [row("a"), row("b", role="Design Systems Lead")]
        self.assertEqual(sorted(self.many(two, [{"body": a}, {"body": b}], times=3)[0]), ["a", "b"])
        other = [row("a"), row("b", company="Birch")]
        self.assertEqual(sorted(self.many(other, [{"body": NO}, {"body": NO, "company": "Birch"}], times=3)[0]), ["a", "b"])
        # recorded by a run for another company of the group, which this email names: not an answer here
        group = [row("a"), row("b", company="Birch", role="Experience Lead", outcome="rejected", replied_at=f"{DAY}T10:00Z")]
        self.assertEqual(self.go(group, "Birch has read your application. " + NO)[0], [])
        self.assertEqual(self.go(group, "We have read your application. " + NO)[0], ["a"])

    def test_the_second_reader_picks_the_same_application(self):
        a, b = row("a"), row("b", role="Brand Designer")
        body, W = "Thank you for applying to the Senior Product Designer role. " + NO, A.watch
        keep = W.second_read_once, W.which_refused_once
        W.second_read_once = lambda s, b: ("rejection", NO)
        asked = []
        os.environ["GRIND_NO_SECOND_READ"] = "0"
        try:
            for answer, logged in (({"refused": [0], "sure": True}, ["a"]), ({"refused": [1], "sure": True}, []), ({"refused": [0, 1], "sure": True}, []), ({"refused": [0], "sure": False}, []), ({"refused": [], "sure": True}, []), (None, [])):
                W.which_refused_once = lambda s, t, c, roles: asked.append(roles) or answer
                got = self.go([a, b], body)
                self.assertEqual(got[:2], (logged, []), answer)
                self.assertEqual("did not both pick Senior Product Designer" in got[2], not logged)
            self.assertEqual(asked[0], ["Senior Product Designer", "Brand Designer"])
            W.which_refused_once = lambda s, t, c, roles: asked.append(roles) or {"refused": [0], "sure": True}
            self.assertEqual(self.go([row("old", outcome="rejected"), a, b], body)[0], [])           # one title sent twice there: the rules leave it
            W.second_read_once = lambda s, b: None
            asked.clear(); self.assertEqual(self.go([a, b], body)[0], []); self.assertEqual(asked, [])
        finally:
            (W.second_read_once, W.which_refused_once) = keep
            os.environ["GRIND_NO_SECOND_READ"] = "1"

    def test_who_decided_is_not_the_role(self):
        for title in ("Head of Design", "Design Lead", "Design Director", "Recruiting Manager"):
            rows = [row("a", role=title), row("b")]
            for body in (f"After speaking with our {title}, we have decided to move forward with other candidates.", f"Our {title} has decided to move forward with other candidates.", f"Unfortunately, Ana Cole, {title}, will not be moving forward with your application."):
                self.assertEqual(self.go(rows, body, subject="Your application to Acme")[:2], ([], []), body)
            for subject in (f"Ana Cole | {title}", f"Ana Cole - {title}", f"Ana Cole, {title}"):
                self.assertEqual(self.go(rows, NO, subject=subject)[:2], ([], []), subject)

    def test_a_subject_about_a_talk_names_the_person(self):
        for title in ("Head of Design", "Design Lead"):
            rows = [row("a", role=title), row("b")]
            for subject in ("Re: Interview With {}", "Interview with {}", "Call With {}", "Your Interview With {} at Acme", "Acme - Interview With Our {}", "Acme Interview: {}", "Portfolio Review With {}", "Sam / {}", "Sam <> {}", "Ana Cole {}", "From {}", "Coffee Chat: {}"):
                self.assertEqual(self.go(rows, "Thank you for taking the time to talk on Tuesday. " + NO, subject=subject.format(title))[:2], ([], []), subject)
            for subject in ("Your Application For {}", "{} at Acme", "Acme | {}", "Re: {}"):
                self.assertEqual(self.go(rows, NO, subject=subject.format(title))[0], ["a"], subject)

    def test_an_email_of_repeated_pieces_is_read_in_time(self):
        import time
        rows = [row("a"), row("b", role="Head of Design")]
        for piece in (".\n", "* \n", "Role:\n", "e-", "a.", "é", "we ", "Design ", "for the ", "@", "Ana Cole, "):
            body = NO + "\n\n" + piece * (40000 // len(piece))
            at = time.time(); A.match_application(rows, "Acme", "Your application", body); A.watch.classify("Your application", body); A.watch.mail_trust.another_name("Acme Software", "Acme " + body)
            self.assertLess(time.time() - at, 4, repr(piece))

    def test_a_role_in_words_that_are_on_no_list(self):
        mine, other = row("a"), row("b", role="Brand Designer")
        for body in ("Thank you for applying for the Senior Product Designer role, which you'll hear about on Monday. Unfortunately the brand position has been filled.",
                     "Thank you for your interest in the Senior Product Designer role. Ada's going to call you about it. Unfortunately your other application was not successful.",
                     "We've got your application for the Senior Product Designer role. Unfortunately the second role has been filled.",
                     "Thank you for your interest in the Senior Product Designer role. Unfortunately we will not be moving forward with your application for growth."):
            self.assertEqual(self.go([mine, other], body, subject="Your applications to Acme")[:2], ([], []), body)
            self.assertEqual(self.go([mine], body, subject="Your applications to Acme")[:2], ([], []), body)
        for body in ("We have filled the position we advertised in Lisbon. Your application is with Ada.", "We recently filled the role of Account Executive.", "Unfortunately the sommelier role has been filled."):
            self.assertEqual(self.go([mine], body, subject="Acme in November")[:2], ([], []), body)
        for body in ("Unfortunately we will not be moving forward with your application for this particular role at this time.", "The position has been filled and we are no longer reviewing your application.",
                     "We will not be moving forward with your application for the Senior Product Designer position. We will contact you if a Senior Product Designer role opens again."):
            self.assertEqual(self.go([mine], body)[0], ["a"], body)

    def test_the_first_word_of_a_note_decides(self):
        for note in ('held: rejection: "we have decided to move forward with other candidates"; free mail address', "held: nothing new, second copy", "Held: outside Grind?"):
            self.assertEqual(self.go([row("acme")], NO, read=note)[:2], ([], [CARD]), note)
        for note in ("settled: rejection for the role he applied to himself, noted for Ada", "Settled: sender unsure, unclear which, and it does not matter"):
            self.assertEqual(self.go([row("acme")], NO, read=note)[:2], ([], []), note)

    def test_a_run_that_settled_it_is_believed(self):
        for note in ("outside Grind: rejection for Brand Designer, which he applied to himself", "rejection for another role, not logged", "rejection, already logged on 5 Nov; nothing new to log",
                     "rejection: second copy, sender unsure, nothing to change", "rejection of his own application there", "other (not a decision), sender unsure, not logged",
                     "an application he made on LinkedIn, not through Grind. Not logged", "for a role not in the tracker, not logged", "Ada says leave it open; not logged", "sent by mistake: they wrote again an hour later. Not logged",
                     "fake: lookalike domain, not verified", "rejection of someone else's application (wrong name in the greeting); not confirmed", "role reopened, see the thread; not logged", "newsletter; unverified sender", "rejection: \"...\" DKIM and DMARC pass for acme.example; matches the application", "asks for his availability; sender could not be verified"):
            self.assertEqual(self.go([row("acme")], NO, read=note)[:2], ([], []), note)
        for note in ("says no, sender unverified", "closure, not logged (sender unsure)", "not selected: for Ada to confirm", "rejection, not logged (another role there is open too, so it is unclear which)", "rejection, sender unsure: reported in the daily report", "rejection, sender unsure; he has not withdrawn",
                     "rejection; trust check failed, not recorded", "rejection, held back for a decision by Ada", "rejection that fits both applications; not logged", 'rejection: "..." Trust line is unsure, so not logged'):
            self.assertEqual(self.go([row("acme")], NO, read=note)[:2], ([], [CARD]), note)

    def test_a_longer_company_name_is_asked_about(self):
        logged, cards, _, _ = self.go([row("a", company="Acme Software")], "Thank you for applying to Acme Health. " + NO, company="Acme Software", frm="Jobs <no-reply@mailer.example>")
        self.assertEqual((logged, len(cards)), ([], 1))
        self.assertIn("Acme Health", self.card[self.card.index("--help") + 1])

    def test_one_bad_email_does_not_stop_the_rest(self):
        good = {"body": NO, "company": "Birch", "clock": "11:00"}
        rows = [row("a"), row("b", company="Birch")]
        # a NUL byte, and 300,000 characters without a full stop
        for bad in ("After careful consideration we have decided\x00 to move forward with other candidates.", "We have decided to move forward with other candidates " + "and so on " * 30000):
            logged, cards, _, _ = self.many(rows, [{"body": bad, "trust": UNSURE}, good])
            self.assertEqual((logged, len(cards)), (["b"], 1))
            self.assertLess(max(map(len, self.card)), 1500)
        keep = A.match_application
        A.match_application = lambda rows, company, *x: 1 / 0 if company == "Acme" else keep(rows, company, *x)
        try:
            logged, _, said, _ = self.many(rows, [{"body": NO}, good])
        finally:
            A.match_application = keep
        self.assertEqual(logged, ["b"])
        self.assertIn("could not handle one email", said)

    def test_each_email_has_its_own_card(self):
        fake, real = {"body": NO, "trust": UNSURE, "clock": "08:00"}, {"body": NO, "clock": "17:00"}
        no = {f"rejection-real-acme-{DAY}t0800": {"value": A.CARD_NO}}
        self.assertEqual(self.many([row("acme")], [fake, real], asked=list(no), answers=no)[0], ["acme"])
        _, cards, _, _ = self.many([row("acme")], [fake, {**real, "trust": UNSURE}], asked=list(no), answers=no)
        self.assertEqual(cards, [f"rejection-real-acme-{DAY}t1700"])
        self.assertIn("17:00", self.card[self.card.index("--text") + 1])

    def test_an_answer_in_his_own_words(self):
        for words, want in (("Yes it's real, please log it", "yes"), ("Real", "yes"), ("leave it", "no"), ("It's a fake", "no"), ("Yes, but it is for the other role", "words"), ("I asked them, waiting", "words"), ("", "")):
            self.assertEqual(A.card_says(words), want, words)

    def test_already_answered(self):
        done = row("acme-old", outcome="rejected", replied_at=f"{DAY}T10:00Z", role="Design Systems Lead")
        self.assertEqual(self.go([done, row("acme")], NO)[:2], ([], []))

    def test_an_email_older_than_the_application(self):
        late = (datetime.now(timezone.utc) - timedelta(days=2)).strftime("%Y-%m-%d")
        self.assertEqual(self.go([row("acme", date_sent=late)], NO)[:2], ([], []))

    def test_next_steps_are_left_to_a_person(self):
        self.assertEqual(self.go([row("acme", outcome="interview")], NO)[:2], ([], []))


if __name__ == "__main__":
    unittest.main(verbosity=1, warnings="ignore")
