# film.93.fyi: Film Room

Pickleball clips with timed coaching notes. Static site; all data is JSON.

## Files
- `public/data/sessions.json`: list of sessions `{id, date, title, file}`.
- `public/data/<date>.json`: one session (clips, notes, drills). Schema below.
- `public/data/tags.json`: the shared tag list (id, name, cue). Notes must use these ids so the Themes page can track them across sessions.
- `public/clips/<date>/cNN.mp4` + `cNN.jpg`: compressed clips and posters (720p h264, faststart, no audio).

## Session schema
```json
{"id":"2026-12-19","date":"2026-12-19","title":"Dec 19 session","conditions":"...","source":"...","summary":"...",
 "drills":[{"name":"...","minutes":7,"tag":"compact-volley","how":"...","clips":[9,10]}],
 "clips":[{"id":"c01","n":1,"title":"...","focus":"You serving","file":"original-name.mp4","src":"clips/2026-12-19/c01.mp4",
   "poster":"clips/2026-12-19/c01.jpg","duration":12.4,"fix":"...",
   "notes":[{"start":7.5,"end":8.5,"tag":"baseline-hold","verdict":"bad","label":"Post-serve creep","note":"...","fix":"..."}]}]}
```
`verdict` is `good`, `bad` or `mixed`. Times are seconds from the start of the clip.

## YouTube video
Set `"youtube": "<https url>"` in the session JSON; the intro links it (it says "coming soon" while it is null).

## Visuals
Put infographics in `public/media/<session>/` and list them under `visuals` in the session JSON. For a PDF comic: `uv run scripts/film_pdf.py <file.pdf> --session <session> --slug comic` writes page images and `pages.json`.

## Add a session
1. Give Gemini the clips with `GEMINI_PROMPT.md` (fill in what you're wearing). It returns JSON in the session shape.
2. From the repo root: `uv run scripts/film_ingest.py <folder-with-clips> --session YYYY-MM-DD`.
   It compresses each clip to `public/clips/<session>/`, saves posters, contact sheets and a manifest with exact durations in `ingest/<session>/`.
3. Save Gemini's JSON as `public/data/<session>.json` with `id`, `src` and `poster` filled from the manifest (match on file name), add a line to `sessions.json`, push to main.

## Coach page and drills

- `dossier` in a session file feeds the Coach tab (`#/coach`): `wins`, `fixes` (with `cue` and `clips`), `log` (clip number to `[shot type, result, role]`), `endcards` (optional hand-written bullets per clip; otherwise built from the notes) and `library` (source titles only).
- The habit grid is computed from each clip's timed notes, so it updates when notes change.
- Drills take optional `source` and `fixes`. Ticks and court notes are saved in the browser (localStorage), per session and per day.

## Sessions with more than one player (Dec 20)

- `players` maps a key (`karl`, `afonso`) to a display name and what they wore. Each note has `player`.
- Filter links: `#/?s=2026-12-20&player=afonso` (also works on `#/drills`, `#/coach` and rally pages). `player=all` clears it.
- Rallies keep `orig` (seconds in the full video) and `cut_start`; each note keeps `t` (seconds in the full video) and `start` (seconds in the rally clip, `t - cut_start`). If the cuts use different start times, update `cut_start` and recompute `start`/`end`.
- Videos go in `clips/2026-12-20/dec20-rNN.mp4` (posters `.jpg`); set `src`/`poster` once they exist. `src_planned` holds the expected path.
- Pose stills: `clips/2026-12-20/overlays/overlay-<player>-<t:05.1f>.jpg`, shown under the note when the file exists.
