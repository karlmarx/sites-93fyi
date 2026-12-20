# /// script
# requires-python = ">=3.14"
# dependencies = []
# ///
"""Merge Gemini's five-coach style review into a film room session file.

Matches each Gemini rally to an existing rally by the largest time overlap,
cleans the text (no em dashes), and applies hand-checked corrections.

Usage:
    uv run scripts/film_lenses.py LENSES_JSON SESSION_JSON
"""

import json
import sys
from pathlib import Path

COACHES = ["soft_game", "banger", "hands", "counterpuncher", "strategist"]

# Hand-checked fixes, keyed by decision time in seconds.
FIXES = {
    82.0: {
        "best_fit": "split",
        "best_fit_note": "Split call: the banger and the team strategist agree, the other three disagree.",
        "why": None,
    },
    370.0: {
        "why": "All five coaches want Karl to turn sideways on high balls instead of reaching up while facing the net.",
    },
}


def clean(text: str | None) -> str | None:
    """Replace em dashes and fix a repeated word from the Gemini text.

    Args:
        text: Raw text, or None.

    Returns:
        The cleaned text, or None.
    """
    if text is None:
        return None
    return (
        text.replace("\u2014", ", ").replace("Keep keeping", "Keep").replace("  ", " ")
    )


def overlap(a: tuple[float, float], b: tuple[float, float]) -> float:
    """Return the overlap in seconds of two time ranges.

    Args:
        a: First (start, end) range.
        b: Second (start, end) range.

    Returns:
        Overlap length, 0 when they do not touch.
    """
    return max(0.0, min(a[1], b[1]) - max(a[0], b[0]))


def main() -> None:
    """Read both files and write the merged session file in place."""
    src = json.loads(Path(sys.argv[1]).read_text())
    path = Path(sys.argv[2])
    sess = json.loads(path.read_text())
    out = []
    for r in src["rallies"]:
        span = (r["start_s"], r["end_s"])
        clip = max(sess["clips"], key=lambda c: overlap(span, tuple(c["orig"])))
        if overlap(span, tuple(clip["orig"])) <= 0:
            print(f"no match for {span}", file=sys.stderr)
            continue
        for d in r["decisions"]:
            e = {
                "clip": clip["id"],
                "t": d["t_s"],
                "start": round(d["t_s"] - clip["cut_start"], 1),
                "player": d["player"],
                "what": clean(d["what_happened"]),
                "coaches": {
                    k: {
                        "verdict": d["coaches"][k]["verdict"],
                        "instead": clean(d["coaches"][k]["instead"]),
                    }
                    for k in COACHES
                },
                "best_fit": d["best_fit"],
                "why": clean(d["why"]),
            }
            e.update(FIXES.get(d["t_s"], {}))
            # Earlier notes that disagree with a praised decision for the same player.
            if e["best_fit"] != "split":
                clash = [
                    n
                    for n in clip["notes"]
                    if n.get("player") == d["player"]
                    and n["verdict"] != "good"
                    and abs(n["t"] - d["t_s"]) <= 4
                ]
                agree = sum(c["verdict"] == "agree" for c in e["coaches"].values())
                if clash and agree >= 4:
                    n = clash[0]
                    e["clash"] = (
                        f"The first review flagged a fix at {n['t']:.0f} s ({n['label'].lower()}). "
                        "This review praises the same stretch. They disagree, so check the video."
                    )
            out.append(e)
    prof = {
        k: {f: clean(v) for f, v in p.items()}
        for k, p in src["player_profiles"].items()
    }
    sess["lenses"] = {"profiles": prof, "decisions": out}
    path.write_text(json.dumps(sess, indent=1, ensure_ascii=False) + "\n")
    print(f"{len(out)} decisions on {len({e['clip'] for e in out})} rallies")


if __name__ == "__main__":
    main()
