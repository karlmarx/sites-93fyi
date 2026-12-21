# /// script
# requires-python = ">=3.14"
# dependencies = ["pillow==11.3.0"]
# ///
"""Deterministic serve-review pipeline for rogerserve.93.fyi.

Everything is mechanical except one hand-edited file per session, ``serves.toml``,
which records the judgment calls: which frames bracket contact, where the wrist,
paddle head and ball are on those frames, and the verdict. Same inputs plus the
same ``serves.toml`` always give byte-identical outputs.

Full-res PNG frames are cached in ~/.cache/serve_pipeline/<session>/ (large, disposable).

Session folder layout (one folder per filming session)::

    <session>/
      src/            source clips (copied in by ``ingest``)
      clips.json      probe data, hashes and extract-to-full-clip matches
      review/         numbered overview grids and strips, to find contact by eye
      serves.toml     THE ONLY HAND-EDITED FILE ([[serve]] = volley, [[drop_serve]] = drop)
      out/            contact sheets, GIFs, serves.json (for the site)

Commands (run with ``uv run serve_pipeline.py <command> ...``)::

    ingest  SESSION CLIP...           copy clips, probe, overview grids, find extracts
    strip   SESSION CLIP FROM TO      numbered full-res strip of frames FROM..TO
    zoom    SESSION CLIP F1 [F2...]   zoomed crops with a pixel ruler, to place marks
    build   SESSION                   sheets, GIFs and serves.json from serves.toml
    publish SESSION SITE_DIR          copy outputs into SITE_DIR/public/sessions/<id>/
"""

import hashlib
import json
import re
import shutil
import subprocess
import sys
import tomllib
from pathlib import Path

from PIL import Image, ImageDraw, ImageFont

# ---- fixed settings: change only on purpose, then rebuild every session ----
OVERVIEW_TILES = 24  # tiles per overview grid
OVERVIEW_W = 480  # tile width in overview grids
STRIP_COLS = 6
STRIP_W = 500
GIF_W = 300  # GIF frame width in px (phone friendly)
GIF_COLORS = 48
GIF_MS = 125  # per frame: 60 fps shown at 8 fps = 7.5x slower
GIF_MS_CONTACT = 600  # hold on the two frames that bracket contact
GIF_MS_MARKED = 1500  # extra hold on frames that carry marks
DROP_GIF_W = 220  # drop-serve addendum GIFs are smaller
SHEET_BEFORE, SHEET_AFTER = 2, 1  # frames around the contact pair on the sheet
DEFAULT_CROP = (560, 300, 1260, 1000)  # x0, y0, x1, y1 in full-res pixels
EXTRACT_MATCH_MAX = 6.0  # mean abs diff (0-255) to call a frame a match
COL = {"wrist": (255, 70, 70), "paddle_head": (60, 200, 255), "ball": (255, 230, 0)}
NAMES = {"wrist": "wrist", "paddle_head": "paddle head", "ball": "ball"}
FONT_PATH = "/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf"
UPLOAD_PREFIX = re.compile(r"^[0-9a-f]{8}-")


def font(size: int) -> ImageFont.FreeTypeFont:
    """Load the fixed font at a size (falls back to Pillow's default)."""
    if Path(FONT_PATH).exists():
        return ImageFont.truetype(FONT_PATH, size)
    return ImageFont.load_default(size)


def run(cmd: list[str]) -> str:
    """Run a command, raise on failure, return stdout."""
    return subprocess.run(cmd, check=True, capture_output=True, text=True).stdout


def sha256(p: Path) -> str:
    """Hex SHA-256 of a file."""
    h = hashlib.sha256()
    with p.open("rb") as f:
        for chunk in iter(lambda: f.read(1 << 20), b""):
            h.update(chunk)
    return h.hexdigest()


def probe(p: Path) -> dict:
    """Frame rate, exact frame count, duration and size of a clip."""
    j = json.loads(run(["ffprobe", "-v", "error", "-select_streams", "v:0", "-count_frames",
                        "-show_entries", "stream=width,height,r_frame_rate,nb_read_frames",
                        "-show_entries", "format=duration", "-of", "json", str(p)]))
    s = j["streams"][0]
    num, den = (int(x) for x in s["r_frame_rate"].split("/"))
    return {"width": s["width"], "height": s["height"], "fps": round(num / den, 3),
            "frames": int(s["nb_read_frames"]), "duration_s": round(float(j["format"]["duration"]), 3)}


FRAME_CACHE = Path.home() / ".cache" / "serve_pipeline"  # big PNGs stay out of the shared folder


def frames_dir(session: Path, clip: str) -> Path:
    return FRAME_CACHE / session.resolve().name / clip


def extract(session: Path, clip: str, a: int, b: int) -> None:
    """Cache full-res PNGs f###.png for frames a..b of a clip."""
    d = frames_dir(session, clip)
    d.mkdir(parents=True, exist_ok=True)
    if all((d / f"f{i:04d}.png").exists() for i in range(a, b + 1)):
        return
    tmp = d / "_tmp"
    shutil.rmtree(tmp, ignore_errors=True)
    tmp.mkdir()
    run(["ffmpeg", "-v", "error", "-y", "-i", str(session / "src" / f"{clip}.mp4"),
         "-vf", f"select='between(n\\,{a}\\,{b})'", "-fps_mode", "passthrough",
         "-start_number", str(a), str(tmp / "f%04d.png")])
    for f in sorted(tmp.iterdir()):
        f.replace(d / f.name)
    tmp.rmdir()


def frame(session: Path, clip: str, n: int) -> Image.Image:
    extract(session, clip, n, n)
    return Image.open(frames_dir(session, clip) / f"f{n:04d}.png").convert("RGB")


def tag(im: Image.Image, text: str, size: int, color=(255, 255, 0)) -> None:
    """Black caption box in the top-left corner."""
    d = ImageDraw.Draw(im)
    f = font(size)
    d.rectangle((0, 0, d.textlength(text, font=f) + 2 * (size // 3), size + size // 2), fill="black")
    d.text((size // 3, size // 5), text, fill=color, font=f)


def tile(images: list[Image.Image], cols: int) -> Image.Image:
    w, h = images[0].size
    rows = -(-len(images) // cols)
    out = Image.new("RGB", (w * cols, h * rows), "black")
    for i, im in enumerate(images):
        out.paste(im, ((i % cols) * w, (i // cols) * h))
    return out


def thumbs(clip_path: Path) -> list[Image.Image]:
    """All frames of a clip at 32x18 grayscale, for extract matching."""
    raw = subprocess.run(["ffmpeg", "-v", "error", "-i", str(clip_path), "-vf", "scale=32:18,format=gray",
                          "-f", "rawvideo", "-"], check=True, capture_output=True).stdout
    n = 32 * 18
    return [Image.frombytes("L", (32, 18), raw[i:i + n]) for i in range(0, len(raw), n)]


def small_frames(clip_path: Path, nums: list[int], w: int, W: int, H: int) -> list[Image.Image]:
    """Selected frames scaled to width w, decoded in one ffmpeg pass, not cached."""
    h = round(H * w / W / 2) * 2
    sel = "+".join(f"eq(n\\,{i})" for i in nums)
    raw = subprocess.run(["ffmpeg", "-v", "error", "-i", str(clip_path), "-vf",
                          f"select='{sel}',scale={w}:{h}:flags=lanczos,format=rgb24",
                          "-fps_mode", "passthrough", "-f", "rawvideo", "-"],
                         check=True, capture_output=True).stdout
    sz = w * h * 3
    return [Image.frombytes("RGB", (w, h), raw[i:i + sz]) for i in range(0, len(raw), sz)]


def diff(a: Image.Image, b: Image.Image) -> float:
    pa, pb = a.tobytes(), b.tobytes()
    return sum(abs(x - y) for x, y in zip(pa, pb)) / len(pa)


# ---------------------------------------------------------------- commands
def cmd_ingest(session: Path, clips: list[str]) -> None:
    """Copy clips in, probe them, write overview grids, match extracts to full clips."""
    src = session / "src"
    src.mkdir(parents=True, exist_ok=True)
    (session / "review").mkdir(exist_ok=True)
    for c in clips:
        p = Path(c)
        dest = src / UPLOAD_PREFIX.sub("", p.name)
        if not dest.exists():
            shutil.copy2(p, dest)
    info = {}
    for p in sorted(src.glob("*.mp4")):
        info[p.stem] = probe(p) | {"sha256": sha256(p)}
    # Extract matching: a short clip whose first frame matches a frame of a longer clip.
    th = {k: thumbs(src / f"{k}.mp4") for k in info}
    # Same footage saved twice (e.g. a re-export under another file name): every probe frame
    # matches. The copy named in serves.toml is kept; otherwise the first name in sort order.
    cfg = load_cfg(session, required=False)
    named = {s["clip"] for s in cfg.get("serve", []) + cfg.get("drop_serve", [])}
    for k in info:
        info[k]["extract_of"] = None
        info[k]["duplicate_of"] = None
    for k in sorted(info):
        for other in sorted(info):
            if other == k or info[other]["duplicate_of"] or info[other]["frames"] != info[k]["frames"]:
                continue
            n = info[k]["frames"]
            if all(diff(th[k][i], th[other][i]) <= EXTRACT_MATCH_MAX for i in (0, n // 2, n - 1)):
                keep = min((c for c in (k, other) if c in named), default=min(k, other))
                drop = other if keep == k else k
                info[drop]["duplicate_of"] = keep
                break
    for k in info:
        if info[k]["duplicate_of"]:
            continue
        for other in sorted(info, key=lambda o: (-info[o]["frames"], o)):
            if other == k or info[other]["duplicate_of"] or info[other]["frames"] <= info[k]["frames"]:
                continue
            scores = [diff(th[k][0], t) for t in th[other]]
            best = min(range(len(scores)), key=scores.__getitem__)
            if scores[best] <= EXTRACT_MATCH_MAX:
                info[k]["extract_of"] = {"clip": other, "offset": best, "score": round(scores[best], 2)}
                break
    (session / "clips.json").write_text(json.dumps(info, indent=2, sort_keys=True) + "\n")
    for k, v in info.items():
        n = v["frames"]
        step = max(1, -(-n // OVERVIEW_TILES))
        nums = list(range(0, n, step))
        ims = small_frames(src / f"{k}.mp4", nums, OVERVIEW_W, v["width"], v["height"])
        for i, im in zip(nums, ims):
            tag(im, str(i), 28)
        tile(ims, 6).save(session / "review" / f"{k}-overview.jpg", quality=85)
    print(json.dumps(info, indent=2))


def crop_for(cfg: dict, serve: dict | None = None) -> tuple[int, int, int, int]:
    c = (serve or {}).get("crop") or cfg.get("crop") or DEFAULT_CROP
    return tuple(c)


def cmd_strip(session: Path, clip: str, a: int, b: int, crop=None) -> Path:
    """Numbered strip of frames a..b, cropped, for finding contact by eye."""
    cfg = load_cfg(session, required=False)
    box = tuple(crop) if crop else crop_for(cfg)
    extract(session, clip, a, b)
    ims = []
    for i in range(a, b + 1):
        im = frame(session, clip, i).crop(box)
        im = im.resize((STRIP_W, round(im.height * STRIP_W / im.width)), Image.LANCZOS)
        tag(im, str(i), 30)
        ims.append(im)
    out = session / "review" / f"{clip}-strip-{a}-{b}.jpg"
    out.parent.mkdir(exist_ok=True)
    tile(ims, STRIP_COLS).save(out, quality=85)
    print(out)
    return out


def cmd_zoom(session: Path, clip: str, nums: list[int]) -> Path:
    """Crops with a pixel ruler in full-res coordinates, to read off mark positions."""
    cfg = load_cfg(session, required=False)
    x0, y0, x1, y1 = crop_for(cfg)
    # zoom on the middle of the crop where the hitting zone is
    box = (x0 + 90, y0 + 80, x0 + 590, y0 + 530)
    ims = []
    for n in nums:
        im = frame(session, clip, n).crop(box)
        d = ImageDraw.Draw(im)
        f = font(14)
        for y in range(0, im.height, 50):
            d.line((0, y, 10, y), fill="red", width=2)
            d.text((12, y - 7), str(box[1] + y), fill="red", font=f)
        for x in range(0, im.width, 50):
            d.line((x, 0, x, 10), fill="red", width=2)
            d.text((x - 10, 12), str(box[0] + x), fill="red", font=f)
        tag(im, str(n), 24)
        ims.append(im)
    out = session / "review" / f"{clip}-zoom-{'-'.join(map(str, nums))}.png"
    tile(ims, len(ims)).save(out)
    print(out)
    return out


def load_cfg(session: Path, required: bool = True) -> dict:
    p = session / "serves.toml"
    if not p.exists():
        if required:
            sys.exit(f"missing {p}: copy serves.example.toml and fill it in")
        return {}
    return tomllib.loads(p.read_text())


def draw_marks(im: Image.Image, marks: dict, box: tuple, scale: float, offsets: dict) -> None:
    """Draw wrist line, paddle-head line and labelled rings (full-res coords in marks)."""
    d = ImageDraw.Draw(im)
    pts = {k: ((x - box[0]) * scale, (y - box[1]) * scale) for k, (x, y) in marks.items()}
    lw = max(2, round(3 * scale))
    if "wrist" in pts:
        wx, wy = pts["wrist"]
        d.line((wx - 60 * scale, wy, wx + 160 * scale, wy), fill=COL["wrist"], width=lw)  # wrist height
        if "paddle_head" in pts:
            d.line((wx, wy, *pts["paddle_head"]), fill="white", width=lw)
    r = 11 * scale
    f = font(max(11, round(22 * scale)))
    for k, (x, y) in pts.items():
        d.ellipse((x - r, y - r, x + r, y + r), outline=COL[k], width=max(2, round(4 * scale)))
        name = NAMES[k]
        dx, dy = offsets.get(k, (0, 0))
        if k == "wrist":
            tx = x - r - 4 - d.textlength(name, font=f)
        else:
            tx = x + r + 4
        d.text((tx + dx * scale, y - r + dy * scale), name, fill=COL[k], font=f,
               stroke_width=2, stroke_fill="black")


def serve_marks(serve: dict) -> dict[int, dict]:
    return {int(k): {m: tuple(v) for m, v in vals.items()} for k, vals in serve.get("marks", {}).items()}


def global_palette(frames: list[Image.Image]) -> Image.Image:
    """One fixed palette for a whole GIF, built from a deterministic sample of its frames."""
    w, h = frames[0].size
    sample = frames[:: max(1, len(frames) // 8)]
    mont = Image.new("RGB", (w, h * len(sample)))
    for i, f in enumerate(sample):
        mont.paste(f, (0, i * h))
    return mont.quantize(colors=GIF_COLORS, method=Image.Quantize.MEDIANCUT, dither=Image.Dither.NONE)


def cmd_build(session: Path) -> None:
    """Contact sheets, GIFs and serves.json from serves.toml."""
    cfg = load_cfg(session)
    out = session / "out"
    out.mkdir(exist_ok=True)
    clips = json.loads((session / "clips.json").read_text())
    data = {k: cfg.get(k) for k in ("id", "title", "date", "player", "camera_note", "summary")}
    data["serves"] = []
    data["drop_serves"] = []
    for s in cfg.get("drop_serve", []):
        build_drop(session, cfg, s, out, clips, data)
    for s in cfg["serve"]:
        if s.get("kind", "volley") != "volley":
            sys.exit(f"{s['id']}: [[serve]] is for volley serves; put drop serves under [[drop_serve]]")
        sid, clip = s["id"], s["clip"]
        box = crop_for(cfg, s)
        p0, p1 = s["contact"]
        g0, g1 = s["gif"]
        marks = serve_marks(s)
        offs = {k: tuple(v) for k, v in s.get("label_offset", {}).items()}
        extract(session, clip, min(g0, p0 - SHEET_BEFORE), max(g1, p1 + SHEET_AFTER))
        # contact sheet
        tiles = []
        for n in range(p0 - SHEET_BEFORE, p1 + SHEET_AFTER + 1):
            im = frame(session, clip, n).crop(box)
            if n in marks:
                draw_marks(im, marks[n], box, 1.0, offs)
            txt = f"frame {n}"
            if n == p0:
                txt += "  just before contact"
            if n == p1:
                txt += "  contact or just after"
            tag(im, txt, 26, (255, 90, 90) if n in (p0, p1) else (255, 255, 0))
            tiles.append(im)
        sheet = tile(tiles, len(tiles))
        head = Image.new("RGB", (sheet.width, 56), "black")
        ImageDraw.Draw(head).text((12, 12), f"{s['label']}  |  {clip} ({clips[clip]['fps']:g} fps)  |  {s['verdict_text']}",
                                  fill="white", font=font(28))
        full = Image.new("RGB", (sheet.width, sheet.height + 56), "black")
        full.paste(head, (0, 0))
        full.paste(sheet, (0, 56))
        full.save(out / f"{sid}-sheet.jpg", quality=86, optimize=True)
        web = full.resize((1600, round(full.height * 1600 / full.width)), Image.LANCZOS)
        web.save(out / f"{sid}-sheet-web.jpg", quality=82, optimize=True)
        # contact frame stills for the page (the marked frames)
        stills = []
        for n in sorted(marks):
            im = frame(session, clip, n).crop(box)
            draw_marks(im, marks[n], box, 1.0, offs)
            tag(im, f"frame {n}", 26, (255, 90, 90))
            im = im.resize((560, round(im.height * 560 / im.width)), Image.LANCZOS)
            name = f"{sid}-f{n}.jpg"
            im.save(out / name, quality=84, optimize=True)
            stills.append({"frame": n, "file": name})
        # GIF
        sc = GIF_W / (box[2] - box[0])
        gframes, durs = [], []
        for n in range(g0, g1 + 1):
            im = frame(session, clip, n).crop(box)
            im = im.resize((GIF_W, round(im.height * sc)), Image.LANCZOS)
            if n in marks:
                draw_marks(im, marks[n], box, sc, offs)
            hit = n in (p0, p1)
            tag(im, f"{n}" + ("  CONTACT" if hit else ""), 16, (255, 90, 90) if hit else (255, 255, 0))
            gframes.append(im)
            durs.append(GIF_MS_MARKED if n in marks else (GIF_MS_CONTACT if hit else GIF_MS))
        pal = global_palette(gframes)
        q = [f.quantize(palette=pal, dither=Image.Dither.NONE) for f in gframes]
        q[0].save(out / f"{sid}.gif", save_all=True, append_images=q[1:], duration=durs, loop=0,
                  optimize=False, disposal=1)
        data["serves"].append({
            "id": sid, "label": s["label"], "clip": clip, "also_in": s.get("also_in", []),
            "kind": "volley", "verdict": s["verdict"], "verdict_text": s["verdict_text"],
            "contact_frames": [p0, p1], "checks": s.get("checks", {}), "note": s.get("note", ""),
            "gif": f"{sid}.gif", "sheet": f"{sid}-sheet-web.jpg", "stills": stills,
            "fps": clips[clip]["fps"],
        })
        print("built", sid)
    data["no_serve_clips"] = cfg.get("no_serve_clips", [])
    (out / "serves.json").write_text(json.dumps(data, indent=2) + "\n")


def build_drop(session: Path, cfg: dict, s: dict, out: Path, clips: dict, data: dict) -> None:
    """Drop serve: release-to-bounce GIF and the drop check only (no swing marks, no sheet)."""
    sid, clip = s["id"], s["clip"]
    box = crop_for(cfg, s)
    g0, g1 = s["gif"]
    rel, bounce = s["release"], s.get("bounce")
    extract(session, clip, g0, g1)
    w = DROP_GIF_W
    sc = w / (box[2] - box[0])
    gframes, durs = [], []
    for n in range(g0, g1 + 1):
        im = frame(session, clip, n).crop(box)
        im = im.resize((w, round(im.height * sc)), Image.LANCZOS)
        key = n in (rel, bounce)
        txt = f"{n}" + ("  RELEASE" if n == rel else "") + ("  BOUNCE" if n == bounce else "")
        tag(im, txt, 16, (255, 90, 90) if key else (255, 255, 0))
        gframes.append(im)
        durs.append(GIF_MS_CONTACT if key else GIF_MS)
    pal = global_palette(gframes)
    q = [f.quantize(palette=pal, dither=Image.Dither.NONE) for f in gframes]
    q[0].save(out / f"{sid}.gif", save_all=True, append_images=q[1:], duration=durs, loop=0,
              optimize=False, disposal=1)
    data["drop_serves"].append({
        "id": sid, "label": s["label"], "clip": clip, "also_in": s.get("also_in", []),
        "verdict": s["verdict"], "verdict_text": s["verdict_text"], "release_frame": rel,
        "bounce_frame": bounce, "checks": s.get("checks", {}), "gif": f"{sid}.gif",
        "fps": clips[clip]["fps"],
    })
    print("built", sid, "(drop)")


def cmd_publish(session: Path, site: Path) -> None:
    """Copy outputs into the site and update its sessions index."""
    data = json.loads((session / "out" / "serves.json").read_text())
    sid = data["id"]
    dest = site / "public" / "sessions" / sid
    shutil.rmtree(dest, ignore_errors=True)
    dest.mkdir(parents=True)
    names = {"serves.json"}
    for s in data["serves"]:
        names |= {s["gif"], s["sheet"], *(st["file"] for st in s["stills"])}
    for s in data.get("drop_serves", []):
        names.add(s["gif"])
    for n in sorted(names):
        shutil.copy2(session / "out" / n, dest / n)
    idx_p = site / "public" / "sessions.json"
    idx = json.loads(idx_p.read_text()) if idx_p.exists() else []
    idx = [e for e in idx if e["id"] != sid] + [{"id": sid, "title": data["title"], "date": data["date"]}]
    idx.sort(key=lambda e: e["date"], reverse=True)
    idx_p.write_text(json.dumps(idx, indent=2) + "\n")
    print("published", sid, "->", dest)


def main(argv: list[str]) -> None:
    if len(argv) < 2:
        sys.exit(__doc__)
    c, session = argv[0], Path(argv[1])
    match c:
        case "ingest":
            cmd_ingest(session, argv[2:])
        case "strip":
            cmd_strip(session, argv[2], int(argv[3]), int(argv[4]))
        case "zoom":
            cmd_zoom(session, argv[2], [int(x) for x in argv[3:]])
        case "build":
            cmd_build(session)
        case "publish":
            cmd_publish(session, Path(argv[2]))
        case _:
            sys.exit(__doc__)


if __name__ == "__main__":
    main(sys.argv[1:])
