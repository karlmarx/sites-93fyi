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

## Add a session
1. Run the Gemini prompt (kept in the pickleball-video-review channel) with the new clips; it returns JSON in this shape.
2. Compress clips: `ffmpeg -i in.mp4 -vf "scale=-2:720" -c:v libx264 -crf 26 -preset slow -an -movflags +faststart cNN.mp4`
3. Add the session file, add a line to `sessions.json`, push to main.
