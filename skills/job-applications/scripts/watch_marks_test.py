"""python3 -I scripts/watch_marks_test.py : marks become cases, repeats become proposals."""
import importlib.util, os
spec = importlib.util.spec_from_file_location("wm", os.path.join(os.path.dirname(os.path.abspath(__file__)), "watch-marks.py"))
wm = importlib.util.module_from_spec(spec); spec.loader.exec_module(wm)
marks = {
    "a": {"mark": "right", "kind": "rejection", "quote": "We will not move forward.", "company": "A"},
    "b": {"mark": "wrong", "kind": "rejection", "correct": "interview", "quote": "Can we book a call?", "company": "B"},
    "c": {"mark": "wrong", "kind": "rejection", "correct": "interview", "quote": "Pick a time for a chat.", "company": "C"},
    "d": {"mark": "wrong", "kind": "rejection", "correct": "interview", "quote": "Let us talk next week.", "company": "D"},
    "e": {"mark": "wrong", "kind": "rejection", "correct": "unsure", "quote": "Hmm.", "company": "E"},
    "f": {"mark": "right", "kind": "rejection", "quote": "", "company": "F"},
}
cs = wm.cases(marks)
assert [c[0] for c in cs] == ["a", "b", "c", "d"], "unsure and empty quotes are not cases"
assert cs[0][2] == "rejection" and cs[1][2] == "interview", "a right mark expects its own kind, a wrong mark the correction"
p = wm.proposals(marks)
assert list(p) == [("rejection", "interview")] and len(p[("rejection", "interview")]) == 3, "three of one mistake make a proposal"
assert wm.proposals({k: v for k, v in marks.items() if k != "d"}) == {}, "two do not"
print("4 checks pass")
