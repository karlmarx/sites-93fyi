# /// script
# requires-python = ">=3.12"
# dependencies = []
# ///
"""Block a film.93.fyi deploy when a clip shows time between rallies.

Every clip must say where its live play is ("live": [serve, end of point], in
seconds into the clip, read off the video). The check fails when a clip has no
live span, when more than MAX_LEAD seconds come before the serve or more than
MAX_TAIL seconds after the point, or when a shown note sits outside the rally.
It also looks at the video itself, because the recorded times can be wrong: the
opening frames and the serve frame must show the court, not a blank sky or a dark
frame, and a clip that stops exactly where its source recording stopped must show
time after the point, or say in "end_note" that the recording cuts the point off.

Usage:
    uv run scripts/film_check_clips.py
"""

from __future__ import annotations

import json
import shutil
import statistics
import subprocess
import sys
from pathlib import Path

DATA = Path(__file__).resolve().parent.parent / "sites" / "film" / "public" / "data"
MAX_LEAD = 1.5
MAX_TAIL = 1.5
NOTE_SLACK = 1.2
MIN_TAIL_AT_SOURCE_END = 0.3
MIN_FRAME_SPREAD = 35.0


def frame_spread(path: Path, t: float) -> float:
    """Returns the spread of grey levels in one small frame; a blank or dark frame is near 0.

    Args:
        path: The clip file.
        t: Seconds into the clip.

    Returns:
        The standard deviation of the frame's grey levels, or -1 if no frame was read.
    """
    out = subprocess.run(
        ["ffmpeg", "-v", "error", "-ss", f"{t:.2f}", "-i", str(path), "-frames:v", "1",
         "-vf", "scale=32:56,format=gray", "-f", "rawvideo", "-"],
        capture_output=True, check=False,
    ).stdout
    return statistics.pstdev(out) if out else -1.0


def main() -> int:
    """Checks every session listed in sessions.json.

    Returns:
        0 when every clip passes, 1 otherwise.
    """
    problems = []
    have_ffmpeg = shutil.which("ffmpeg") is not None
    if not have_ffmpeg:
        print("CLIP CHECK: ffmpeg not found, so the frames were not checked")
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
            if c.get("src_end") and c["duration"] - end < MIN_TAIL_AT_SOURCE_END and not c.get("end_note"):
                problems.append(f"{name}: stops where the source recording stopped, {c['duration'] - end:.1f} s after the point; the point may be cut off")
            if have_ffmpeg and c.get("src"):
                for t in sorted({0.0, 0.5, float(serve)}):
                    sd = frame_spread(DATA.parent / c["src"], t)
                    if sd < MIN_FRAME_SPREAD:
                        problems.append(f"{name}: the frame at {t:.1f} s looks blank or dark (spread {sd:.0f})")
            for n in c["notes"]:
                if not n.get("hidden") and not (serve - NOTE_SLACK <= n["start"] <= end + NOTE_SLACK):
                    problems.append(f"{name}: note '{n.get('label')}' at {n['start']} s is outside the rally ({serve}-{end} s)")
    for p in problems:
        print("CLIP CHECK:", p)
    print(f"{len(problems)} problem(s)")
    return 1 if problems else 0


if __name__ == "__main__":
    sys.exit(main())
