# rogerserve.93.fyi: Roger's serve, frame by frame

Public, noindex page. Each filming session leads with the **volley serves**: a slow
GIF loop, the marked contact frame(s), and a plain-words verdict on the volley-serve
rules (paddle head below the wrist, contact below the navel, upward swing).

**Drop serves** have no swing rules, so they always render as a short addendum at
the bottom of the session: a small release-to-bounce GIF and the drop check only
(let go from the hand at any height, not tossed up or thrown down, no spin added).
No swing marks or contact sheets are made for them. In `serves.toml`, volley serves
go in `[[serve]]` blocks and drop serves in `[[drop_serve]]` blocks.

`public/index.html` renders whatever is listed in `public/sessions.json`; each
session lives in `public/sessions/<id>/` (serves.json, GIFs, stills, sheets).
`tools/` is not served.

## Add a new session (same steps every time)

Needs ffmpeg, uv. All output is deterministic: the same clips and the same
`serves.toml` give byte-identical files.

```bash
P=sites/rogerserve/tools/serve_pipeline.py
S=~/serves/2027-01-04   # one LOCAL folder per filming day (network folders can serve stale reads)

# 1. Copy clips in, probe them, make numbered overview grids (review/),
#    and detect short extracts cut from longer clips and re-saved duplicates (clips.json).
uv run $P ingest $S ~/Downloads/PXL_*.mp4

# 2. Look at review/*-overview.jpg, find each serve, then zoom in:
uv run $P strip $S PXL_... 140 160     # numbered strip, find the contact pair
uv run $P zoom  $S PXL_... 153 154     # pixel ruler, read wrist/paddle/ball x,y

# 3. Copy tools/serves.example.toml to $S/serves.toml and fill it in
#    (volley: contact frames, marks, verdict; drop: release and bounce frames,
#    drop check). This is the only judgment step.

# 4. Build and publish into the site, then commit and open a PR.
uv run $P build   $S
uv run $P publish $S sites/rogerserve
cp $S/serves.toml sites/rogerserve/tools/sessions/<id>.serves.toml
cp $S/clips.json  sites/rogerserve/tools/sessions/<id>.clips.json
```

Fixed settings (GIF width 300 px, 48 colours, 8 fps playback, crop, holds on
contact) are constants at the top of `serve_pipeline.py`. Change them on purpose
and rebuild every session.

Full-res frames are cached in `~/.cache/serve_pipeline/<session>/` (large, safe
to delete). Source clips are not stored in the repo.

## Sessions
- `2026-12-21`: 9 clips at 60 fps (2 trimmed extracts, 2 re-saved duplicates). 4 volley serves, all legal; 1 drop serve (legal drop, in the addendum).
