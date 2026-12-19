You are an expert pickleball coach reviewing video of me playing doubles. I'm attaching several short clips (usually 10 to 20 seconds each). I am the player in [WHAT I'M WEARING TODAY].

Your output feeds a web app that plays each clip and pops up your notes at the exact second they happen, so the file names, durations and timestamps must be exact.

Step 1. List every attached clip in upload order with its exact file name, character for character (for example PXL_20261219_124847694~6.mp4), and its exact length in seconds to one decimal place. Do not rename, renumber or merge clips. If you can't read a file's length, write null instead of guessing.

Step 2. Review each clip. For every moment worth coaching, good or bad, give the start and end time in seconds from the start of that clip (one decimal place, end must be no later than the clip's length). Prefer specific 0.5 to 2 second windows over long ranges. Mark what I did well as well as what to fix, aiming for at least one good moment per clip when there is one.

Step 3. Tag every note with exactly one of these tag ids, and use no others:
waist-hinge, stance-width, split-step, baseline-hold, paddle-ready, compact-volley, lob-footwork, overhead, serve, third-shot, return, transition, wind, etiquette

Step 4. Return ONLY one JSON object, with no text before or after it and no code fences, in exactly this shape:

{
  "date": "YYYY-MM-DD",
  "title": "Mon D session",
  "conditions": "wind, sun, court surface, anything that affected play",
  "summary": "Two sentences on the biggest themes across all clips.",
  "clips": [
    {
      "n": 1,
      "file": "exact file name from Step 1",
      "duration": 12.4,
      "title": "Short title, 3 to 6 words",
      "focus": "What I'm doing in this clip, e.g. You serving, You returning, You at the kitchen line",
      "fix": "The one most important fix for this clip, one sentence.",
      "notes": [
        {
          "start": 7.5,
          "end": 8.5,
          "tag": "baseline-hold",
          "verdict": "bad",
          "label": "Post-serve creep",
          "note": "What happened, one plain sentence.",
          "fix": "What to do instead, one plain sentence, or empty string for good moments."
        }
      ]
    }
  ],
  "drills": [
    {
      "name": "Drill name",
      "minutes": 8,
      "tag": "split-step",
      "how": "How to run it, two sentences at most.",
      "clips": [1, 4]
    }
  ]
}

Rules:
- verdict is "good", "bad" or "mixed".
- label is 2 to 5 words. note and fix are one sentence each, plain language, no jargon without explanation.
- Every clip from Step 1 must appear in "clips", in the same order, even if it has only one note.
- drills: 3 or 4 drills totaling about 30 minutes, each pointing at the clip numbers it fixes.
- Double check before answering: every file name matches Step 1 exactly, every end time is within that clip's duration, every tag is from the list, and the JSON is valid.
