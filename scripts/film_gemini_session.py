# /// script
# requires-python = ">=3.12"
# dependencies = []
# ///
"""Turn Gemini's per-part rally JSON into a film.93.fyi session file.

Gemini reviews a long video in fixed-length parts, so its times are seconds
within each part file. This script converts them to times in the original
video, merges several pastes, sorts rallies by time, renumbers them, and writes:

    sites/film/public/data/<session>.json   the session the site reads
    sites/film/ingest/<session>/cuts.json   the cut list for the clip cutter

Notes are unchecked AI claims until the clips exist and each note is checked
against the video (see film_audit.py).

Usage (from the repo root):
    uv run scripts/film_gemini_session.py gemini-1.json [gemini-2.json ...] \
        --session 2026-12-21 --part-len 180 --pad 0.5

    Part files re-cut in halves (dec21-part2a.mp4, dec21-part2b.mp4) start at
    (n-1)*part-len and (n-1)*part-len + part-len/2.
"""

from __future__ import annotations

import argparse
import json
import re
from pathlib import Path

REPO = Path(__file__).resolve().parent.parent

MONTHS = [
    "Jan",
    "Feb",
    "Mar",
    "Apr",
    "May",
    "Jun",
    "Jul",
    "Aug",
    "Sep",
    "Oct",
    "Nov",
    "Dec",
]

# Gemini's fine-grained tags mapped to the site's 16 tag families (data/tags.json).
TAG_FAMILY = {
    "return-to-nvz-sprint": "return",
    "return-and-move": "return",
    "solid-return": "return",
    "deep-return": "return",
    "slow-return-advance": "transition",
    "baseline-hold": "baseline-hold",
    "waist-hinge": "waist-hinge",
    "compact-volley": "compact-volley",
    "big-backswing": "compact-volley",
    "high-volley-finish": "compact-volley",
    "jumping-volley": "compact-volley",
    "ready-stance": "paddle-ready",
    "low-paddle-ready": "paddle-ready",
    "middle-coverage": "kitchen-line",
    "nvz-hold": "kitchen-line",
    "nvz-drift-back": "kitchen-line",
    "reaching-dink": "reaching",
    "reaching-volley": "reaching",
    "synced-transition": "transition",
    "transition-lunge": "transition",
    "running-through-shot": "transition",
    "staggered-transition": "transition",
    "wide-locked-stance": "stance-width",
    "clean-serve": "serve",
    "clutch-serve": "serve",
    "overhead-putaway": "overhead",
    "facing-net-on-lob": "lob-footwork",
    "sideways-lob-turn": "lob-footwork",
    "late-split-step": "split-step",
    "third-shot-advance": "third-shot",
    "patient-dinking": "dinking",
}


def part_number(file_name: str) -> int:
    """Returns the part number in a name like dec21-part3.mp4.

    Args:
        file_name: The part file name Gemini reported.

    Returns:
        The 1-based part number.
    """
    m = re.search(r"part(\d+)", file_name)
    if not m:
        raise ValueError(f"no part number in {file_name!r}")
    return int(m.group(1))


def part_offset(file_name: str, part_len: float) -> float:
    """Returns where a part file starts in the original video, in seconds.

    A part re-cut in halves is named like dec21-part2a.mp4 and dec21-part2b.mp4.

    Args:
        file_name: The part file name Gemini reported.
        part_len: Length of one whole part, in seconds.

    Returns:
        The start of that file in the original video.
    """
    off = (part_number(file_name) - 1) * part_len
    half = re.search(r"part\d+([ab])\b", file_name)
    if half and half.group(1) == "b":
        off += part_len / 2
    return off


def label(tag: str) -> str:
    """Turns a tag like reaching-volley into a short label.

    Args:
        tag: Gemini's tag.

    Returns:
        A sentence-case label such as "Reaching volley".
    """
    words = tag.replace("nvz", "kitchen").split("-")
    return " ".join(words).capitalize()


def main() -> int:
    """Reads the pastes, converts times and writes the session and cut list.

    Returns:
        A process exit code.
    """
    ap = argparse.ArgumentParser(
        description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter
    )
    ap.add_argument("pastes", type=Path, nargs="+")
    ap.add_argument("--session", required=True)
    ap.add_argument("--part-len", type=float, default=180.0)
    ap.add_argument(
        "--pad",
        type=float,
        default=0.5,
        help="seconds kept before and after each rally",
    )
    ap.add_argument(
        "--cut-start",
        action="append",
        default=[],
        metavar="ID=SECONDS",
        help="where the cutter really started a clip, such as t0360=358.9",
    )
    ap.add_argument(
        "--audit",
        action="append",
        default=[],
        type=Path,
        help="audit JSON from checking the notes on video (verdicts per note, rally corrections)",
    )
    ap.add_argument(
        "--extras",
        type=Path,
        help="hand-made JSON merged into the session last (home page, drills, summaries, looks)",
    )
    args = ap.parse_args()
    audit: dict[str, dict] = {}
    corrections: dict[str, dict] = {}
    for a in args.audit:
        ad = json.loads(a.read_text())
        audit.update({r["id"]: r for r in ad.get("rallies", [])})
        corrections.update(ad.get("corrections", {}))
    fixed = {k: float(v) for k, v in (x.split("=") for x in args.cut_start)}

    players: dict[str, str] = {}
    summary: dict[str, dict] = {}
    rallies: list[dict] = []
    for p in args.pastes:
        d = json.loads(p.read_text())
        players.update(d.get("players", {}))
        summary.update(d.get("summary", {}))
        for r in d["rallies"]:
            off = part_offset(r["file"], args.part_len)
            rallies.append(
                {
                    **r,
                    "o_start": off + r["start_s"],
                    "o_end": off + r["end_s"],
                    "off": off,
                }
            )
    rallies.sort(key=lambda r: r["o_start"])
    # A rally cut by a part boundary comes as two entries: the first says "continues".
    merged: list[dict] = []
    for r in rallies:
        prev = merged[-1] if merged else None
        if prev and prev.get("continues") and r["start_s"] <= 1.0:
            for n in r["notes"]:
                prev["notes"].append({**n, "t_s": n["t_s"] + r["off"] - prev["off"]})
            prev.update(
                o_end=r["o_end"],
                outcome=r.get("outcome"),
                continues=r.get("continues", False),
            )
            prev["players_hitting"] = list(
                dict.fromkeys(
                    prev.get("players_hitting", []) + r.get("players_hitting", [])
                )
            )
            continue
        merged.append(r)
    rallies = merged

    pid = {"me": "karl"}
    names = {"karl": "Karl"}
    for k in sorted(k for k in players if k != "me"):
        pid[k] = k
        names[k] = f"Player {k.upper()}"
    sid = args.session
    short = "dec" + sid[-2:] if sid[5:7] == "12" else sid
    clips, cuts = [], []
    for i, r in enumerate(rallies, 1):
        # Named by start time in the original video, so rallies found later slot in without renames.
        rid = f"t{int(r['o_start']):04d}"
        cut_start = fixed.get(rid, max(0.0, r["o_start"] - args.pad))
        dur = round(r["o_end"] + args.pad - cut_start, 2)
        notes = []
        checked = {x["i"]: x for x in audit.get(rid, {}).get("notes", [])}
        for i_note, n in enumerate(r["notes"], 1):
            t = round(r["off"] + n["t_s"] - cut_start, 2)
            gt = n.get("tag", "")
            notes.append(
                {
                    "start": t,
                    "end": round(t + 1.0, 2),
                    "player": pid.get(n["player"], n["player"]),
                    "shot": n.get("shot", ""),
                    "tag": TAG_FAMILY.get(gt, gt),
                    "gtag": gt,
                    "verdict": n.get("verdict", "fix"),
                    "label": label(gt),
                    "note": n.get("note", ""),
                    "fix": n.get("fix", ""),
                    "t": t,
                    "unchecked": True,
                }
            )
            v = checked.get(i_note)
            if v:
                note = notes[-1]
                note["unchecked"] = False
                note["audit"] = v["verdict"] + (
                    ": " + v["reason"] if v.get("reason") else ""
                )
                if v.get("new_start") is not None:
                    note["start"] = note["t"] = round(float(v["new_start"]), 2)
                    note["end"] = round(note["start"] + 1.0, 2)
                if v.get("new_note"):
                    note["note"] = v["new_note"]
                if v.get("new_fix") is not None:
                    note["fix"] = v["new_fix"]
                if v.get("new_tag"):
                    note["gtag"] = v["new_tag"]
                    note["tag"] = TAG_FAMILY.get(v["new_tag"], v["new_tag"])
                if v.get("new_player"):
                    note["player"] = pid.get(v["new_player"], v["new_player"])
                if v.get("new_label"):
                    note["label"] = v["new_label"]
                # A fix note whose fix was dropped no longer teaches anything.
                if v["verdict"] == "hide" or (
                    note["verdict"] != "good" and not note["fix"]
                ):
                    note["hidden"] = True
        cor = corrections.get(rid, {})
        if cor.get("server"):
            r["server"] = cor["server"]
        if cor.get("outcome"):
            r["outcome"] = cor["outcome"]
        r["players_hitting"] = list(r.get("players_hitting", [])) + cor.get(
            "players_add", []
        )
        who = sorted(
            {pid.get(x, x) for x in r.get("players_hitting", [])},
            key=lambda k: (k != "karl", k),
        )
        clips.append(
            {
                "n": i,
                "id": rid,
                "title": f"Rally {i}",
                "focus": "Hitting: " + ", ".join(names.get(k, k) for k in who),
                "orig": [round(r["o_start"], 2), round(r["o_end"], 2)],
                "duration": dur,
                "players": who,
                "cut_start": round(cut_start, 2),
                "outcome": r.get("outcome"),
                "server": pid.get(r.get("server"), r.get("server")),
                "partial": bool(r.get("incomplete")),
                "src": f"clips/{sid}/{short}-{rid}.mp4",
                "poster": f"clips/{sid}/{short}-{rid}.jpg",
                "notes": notes,
            }
        )
        cuts.append(
            {
                "id": rid,
                "start": round(cut_start, 2),
                "duration": dur,
                "out": f"{short}-{rid}.mp4",
            }
        )

    session = {
        "id": sid,
        "date": sid,
        "title": f"{MONTHS[int(sid[5:7]) - 1]} {int(sid[8:])} session",
        "draft": True,
        "players": {
            k: {"name": v, "look": players.get("me" if k == "karl" else k, "")}
            for k, v in names.items()
        },
        "clips": clips,
    }
    if summary:
        session["player_summary"] = {pid.get(k, k): v for k, v in summary.items()}
    if args.extras:
        extra = json.loads(args.extras.read_text())
        for k, v in extra.get("players", {}).items():
            session["players"].setdefault(k, {}).update(v)
        session.update({k: v for k, v in extra.items() if k != "players"})
    out = REPO / "sites/film/public/data" / f"{sid}.json"
    out.write_text(json.dumps(session, indent=1, ensure_ascii=False) + "\n")
    cdir = REPO / "sites/film/ingest" / sid
    cdir.mkdir(parents=True, exist_ok=True)
    (cdir / "cuts.json").write_text(json.dumps(cuts, indent=1) + "\n")
    print(
        f"{len(clips)} rallies, {sum(len(c['notes']) for c in clips)} notes -> {out.relative_to(REPO)}"
    )
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
