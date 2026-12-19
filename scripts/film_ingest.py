# /// script
# requires-python = ">=3.12"
# dependencies = ["imageio-ffmpeg>=0.5"]
# ///
"""Prepare pickleball clips for film.93.fyi.

Compresses each clip to a small web MP4 (720p, h264, faststart), saves a poster
frame, a one-frame-per-second contact sheet for matching clips to coaching notes,
and a manifest with each file's exact duration.

Usage (from the repo root):
    uv run scripts/film_ingest.py <folder-with-clips> [--session 2026-12-19]

Outputs:
    sites/film/public/clips/<session>/<slug>.mp4 and <slug>.jpg  (served by the site)
    sites/film/ingest/<session>/manifest.json and sheet-<slug>.jpg (not served)
Originals are never changed.
"""

from __future__ import annotations

import argparse
import json
import re
import subprocess
import sys
from pathlib import Path

import imageio_ffmpeg

FFMPEG = imageio_ffmpeg.get_ffmpeg_exe()
VIDEO_EXT = {".mp4", ".mov", ".m4v", ".webm", ".mkv"}
REPO = Path(__file__).resolve().parent.parent


def run(args: list[str]) -> subprocess.CompletedProcess[str]:
    """Runs ffmpeg quietly and returns the finished process.

    Args:
        args: Arguments after the ffmpeg executable.

    Returns:
        The completed process, with stderr captured as text.
    """
    return subprocess.run([FFMPEG, "-hide_banner", *args], capture_output=True, text=True, check=False)


def probe(path: Path) -> dict[str, object]:
    """Reads duration, size, and creation time from ffmpeg's banner.

    Args:
        path: The video file.

    Returns:
        A dict with duration (seconds), width, height and created (or None).
    """
    err = run(["-i", str(path)]).stderr
    m = re.search(r"Duration: (\d+):(\d+):(\d+(?:\.\d+)?)", err)
    dur = int(m[1]) * 3600 + int(m[2]) * 60 + float(m[3]) if m else None
    wh = re.search(r"Video:.*?(\d{3,5})x(\d{3,5})", err)
    ct = re.search(r"creation_time\s*:\s*(\S+)", err)
    rot = re.search(r"rotation of (-?\d+(?:\.\d+)?)|rotate\s*:\s*(-?\d+)", err)
    return {
        "duration": round(dur, 2) if dur else None,
        "width": int(wh[1]) if wh else None,
        "height": int(wh[2]) if wh else None,
        "rotation": (rot[1] or rot[2]) if rot else None,
        "created": ct[1] if ct else None,
    }


def slugify(name: str) -> str:
    """Makes a URL-safe file stem.

    Args:
        name: The original file name.

    Returns:
        Lowercase letters, digits and dashes only.
    """
    return re.sub(r"[^a-z0-9]+", "-", Path(name).stem.lower()).strip("-")


def main() -> int:
    """Processes every video in the input folder.

    Returns:
        Process exit code.
    """
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("folder", type=Path)
    ap.add_argument("--session", default="2026-12-19")
    a = ap.parse_args()

    clips = sorted(p for p in a.folder.iterdir() if p.suffix.lower() in VIDEO_EXT)
    if not clips:
        print(f"No videos found in {a.folder}")
        return 1
    pub = REPO / "sites/film/public/clips" / a.session
    ing = REPO / "sites/film/ingest" / a.session
    pub.mkdir(parents=True, exist_ok=True)
    ing.mkdir(parents=True, exist_ok=True)

    manifest = []
    for i, src in enumerate(clips, 1):
        info = probe(src)
        slug = slugify(src.name)
        out = pub / f"{slug}.mp4"
        print(f"[{i}/{len(clips)}] {src.name}  {info['duration']}s  {info['width']}x{info['height']}")
        r = run(
            [
                "-y",
                "-i",
                str(src),
                "-map_metadata",
                "-1",
                "-vf",
                "scale='if(gt(iw,ih),-2,min(720,iw))':'if(gt(iw,ih),min(720,ih),-2)'",
                "-c:v",
                "libx264",
                "-preset",
                "slow",
                "-crf",
                "26",
                "-pix_fmt",
                "yuv420p",
                "-c:a",
                "aac",
                "-b:a",
                "64k",
                "-ac",
                "1",
                "-movflags",
                "+faststart",
                str(out),
            ]
        )
        if r.returncode:
            print(r.stderr[-800:])
            return 2
        run(["-y", "-ss", "1", "-i", str(out), "-frames:v", "1", "-vf", "scale=480:-2", "-q:v", "4", str(pub / f"{slug}.jpg")])
        run(
            [
                "-y",
                "-i",
                str(out),
                "-vf",
                "fps=1,scale=320:-2,tile=5x4",
                "-frames:v",
                "1",
                "-q:v",
                "5",
                str(ing / f"sheet-{slug}.jpg"),
            ]
        )
        manifest.append(
            {
                "order": i,
                "file": src.name,
                "slug": slug,
                "src": f"clips/{a.session}/{slug}.mp4",
                "poster": f"clips/{a.session}/{slug}.jpg",
                **info,
                "web_bytes": out.stat().st_size,
            }
        )
    mpath = ing / "manifest.json"
    if mpath.exists():
        new = {m["file"] for m in manifest}
        old = [m for m in json.loads(mpath.read_text()) if m["file"] not in new]
        for n, m in enumerate(manifest, len(old) + 1):
            m["order"] = n
        manifest = old + manifest
    mpath.write_text(json.dumps(manifest, indent=1))
    total = sum(m.get("web_bytes", 0) for m in manifest) / 1e6
    print(f"Done: {len(manifest)} clips, {total:.1f} MB for the web. Manifest: {ing / 'manifest.json'}")
    big = [m["file"] for m in manifest if m.get("web_bytes", 0) > 24e6]
    if big:
        print("Too big for Cloudflare (25 MB per file):", ", ".join(big))
    return 0


if __name__ == "__main__":
    sys.exit(main())
