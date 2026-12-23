# /// script
# requires-python = ">=3.12"
# dependencies = []
# ///
"""Block a film.93.fyi deploy when a clip shows time between rallies.

Every clip must say where its live play is ("live": [serve, end of point], in
seconds into the clip, read off the video). The check fails when a clip has no
live span, when more than MAX_LEAD seconds come before the serve or more than
MAX_TAIL seconds after the point, or when a shown note sits outside the rally.

Usage:
    uv run scripts/film_check_clips.py
"""

from __future__ import annotations

import json
import sys
from pathlib import Path

DATA = Path(__file__).resolve().parent.parent / "sites" / "film" / "public" / "data"
MAX_LEAD = 1.5
MAX_TAIL = 1.5
NOTE_SLACK = 1.2


def main() -> int:
    """Checks every session listed in sessions.json.

    Returns:
        0 when every clip passes, 1 otherwise.
    """
    problems = []
    for entry in json.loads((DATA / "sessions.json").read_text()):
        s = json.loads((DATA / entry["file"]).read_text())
        for c in s["clips"]:
            name = f"{s['id']} clip {c['n']} ({c['id']})"
            live = c.get("live")
            if not live or len(live) != 2:
                problems.append(f"{name}: no live span recorded, so nobody checked where the rally is")
                continue
            serve, end = live
            if serve > MAX_LEAD:
                problems.append(f"{name}: {serve:.1f} s before the serve")
            if c["duration"] - end > MAX_TAIL:
                problems.append(f"{name}: {c['duration'] - end:.1f} s after the point ends")
            for n in c["notes"]:
                if not n.get("hidden") and not (serve - NOTE_SLACK <= n["start"] <= end + NOTE_SLACK):
                    problems.append(f"{name}: note '{n.get('label')}' at {n['start']} s is outside the rally ({serve}-{end} s)")
    for p in problems:
        print("CLIP CHECK:", p)
    print(f"{len(problems)} problem(s)")
    return 1 if problems else 0


if __name__ == "__main__":
    sys.exit(main())
