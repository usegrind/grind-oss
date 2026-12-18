#!/usr/bin/env python3
"""Checks for mail_trust.py: python3 mail_trust_test.py

The survey and credential lure use constructed messages. No mailbox or network is needed.
"""
import email, os, sys, time, unittest
from email.message import EmailMessage

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import mail_trust as T

AUTHSERV = "jellyfish.systems"
APPLIED = ["Dinnerdash", "Payloft", "Paywell", "Skyline", "Bright", "Bright Motors", "Mira Health"]


def mail(frm, subject, body, auth="dkim=pass header.d={d}; spf=pass smtp.mailfrom=x@{d}; dmarc=pass header.from={d}",
         html=None, reply_to=None, attach=None, extra_auth=None):
    m = EmailMessage()
    d = frm.split("@")[-1].rstrip(">")
    m["From"], m["To"], m["Subject"] = frm, "you@example.com", subject
    if reply_to:
        m["Reply-To"] = reply_to
    if extra_auth:  # what a sender can forge: a header below the provider's own
        m["Authentication-Results"] = extra_auth
    m.set_content(body)
    if html:
        m.add_alternative(html, subtype="html")
    if attach:
        m.add_attachment(b"x", maintype="application", subtype="octet-stream", filename=attach)
    raw = f"Authentication-Results: asp-relay-pe.jellyfish.systems; {auth.format(d=d)}\r\n".encode() + bytes(m)
    return email.message_from_bytes(raw)


def verdict(m, claimed=None):
    return T.assess(m, APPLIED, AUTHSERV, claimed)


class MailScenarios(unittest.TestCase):
    def test_a_company_survey_in_spam_is_legit(self):
        r = verdict(mail("Paywell <no-reply@paywell.teamtailor-mail.com>", "Please rate your candidate experience",
                         "Taylor, thank you for applying to Paywell. We welcome your feedback."), "Paywell")
        self.assertEqual(r["verdict"], "looks legitimate", r)

    def test_password_lure_is_fraud(self):
        r = verdict(mail("WEBMAIL SERVICE <rezmain@tuta.io>", "Your password will expire in 24 hours",
                         "Your password will expire in 24 hours. Keep same password here.",
                         auth="dkim=none; spf=fail smtp.mailfrom=rezmain@tuta.io; dmarc=fail header.from=tuta.io"))
        self.assertEqual(r["verdict"], "likely fraud", r)

    def test_company_owns_longer_domain(self):
        r = verdict(mail("Skyline <no-reply@flyskyline.com>", "Thank you for applying to Skyline", "We received your application."), "Skyline")
        self.assertEqual(r["verdict"], "looks legitimate", r)

    def test_hyphenated_own_domain_is_not_lookalike(self):
        m = mail("no-reply@vox-ai.com", "Your Application to VoxAI",
                 "Thank you for your interest in VoxAI. We've decided not to move forward with your candidacy.",
                 auth="dkim=pass header.d=gh-mail.{d}; dmarc=pass (policy=reject) header.from={d}; spf=pass smtp.mailfrom=postmaster@gh-mail.{d}")
        self.assertEqual(T.find_company(["VoxAI", "Vox"], "", "vox-ai.com", "Your Application to VoxAI"), "VoxAI")
        r = T.assess(m, ["VoxAI"], AUTHSERV, "VoxAI")
        self.assertEqual(r["verdict"], "looks legitimate", r)
        self.assertEqual(r["against"], [], r)

    def test_recruitee_and_peopleforce_are_hiring_systems(self):
        for frm in ("HRAI/Senior Product Designer <job.x.hrai@recruitee-mail.com>", "Marta <pfva_in.1@reply.peopleforce.io>"):
            r = verdict(mail(frm, "Your application to Payloft", "Thanks for applying to Payloft."), "Payloft")
            self.assertEqual(r["verdict"], "looks legitimate", r)

    def test_other_company_with_shared_word_is_not_lookalike(self):
        r = verdict(mail("Bright Motors <no-reply@brightmotors.com>", "Thank you for applying to Bright Motors", "Received."), "Bright Motors")
        self.assertEqual(r["verdict"], "looks legitimate", r)


class HeldForWeeks(unittest.TestCase):
    def check(self, frm, company, want="looks legitimate", **kw):
        m = mail(frm, f"Your application to {company}", f"Thanks for applying to {company}.", **kw)
        r = T.assess(m, [company], AUTHSERV)
        self.assertEqual((r["verdict"], r["company"]), (want, company), r)

    def test_name_is_the_address(self):
        self.check("Planwell.com Hiring Team <recruiting@planwell.com>", "Planwell.com")
        self.check("Lumira.AI <no-reply@joinus.lumira.ai>", "Lumira.AI")

    def test_only_the_address_in_the_name_is_its_own(self):
        # The domain is known exactly, so another ending or a longer name proves nothing, however well it is signed.
        for d in ("planwell.dev", "planwellcareerportal.com", "planwellhiringdesk.net", "planwell.deals.example"):
            self.check(f"Planwell.com Hiring Team <hr@{d}>", "Planwell.com", "unsure: check before acting")
        self.assertIsNone(T.find_company(["Planwell.com"], "Deals", "planwell.deals.example", "This week"))

    def test_first_last_address_without_dmarc(self):
        auth = "dkim=pass header.d=norrby-io.20260707.gappssmtp.com; spf=pass smtp.mailfrom={who}; dmarc=none header.from={d}"
        for who in ("first.last@{d}", "<first.last@{d}>", '"first last"@{d}', "{d}"):
            self.check("First Last <first.last@norrby.io>", "Norrby.io", auth=auth.replace("{who}", who))
        for who in ("first.last@elsewhere.example", '"x@norrby.io"@elsewhere.example', '"norrby.io"@elsewhere.example', '"norrby.io;x"@elsewhere.example', '"x@norrby.io;x"@elsewhere.example', "norrby.io@elsewhere.example", '"', ""):
            self.check("First Last <first.last@norrby.io>", "Norrby.io", "likely fraud", auth=auth.replace("{who}", who).replace("dkim=pass", "dkim=none"))

    def test_known_own_domains(self):
        for company, domains in T.OWN_DOMAINS.items():
            for d in domains:
                self.check(f"{company} <no-reply@{d}>", company)
                self.check(f"{company} <no-reply@mail.{d}>", f"{company} ({company} Digital)")
                self.check(f"{company} <hr@{d}>", company, "likely fraud", auth="dkim=none; spf=fail smtp.mailfrom=hr@{d}; dmarc=fail header.from={d}")

    def test_more_hiring_systems(self):
        for frm in ("<notifications@payloft.comeet-notifications.com>", "<no-reply@acme.breezy-mail.com>", "Payloft <payloft@pinpoint.email>",
                    "<notifications@app.softgarden.io>", "<payloft.careers@mail.manatal.com>"):
            self.check(frm, "Payloft")

    def test_still_fraud(self):
        self.check("Planwell.com <hr@planwell-careers.com>", "Planwell.com", "likely fraud")
        self.check("Payloft <hr@payloft-hiring.com>", "Payloft", "likely fraud")


class AnotherCompany(unittest.TestCase):
    def test_a_longer_name_is_another_company(self):
        find = lambda names, *x: T.find_company(names, *x)
        body = "Thank you for applying to Norrby Health. Norrby Health will not be moving forward. See https://norrby.com or write to ana@norrby.com"
        self.assertEqual(find(["Norrby Software", "Norrby Health"], "", "norrby.com", "Norrby Health Update", body, True), "Norrby Health")
        for s, b in (("Norrby Application Update", "Thank you for applying to Norrby."), ("Your application", "Thank you for applying to Norrby Software."),
                     ("Norrby Careers", "The Norrby Team"), ("An update", "Norrby has read your application.")):
            self.assertEqual(find(["Norrby Software"], "", "norrby.com", s, b, True), "Norrby Software", s)

    def test_a_longer_name_not_on_file_takes_no_email_away(self):
        for domain in ("norrby.com", "mail.ashbyhq.com"):
            for more in ("Europe", "Global", "Candidate Update", "No Reply", "Health"):
                self.assertEqual(T.find_company(["Norrby Software"], "", domain, f"Norrby {more}", f"Let's talk on Tuesday.\n\nAna, Norrby {more}", True), "Norrby Software", (domain, more))


class Scams(unittest.TestCase):
    def test_free_mail_recruiter_with_chat_interview(self):
        r = verdict(mail("Payloft Recruiting <payloft.hr.team@gmail.com>", "Interview invitation: Senior Product Designer",
                         "Congratulations, your application was shortlisted. Kindly contact me on Telegram for your interview."), "Payloft")
        self.assertEqual(r["verdict"], "likely fraud", r)
        self.assertTrue(any("chat app" in x for x in r["against"]), r)

    def test_lookalike_careers_domain_even_when_verified(self):
        r = verdict(mail("Payloft Talent <offers@payloft-careers.com>", "Offer: Senior Product Designer",
                         "We will send you a cheque to purchase your equipment from our approved vendor."), "Payloft")
        self.assertEqual(r["verdict"], "likely fraud", r)
        self.assertTrue(any("lookalike" in x for x in r["against"]), r)

    def test_misspelt_domain(self):
        r = verdict(mail("Payloft <jobs@paylott.com>", "Next steps", "Please complete the attached assessment."), "Payloft")
        self.assertIn("lookalike domain: paylott.com imitates Payloft", r["against"])

    def test_hyphenated_name_with_failed_checks_is_still_fraud(self):
        # Someone else's vox-ai lookalike (or a forged From) fails the server's checks: never trusted.
        r = T.assess(mail("VoxAI Talent <talent@vox-ai.com>", "Offer: Senior Designer", "Please confirm your bank details.",
                          auth="dkim=none; spf=fail smtp.mailfrom=x@mailer.example; dmarc=fail header.from={d}"),
                     ["VoxAI"], AUTHSERV, "VoxAI")
        self.assertEqual(r["verdict"], "likely fraud", r)
        self.assertFalse(r["verified"], r)

    def test_hyphenated_hiring_word_and_misspelt_domains_are_still_lookalikes(self):
        # Verified by their own (unrelated) owners: DMARC passing for voxai-careers.com proves nothing about VoxAI.
        for frm in ("VoxAI <jobs@voxai-careers.com>", "VoxAI <jobs@vox-ai-hr.com>", "VoxAI <jobs@v0x-ai.com>",
                    "Payloft <jobs@payloft-careers.com>", "Payloft <jobs@pay-loft-hr.com>"):
            co = "Payloft" if "Payloft" in frm else "VoxAI"
            r = T.assess(mail(frm, "Next steps", "Please complete the attached assessment."), [co], AUTHSERV, co)
            self.assertEqual(r["verdict"], "likely fraud", (frm, r))
            self.assertTrue(any("lookalike" in x for x in r["against"]), (frm, r))

    def test_forged_pass_header_does_not_count(self):
        r = verdict(mail("Payloft <jobs@payloft.com>", "Interview", "Let's chat.",
                         auth="dkim=none; spf=fail smtp.mailfrom=x@evil.example; dmarc=fail header.from=payloft.com",
                         extra_auth="mx.evil.example; dkim=pass header.d=payloft.com; dmarc=pass"), "Payloft")
        self.assertFalse(r["verified"], r)
        self.assertNotEqual(r["verdict"], "looks legitimate")

    def test_link_text_points_elsewhere(self):
        r = verdict(mail("Payloft <no-reply@greenhouse-mail.io>", "Schedule your interview", "See link.",
                         auth="dkim=none; spf=softfail smtp.mailfrom=x@mailer.example; dmarc=fail header.from=greenhouse-mail.io",
                         html='<a href="http://45.12.9.3/login">https://payloft.com/jobs</a>'), "Payloft")
        self.assertEqual(r["verdict"], "likely fraud", r)

    def test_reply_to_free_mail(self):
        r = verdict(mail("Mira Health <careers@mira.example>", "Next steps", "Reply with your availability.",
                         reply_to="mira.recruiter@outlook.com"), "Mira Health")
        self.assertNotEqual(r["verdict"], "looks legitimate", r)

    def test_risky_attachment(self):
        r = verdict(mail("Payloft <jobs@payloft.com>", "Offer letter", "See attached.", attach="Offer_Letter.html"), "Payloft")
        self.assertTrue(any("risky attachment" in x for x in r["against"]), r)
        self.assertNotEqual(r["verdict"], "looks legitimate")

    def test_fee_request(self):
        r = verdict(mail("HR <hr@designjobs-global.example>", "You've been selected",
                         "Pay the onboarding fee of $150 to secure your position.",
                         auth="dkim=none; spf=none; dmarc=none"))
        self.assertEqual(r["verdict"], "likely fraud", r)


class Quiet(unittest.TestCase):
    def test_scam_warning_is_not_a_scam(self):
        r = verdict(mail("Dinnerdash <no-reply@gh-mail.dinnerdash.co.uk>", "Thanks for applying to Dinnerdash",
                         "Beware of recruitment scams: Dinnerdash will never ask you to pay a fee or send money."), "Dinnerdash")
        self.assertEqual(r["against"], [], r)

    def test_ad_naming_a_company_says_why_it_is_unsure(self):
        r = verdict(mail("Tradely <hello@tradely.example>", "Trade Payloft pre-IPO", "Trade Payloft today."), "Payloft")
        self.assertTrue(r["verdict"].startswith("unsure"), r)
        self.assertIn("not sent by Payloft", T.summary(r))

    def test_platform_notice(self):
        r = verdict(mail("LinkedIn <messages-noreply@linkedin.com>", "You have new messages", "Open LinkedIn."))
        self.assertEqual(r["verdict"], "real sender, no application named", r)

    def test_tracking_link_on_verified_ats_mail_is_only_a_warning(self):
        r = verdict(mail("Payloft <no-reply@us.greenhouse-mail.io>", "Thank you for applying to Payloft", "Received.",
                         html='<a href="https://u123.ct.sendgrid.net/ls/click?x=1">https://payloft.com/jobs</a>'), "Payloft")
        self.assertEqual(r["against"], [], r)


class Long(unittest.TestCase):
    """A sender line of 60,000 characters held the watcher for 14 seconds (#156)."""

    def raw(self, sender, subject="Thank you for applying to Payloft", reply=""):
        return email.message_from_string(f"Authentication-Results: {AUTHSERV}; dkim=pass header.d=payloft.com; dmarc=pass header.from=payloft.com\n"
                                         f"From: {sender}\nSubject: {subject}\n{reply}\nReceived.")

    def test_a_line_nobody_would_write_is_read_at_once(self):
        long = {"a word": "=?utf-8?q?" + "a" * 59000 + "?= <jobs@payloft.com>", "words": '"' + "a " * 30000 + '" <jobs@payloft.com>', "brackets": "<" * 60000,
                "commas": "a@b.example, " * 4600, "quotes": '"\\' * 30000, "an address": "a" * 60000 + "@payloft.com"}
        for what, line in long.items():
            for m in (self.raw(line), self.raw("Payloft <jobs@payloft.com>", "=?utf-8?q?" + "a" * 59000 + "?="), self.raw("Payloft <jobs@payloft.com>", reply=f"Reply-To: {line}\n")):
                start = time.time()
                verdict(m, "Payloft")
                self.assertLess(time.time() - start, 1, what)

    def test_the_address_is_never_changed_by_the_cut(self):
        self.assertEqual(T.h(self.raw("Payloft <jobs@payloft.com>"), "From"), "Payloft <jobs@payloft.com>")
        for line, want in ((f'"Payloft {"x " * 900}" <jobs@evil.example>', "jobs@evil.example"), (f'"jobs@payloft.com {"x " * 900}" <jobs@evil.example>', "jobs@evil.example"),
                           (f'"<jobs@payloft.com> {"x " * 900}" <jobs@evil.example>', "jobs@evil.example"), ("x" * 1000 + "@payloft.com", "")):
            short = T.h(self.raw(line), "From")
            self.assertLess(len(short), 700)
            self.assertEqual(T.parseaddr(short)[1], want, short[:80])
            self.assertFalse(verdict(self.raw(line), "Payloft")["verdict"].startswith("looks legitimate"))

    def test_a_line_that_was_cut_never_makes_a_mail_more_trusted(self):
        payloft = "Payloft <jobs@payloft.com>"
        self.assertEqual(verdict(self.raw(payloft), "Payloft")["verdict"], "looks legitimate")
        self.assertEqual(verdict(self.raw(payloft, reply="Reply-To: Payloft hiring <jobs@payloft.com>\n"), "Payloft")["verdict"], "looks legitimate")
        for reply in ("x " * 600 + "x@gmail.com", "x" * 1100 + "@gmail.com", f'<"{"x " * 600}"@gmail.com>', f'"{"x " * 600}" <x@gmail.com>', "x" * 1100, "jobs@payloft.com, " * 80 + "x@gmail.com"):
            for sender in (payloft, "Payloft <no-reply@us.greenhouse-mail.io>"):
                m = self.raw(sender, reply=f"Reply-To: {reply}\n")
                if "greenhouse" in sender:
                    m.replace_header("Authentication-Results", f"{AUTHSERV}; dkim=pass header.d=greenhouse-mail.io; dmarc=pass header.from=greenhouse-mail.io")
                r = verdict(m, "Payloft")
                self.assertEqual(r["verdict"], "unsure: check before acting", (sender, reply[:40]))
                self.assertIn("its Reply-To line has", " ".join(r["against"]))
        # The same for the other two lines: a company's address far down a sender's name, a threat at the end of a subject.
        self.assertEqual(verdict(self.raw(f'"{"x " * 900} jobs@payloft.com" <jobs@evil.example>'), "Payloft")["verdict"], "likely fraud")
        self.assertEqual(verdict(self.raw(payloft, "Thank you for applying to Payloft " + "x " * 700), "Payloft")["verdict"], "unsure: check before acting")


if __name__ == "__main__":
    unittest.main(verbosity=1)
