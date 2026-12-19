# /// script
# requires-python = ">=3.12"
# dependencies = ["pymupdf>=1.24"]
# ///
"""Turn a PDF (for example a Gemini comic) into page images for film.93.fyi.

Usage (from the repo root):
    uv run scripts/film_pdf.py <file.pdf> --session 2026-12-19 --slug comic

Writes sites/film/public/media/<session>/<slug>/page-01.jpg ... and pages.json.
The PDF itself is not copied (Cloudflare serves files up to 25 MB).
"""

from __future__ import annotations

import argparse
import json
import sys
from pathlib import Path

import pymupdf

REPO = Path(__file__).resolve().parent.parent
MAX_WIDTH = 1400


def main() -> int:
    """Renders every page of the PDF to a JPEG.

    Returns:
        Process exit code.
    """
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("pdf", type=Path)
    ap.add_argument("--session", default="2026-12-19")
    ap.add_argument("--slug", default="comic")
    a = ap.parse_args()

    out = REPO / "sites/film/public/media" / a.session / a.slug
    out.mkdir(parents=True, exist_ok=True)
    doc = pymupdf.open(a.pdf)
    pages = []
    total = 0
    for i, page in enumerate(doc, 1):
        zoom = min(4.0, MAX_WIDTH / page.rect.width)
        pix = page.get_pixmap(matrix=pymupdf.Matrix(zoom, zoom), alpha=False)
        name = f"page-{i:02d}.jpg"
        pix.save(out / name, jpg_quality=80)
        size = (out / name).stat().st_size
        total += size
        pages.append({"src": f"media/{a.session}/{a.slug}/{name}", "width": pix.width, "height": pix.height})
        print(f"page {i}: {pix.width}x{pix.height}, {size / 1e3:.0f} KB")
    (out / "pages.json").write_text(json.dumps({"title": doc.metadata.get("title") or a.pdf.stem, "pages": pages}, indent=1))
    print(f"Done: {len(pages)} pages, {total / 1e6:.1f} MB in {out}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
