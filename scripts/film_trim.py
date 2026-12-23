# /// script
# requires-python = ">=3.12"
# dependencies = []
# ///
# ruff: noqa: B023
"""Apply a recut plan to a film.93.fyi session file.

Each clip in the plan was trimmed to its live play. This shifts every time that
points into a clip (notes, jump links, home cards, lens and spacing entries,
quiz items, before/after pairs), hides notes that now fall outside the clip,
drops removed clips, renumbers rallies and fixes rally numbers in the text.

Usage:
    uv run scripts/film_trim.py PLAN.json sites/film/public/data/2026-12-20.json [more session files]
"""

from __future__ import annotations

import json
import re
import sys
from pathlib import Path

TIME_KEYS = ("t", "start", "at", "end")


def shift_text(text: str, d: float, by_n: dict[int, float]) -> str:
    """Shifts clip times written in prose, like "at 9.0 s" or "Clip 10 at 8.0 s".

    Args:
        text: The prose.
        d: Seconds cut from the start of the clip the text belongs to.
        by_n: Seconds cut from each clip, by clip number.

    Returns:
        The prose with times moved to the new cut.
    """

    def other(m: re.Match) -> str:
        dd = by_n.get(int(m.group(2)), 0.0)
        return f"{m.group(1)}{max(0.0, float(m.group(3)) - dd):.1f}{m.group(4)}"

    text = re.sub(r"(Clip (\d+) at )(\d+(?:\.\d+)?)( s\b)", other, text)
    return re.sub(
        r"(?<!Clip \d)(?<!Clip \d\d)((?:at|from) )(\d+(?:\.\d+)?)( s\b)",
        lambda m: f"{m.group(1)}{max(0.0, float(m.group(2)) - d):.1f}{m.group(3)}",
        text,
    )


def renumber_text(text: str, old_to_new: dict[int, int]) -> str:
    """Rewrites "Rally 12" and "rallies 3, 5 and 12" after rallies were removed.

    Args:
        text: The prose.
        old_to_new: New number for each old rally number.

    Returns:
        The prose with new numbers.
    """

    def fix(m: re.Match) -> str:
        nums = re.sub(
            r"\d+",
            lambda x: str(old_to_new.get(int(x.group()), int(x.group()))),
            m.group(2),
        )
        return m.group(1) + " " + nums

    return re.sub(
        r"([Rr]all(?:y|ies)) ((?:\d+)(?:(?:, | and |, and | to )\d+)*)", fix, text
    )


def main() -> None:
    """Applies the plan to each session file given."""
    plan = json.loads(Path(sys.argv[1]).read_text())
    # Clip ids are unique across dates, so a [date, clip, time] pair can point at another date.
    d_all = {k: v["cut_in"] for k, v in plan.items() if v.get("action") != "removed"}
    for p in map(Path, sys.argv[2:]):
        s = json.loads(p.read_text())
        clips = sorted(s["clips"], key=lambda c: c["n"])
        removed = {
            c["id"] for c in clips if plan.get(c["id"], {}).get("action") == "removed"
        }
        old_n = {c["id"]: c["n"] for c in clips}
        d = {
            c["id"]: plan[c["id"]]["cut_in"]
            for c in clips
            if c["id"] in plan and c["id"] not in removed
        }
        by_n = {old_n[k]: v for k, v in d.items()}
        kept = [c for c in clips if c["id"] not in removed]
        old_to_new = {c["n"]: i for i, c in enumerate(kept, 1)}
        hidden_count = 0
        for c in kept:
            pl = plan[c["id"]]
            dd = pl["cut_in"]
            for k in ("focus", "fix"):
                if isinstance(c.get(k), str):
                    c[k] = shift_text(c[k], dd, by_n)
            for n in c["notes"]:
                for k in TIME_KEYS:
                    if isinstance(n.get(k), (int, float)):
                        n[k] = round(n[k] - dd, 2)
                if isinstance(n.get("fix"), str):
                    n["fix"] = shift_text(n["fix"], dd, by_n)
                if (
                    n["start"] < -0.3 or n["start"] > pl["new_len"] + 0.3
                ) and not n.get("hidden"):
                    n["hidden"] = "outside the rally (recut)"
                    hidden_count += 1
                n["start"] = min(max(n["start"], 0.0), round(pl["new_len"] - 0.1, 2))
                if "t" in n:
                    n["t"] = n["start"]
                n["end"] = (
                    round(min(n["end"], pl["new_len"]), 2)
                    if isinstance(n.get("end"), (int, float))
                    else n.get("end")
                )
            if "cut_start" in c:
                c["cut_start"] = round(c["cut_start"] + dd, 2)
            if "orig" in c and isinstance(c["orig"], list):
                c["orig"] = [
                    round(c["cut_start"], 2),
                    round(c["cut_start"] + pl["new_len"], 2),
                ]
            c["duration"] = pl["new_len"]
            c["live"] = [pl["serve"], pl["end"]]
            c["n"] = old_to_new[c["n"]]
        s["clips"] = kept
        # Drills list the rallies they come from by number: renumber them, dropping removed ones.
        for dr in s.get("drills", []):
            if isinstance(dr.get("clips"), list):
                dr["clips"] = [old_to_new[n] for n in dr["clips"] if n in old_to_new]

        def shift_refs(o):
            if isinstance(o, dict):
                cid = o.get("clip")
                if isinstance(cid, int):
                    cid = next((k for k, v in old_n.items() if v == cid), None)
                    if cid in d:
                        o["clip"] = old_to_new[old_n[cid]]
                if cid in d:
                    for k in TIME_KEYS:
                        if isinstance(o.get(k), (int, float)):
                            o[k] = round(max(0.0, o[k] - d[cid]), 2)
                for v in o.values():
                    shift_refs(v)
            elif isinstance(o, list):
                # [title, clip id, at] home "keep doing" rows and [date, clip id, t] before/after pairs.
                if (
                    len(o) == 3
                    and isinstance(o[1], str)
                    and o[1] in d_all
                    and isinstance(o[2], (int, float))
                ):
                    o[2] = round(max(0.0, o[2] - d_all[o[1]]), 2)
                for v in o:
                    shift_refs(v)

        for k, v in s.items():
            if k != "clips":
                shift_refs(v)
        if removed:

            def renum(o):
                if isinstance(o, dict):
                    return {k: renum(v) for k, v in o.items()}
                if isinstance(o, list):
                    return [renum(v) for v in o]
                if isinstance(o, str):
                    return renumber_text(o, old_to_new)
                return o

            s = renum(s)
        p.write_text(json.dumps(s, indent=1, ensure_ascii=False) + "\n")
        print(
            p.name,
            len(kept),
            "clips,",
            len(removed),
            "removed,",
            hidden_count,
            "notes now outside a rally",
        )


if __name__ == "__main__":
    main()
