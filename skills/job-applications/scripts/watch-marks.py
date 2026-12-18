#!/usr/bin/env python3
"""Replay the inbox classifier against corrections saved on the local board."""
import argparse, importlib.util, json, os, sys
from collections import defaultdict

HERE = os.path.dirname(os.path.abspath(__file__))
# The board's kinds of email, as the watcher's rules name them.
TO_RULES = {"rejection": "rejection", "interview": "interview", "assessment": "assessment", "offer": "offer",
            "received": "received", "not-application": "other"}
NAMES = {"rejection": "rejection", "interview": "interview invite", "assessment": "assessment", "offer": "offer",
         "received": "receipt", "not-application": "email not about an application", "unsure": "unsure"}


def load_rules():
    sys.path.insert(0, HERE)   # inbox-watch.py imports its neighbours
    spec = importlib.util.spec_from_file_location("inbox_watch", os.path.join(HERE, "inbox-watch.py"))
    mod = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(mod)
    return mod.classify


def cases(marks):
    """(id, sentence, expected rules kind, board kind it was read as, mark) for every usable mark. Pure."""
    out = []
    for mid, m in sorted(marks.items()):
        if not isinstance(m, dict) or not str(m.get("quote") or "").strip():
            continue
        want = m.get("kind") if m.get("mark") == "right" else m.get("correct")
        if want not in TO_RULES:   # "unsure" teaches nothing
            continue
        out.append((mid, str(m["quote"])[:300], TO_RULES[want], m.get("kind"), m.get("mark"), m.get("company") or ""))
    return out


def proposals(marks, least=3):
    """Mistakes that repeat: {(read as, really): [quotes]} with at least `least` emails each. Pure."""
    groups = defaultdict(list)
    for m in marks.values():
        if isinstance(m, dict) and m.get("mark") == "wrong" and m.get("correct") in TO_RULES:
            groups[(m.get("kind"), m.get("correct"))].append(str(m.get("quote") or "")[:160])
    return {k: v for k, v in groups.items() if len(v) >= least}


def main():
    ap = argparse.ArgumentParser()
    boards = [os.environ.get("GRIND_BOARD"), os.path.expanduser("~/Library/Application Support/Grind/answer-board"), os.path.join(os.getcwd(), "answer-board")]
    ap.add_argument("--board", default=next((d for d in boards if d and os.path.isfile(os.path.join(d, "mail-marks.json"))), boards[1]))
    ap.add_argument("--report", default="")
    a = ap.parse_args()
    try:
        marks = json.load(open(os.path.join(a.board, "mail-marks.json")))
    except (OSError, ValueError):
        marks = {}
    if not isinstance(marks, dict) or not marks:
        print("watch-marks: no marks yet")
        return 0
    classify = load_rules()
    cs, failing = cases(marks), []
    for mid, quote, want, read_as, mark, company in cs:
        got = classify("", quote)[0]
        if got != want and not (want == "other" and got in ("other", "unsure")):
            failing.append((company, quote, want, got))
    lines = [f"watch-marks: {len(cs) - len(failing)} of {len(cs)} marked emails read right by today's rules"]
    for company, quote, want, got in failing[:20]:
        lines.append(f"  still wrong: {company}: \"{quote[:120]}\" reads as {got}, really {want}")
    props = proposals(marks)
    for (read_as, really), quotes in props.items():
        lines.append(f"  propose a rule change: {len(quotes)} emails read as {NAMES.get(read_as, read_as)} were really {NAMES.get(really, really)}, e.g. \"{quotes[0][:120]}\"")
    print("\n".join(lines))
    if a.report and (failing or props):
        with open(a.report, "a") as f:
            f.write("\n- Inbox Watch, from your marks: " + lines[0].split(": ", 1)[1] + "."
                    + "".join(f" Proposed rule change for you to approve: {len(q)} emails read as {NAMES.get(r, r)} were really {NAMES.get(c, c)} (e.g. \"{q[0][:100]}\")." for (r, c), q in props.items()) + "\n")
    return 0


if __name__ == "__main__":
    sys.exit(main())
