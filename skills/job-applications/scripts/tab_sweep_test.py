#!/usr/bin/env python3
"""Tests for tab-sweep.py, run whole with stand-ins for osascript and pgrep: no browser is asked and no tab is closed.
With Dia or Chrome on this Mac, the scripts made for it are also compiled (osacompile: never run).
    python3 scripts/tab_sweep_test.py"""
import json, os, re, shutil, subprocess, sys, tempfile, unittest

HERE = os.path.dirname(os.path.abspath(__file__))
def read(p):
    if not os.path.exists(p): return ""
    with open(p) as f: return f.read()
L = lambda n: f"https://jobs.lever.co/acme/{str(n) * 8}-1111-4111-8111-111111111111"
J = lambda n: f"https://jobs.ashbyhq.com/acme/{str(n) * 8}-1111-4111-8111-111111111111"
STUB = '''#!/usr/bin/env python3
import json, os, re, sys
d = os.environ["STUB"]; s = sys.argv[2]; open(os.path.join(d, "asked.txt"), "a").write(json.dumps(s) + "\\n")
m = re.search(r'tell application "([^"]*)"', s); app = m.group(1) if m else ''; tabs = json.load(open(os.path.join(d, "tabs.json"))).get(app, [])
if "return out" in s:
    n = len([1 for l in open(os.path.join(d, "asked.txt")) if "return out" in l])
    if os.path.exists(os.path.join(d, "busy")) and n <= int(open(os.path.join(d, "busy")).read()): print("moved")
    elif os.path.exists(os.path.join(d, "left")) and n > 1: print("\\n".join("\\t".join(map(str, t)) for t in tabs[1:]))
    else: print("\\n".join("\\t".join(map(str, t)) for t in tabs))
elif not os.path.exists(os.path.join(d, "moved")): print("closed")
'''


class Sweep(unittest.TestCase):
    def setUp(self):
        self.d = tempfile.mkdtemp(); os.makedirs(f"{self.d}/bin"); os.makedirs(f"{self.d}/ws/profile")
        with open(f"{self.d}/bin/osascript", "w") as f: f.write(STUB)
        with open(f"{self.d}/bin/pgrep", "w") as f: f.write('#!/bin/sh\ngrep -qx "$2" "$STUB/open.txt"\n')
        for b in ("osascript", "pgrep"): os.chmod(f"{self.d}/bin/{b}", 0o755)
        with open(f"{self.d}/ws/tracker.csv", "w") as f:
            f.write(f"Status,Link to posting\nApplied,{J(1)}\nApplied,https://www.acme.com/careers\nApplied,https://jobs.lever.co/acme\n"
                    "Applied,https://acme.com/careers/senior-product-designer\nNot applied,%s\n" % J(9))
    def tearDown(self): shutil.rmtree(self.d)

    def sweep(self, tabs, *flags, env=None, config=None):
        """tabs: {browser: [(window, position, in front or pinned, address)]}. Returns what was closed, as (browser, position)."""
        with open(f"{self.d}/tabs.json", "w") as f: json.dump({b: [(w, i, str(k).lower(), u, *(more or ["" if u.startswith("about:") else "T"])) for w, i, k, u, *more in t] for b, t in tabs.items()}, f)
        with open(f"{self.d}/open.txt", "w") as f: f.write("\n".join(tabs) + "\n")
        with open(f"{self.d}/ws/profile/config.json", "w") as f: json.dump(config or {}, f)
        open(f"{self.d}/asked.txt", "w").close()
        e = {k: v for k, v in os.environ.items() if not k.startswith("GRIND_")}
        e.update({"HOME": self.d, "STUB": self.d, "PATH": f"{self.d}/bin:{e['PATH']}"}, **(env or {}))
        r = subprocess.run([sys.executable, f"{HERE}/tab-sweep.py", "--workspace", f"{self.d}/ws", *(flags or ["--close"])], capture_output=True, text=True, env=e)
        self.assertEqual(r.returncode, 0, r.stderr); self.out = r.stdout
        self.asked = [json.loads(l) for l in read(f"{self.d}/asked.txt").splitlines()]
        return [(re.search(r'application "([^"]*)"', s).group(1), int(re.search(r"URL of tab (\d+)", s).group(1))) for s in self.asked if "close tab" in s]

    def test_closes_sent_duplicate_and_blank_in_both(self):
        for b, w in (("Dia", "AB-1"), ("Google Chrome", "7")):
            got = self.sweep({b: [(w, 1, True, "https://mail.example/"), (w, 2, False, J(1)), (w, 3, False, L(2)), (w, 4, False, L(2) + "?lever-source=x"), (w, 5, False, "about:blank"), (w, 6, False, J(9))]})
            self.assertEqual(got, [(b, 5), (b, 4), (b, 2)], "last position first; a role not applied to stays")

    def test_never_the_tab_in_front_or_a_pinned_one(self):
        self.assertEqual(self.sweep({"Dia": [("A", 1, True, J(1)), ("A", 2, True, "about:blank")]}), [])
        self.assertEqual(self.sweep({"Dia": [("A", 1, False, L(2)), ("A", 2, True, L(2))]}), [("Dia", 1)], "the copy in front is the one that stays")

    def test_a_form_is_never_closed_as_a_copy(self):
        """A run leaves a filled-in form for a code; the card's link opens the same address again, in front."""
        gh = "https://job-boards.greenhouse.io/acme/jobs/1000001"
        for form, again in ((gh, gh), (J(2) + "/application", J(2)), (J(2), J(2) + "/application"), (L(2) + "/apply", L(2)), ("https://acme.com/careers/staff-product-designer",) * 2):
            for tabs in ([("A", 1, False, "https://mail.example/"), ("A", 2, False, form), ("A", 3, True, again)], [("A", 1, True, "https://mail.example/"), ("A", 2, False, again), ("A", 3, False, form)], [("A", 1, True, "https://mail.example/"), ("A", 2, False, form), ("A", 3, False, again)]):
                self.assertEqual(self.sweep({"Dia": tabs}), [], (form, again)); self.assertIn("tab-sweep: open 2 times, left alone", self.out); self.assertNotIn("mail", self.out)

    def test_the_last_copy_stays(self):
        open(f"{self.d}/left", "w").close()   # the first copy is closed by hand between reading and closing
        self.assertEqual(self.sweep({"Dia": [("A", 1, False, L(2)), ("A", 2, False, L(2))]}), [])

    def test_dia_was_changing_while_it_was_read(self):
        for n, want in (("2", [("Dia", 2)]), ("9", [])):
            with open(f"{self.d}/busy", "w") as f: f.write(n)
            self.assertEqual(self.sweep({"Dia": [("A", 2, False, J(1))]}), want)

    def test_a_page_written_into_a_blank_tab_stays(self):
        self.assertEqual(self.sweep({"Dia": [("A", 1, True, J(5)), ("A", 2, False, "about:blank", "Receipt 42"), ("A", 3, False, "about:blank", "about:blank")]}), [("Dia", 3)])

    def test_only_the_posting_its_form_and_its_thank_you_page(self):
        os.makedirs(f"{self.d}/ws/applications/acme-lead"); os.makedirs(f"{self.d}/ws/applications/_search")
        with open(f"{self.d}/ws/profile/outcomes.csv", "w") as f: f.write("id\nacme-lead\n")
        with open(f"{self.d}/ws/applications/acme-lead/notes.md", "w") as f:
            f.write("# Acme\n- **Posting:** https://boards.greenhouse.io/acme/jobs/7654321\n- Found on https://www.bayt.example/en/jobs/senior-product-designer-jobs/\nRead https://jobs.example/blog/how-we-hire-designers and https://acme.com/careers/ai-policy-for-candidates\n")
        with open(f"{self.d}/ws/applications/_search/x-queue.json", "w") as f: json.dump({"roles": [{"status": "applied 2026-01-02", "posting_url": "https://acme.wd1.myworkdayjobs.com/Jobs/job/London/Lead-Designer_R-123"}, {"status": "held", "posting_url": L(8)}, {"status": "applied", "posting_url": ["odd"]}]}, f)
        gh, wd = "https://job-boards.greenhouse.io/acme/jobs/7654321", "https://acme.wd1.myworkdayjobs.com/en-US/Jobs/details/Lead-Designer_R-123"
        go = [gh, gh + "/confirmation", "https://boards.greenhouse.io/embed/job_app?for=acme&token=7654321", wd, wd + "/apply/applyManually", J(1) + "/application?utm_source=x", "https://acme.com/careers/senior-product-designer/thank-you"]
        stay = [gh + "/ai_opt_out", J(1) + "/assessment", J(1) + "/book", "https://acme.com/careers/assessment/7654321", "https://acme.com/careers/senior-product-designer?step=interview", L(8), wd + "/userHome",
                "https://www.bayt.example/en/jobs/senior-product-designer-jobs/", "https://jobs.example/blog/how-we-hire-designers", "https://acme.com/careers/ai-policy-for-candidates",
                "https://www.reed.example/jobs/product-designer-jobs?pageno=1", "https://www.reed.example/jobs/product-designer-jobs?pageno=2", "https://boards.example/jobs/#a1", "https://boards.example/jobs/#a2"]
        self.assertEqual(self.sweep({"Dia": [("A", i + 1, False, u) for i, u in enumerate(go + stay)]}), [("Dia", i) for i in range(len(go), 0, -1)])
    def test_pages_that_are_not_one_posting_stay(self):
        pages = ["https://acme.com/careers/", "https://www.acme.com/careers/?team=design", "https://jobs.lever.co/acme", "https://www.linkedin.com/jobs/search/?keywords=designer",
                 "https://www.linkedin.com/jobs/search/?keywords=lead", "https://boards.example/jobs/?page=1", "https://boards.example/jobs/?page=2"]
        self.assertEqual(self.sweep({"Dia": [("A", i + 1, False, u) for i, u in enumerate(pages)]}), [])
        self.assertEqual(self.sweep({"Dia": [("A", 1, False, "https://acme.com/careers/senior-product-designer?ref=x")]}), [("Dia", 1)])

    def test_a_page_that_is_no_job_is_never_named_or_closed(self):
        self.assertEqual(self.sweep({"Dia": [("A", 1, False, "https://bank.example/me"), ("A", 2, False, "https://bank.example/me"), ("A", 3, False, "about:blank")]}), [])
        self.assertNotIn("bank", self.out)

    def test_which_browser(self):
        both = {"Google Chrome": [("7", 2, False, J(1))], "Dia": [("A", 3, False, J(1))]}
        self.assertEqual(self.sweep(both), [("Dia", 3), ("Google Chrome", 2)])
        self.assertEqual(self.sweep(both, env={"GRIND_BROWSER": "Dia"}), [("Dia", 3)])
        self.assertEqual(self.sweep({**both, "Brave Browser": [("9", 1, False, J(1))]}, config={"browser": {"app": "Brave Browser"}}), [("Brave Browser", 1)], "a tester's browser, and no other")
        self.sweep({}); self.assertEqual(self.asked, [], "a closed browser is asked nothing, so never started")
        self.sweep({}, env={"GRIND_BROWSER": 'x" to quit\ntell "y'}); self.assertEqual(self.asked, [])

    def test_look_only_and_a_tab_that_moved(self):
        self.assertEqual(self.sweep({"Dia": [("A", 2, False, J(1))]}, "--quiet"), []); self.assertIn("would close", self.out)
        open(f"{self.d}/moved", "w").close()
        self.sweep({"Dia": [("A", 2, False, J(1))]}); self.assertEqual(read(f"{self.d}/Library/Logs/job-applications/tabs.log"), "", "not closed, so not logged")

    def test_the_scripts_compile(self):
        for b, w in (("Dia", "AB-1"), ("Google Chrome", "7")):
            self.sweep({b: [(w, 1, True, "https://mail.example/"), (w, 2, False, J(1))]})
            if not subprocess.run(["mdfind", f"kMDItemContentType == 'com.apple.application-bundle' && kMDItemFSName == '{b}.app'"], capture_output=True, text=True).stdout.strip(): continue
            for s in self.asked:
                if "display notification" in s: continue
                r = subprocess.run(["osacompile", "-o", f"{self.d}/x.scpt", "-e", s], capture_output=True, text=True)
                self.assertEqual(r.returncode, 0, f"{b}: {r.stderr}")


unittest.main()
