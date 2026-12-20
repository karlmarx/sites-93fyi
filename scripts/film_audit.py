# /// script
# requires-python = ">=3.14"
# dependencies = []
# ///
"""Apply the Dec 20 frame-by-frame audit to the film room data.

Every Gemini item was checked against 2 fps frames of the rally clips. This
script hides what could not be seen during a live point, retimes items that
happen a moment earlier or later, and rewrites text that claimed more than
the video shows. The full table is in film-room/2026-12-20/audit.md.
"""

import json
from pathlib import Path

DATA = Path("sites/film/public/data/2026-12-20.json")

HIDE_WRONG = "contradicted by the video (audit)"
HIDE_CV = "can't be seen on the video (audit)"

# (clip, t): reason
HIDE_NOTES = {
    ("r01", 8.0): HIDE_CV,
    ("r01", 10.5): HIDE_CV,
    ("r02", 22.0): HIDE_WRONG,
    ("r02", 25.5): HIDE_WRONG,
    ("r02", 30.0): HIDE_WRONG,
    ("r02", 33.5): "between points (Karl)",
    ("r02", 41.0): HIDE_CV,
    ("r02", 46.0): HIDE_CV,
    ("r03", 61.0): HIDE_CV,
    ("r04", 86.0): HIDE_CV,
    ("r05", 102.0): HIDE_CV,
    ("r06", 116.0): HIDE_CV,
    ("r06", 118.0): HIDE_CV,
    ("r07", 130.5): HIDE_WRONG,
    ("r07", 132.0): HIDE_CV,
    ("r09", 191.0): HIDE_CV,
    ("r10", 209.0): HIDE_CV,
    ("r11", 223.5): HIDE_CV,
    ("r12", 237.5): HIDE_WRONG,
    ("r13", 254.0): HIDE_CV,
    ("r13", 266.5): HIDE_WRONG,
    ("r13", 271.5): HIDE_CV,
    ("r16", 317.5): HIDE_CV,
    ("r20", 394.0): HIDE_CV,
    ("r22", 435.0): HIDE_CV,
    ("r23", 452.0): HIDE_WRONG,
    ("r24", 470.0): HIDE_CV,
    ("r29", 570.5): HIDE_CV,
    ("r30", 588.0): HIDE_CV,
    ("r31", 605.0): HIDE_CV,
    ("r32", 618.0): HIDE_CV,
    ("r33", 640.0): HIDE_CV,
    ("r33", 640.5): HIDE_WRONG,
}

HIDE_LENSES = {
    ("r01", 6.0): HIDE_WRONG,
    ("r02", 34.0): "between points (Karl)",
    ("r02", 46.0): HIDE_CV,
    ("r03", 60.0): HIDE_WRONG,
    ("r05", 101.0): HIDE_WRONG,
    ("r06", 118.0): HIDE_CV,
    ("r07", 132.0): HIDE_WRONG,
    ("r13", 254.0): HIDE_WRONG,
    ("r25", 486.0): HIDE_CV,
    ("r31", 604.0): HIDE_CV,
    ("r33", 640.0): HIDE_WRONG,
}

# (clip, old t): new t
RETIME_NOTES = {
    ("r04", 82.0): 82.5,
    ("r05", 101.0): 99.0,
    ("r08", 151.5): 152.0,
    ("r09", 190.0): 190.5,
    ("r12", 236.0): 236.5,
    ("r14", 282.5): 283.0,
    ("r14", 284.0): 283.5,
    ("r16", 316.5): 317.0,
    ("r20", 396.0): 396.5,
    ("r21", 412.5): 413.0,
    ("r22", 433.0): 433.5,
    ("r23", 447.0): 448.0,
    ("r24", 464.0): 464.5,
    ("r25", 485.0): 485.5,
    ("r26", 495.0): 494.5,
    ("r27", 535.0): 535.5,
    ("r28", 548.5): 549.0,
    ("r28", 553.0): 554.0,
    ("r29", 572.0): 571.5,
    ("r30", 589.5): 589.0,
    ("r32", 624.5): 625.0,
}
RETIME_LENSES = {("r12", 238.0): 239.0, ("r14", 284.0): 283.5}

# (clip, t after retime): {field: text}
NOTE_TEXT = {
    ("r08", 152.0): {
        "note": "Drop serve from the left baseline, staying behind the line."
    },
    ("r12", 239.0): {
        "note": "A deep waist fold in mid-court to dig a low ball, and Afonso stays in mid-court instead of closing to the NVZ."
    },
    ("r16", 317.0): {
        "note": "You drive forward right after your right-side return and reach the NVZ quickly."
    },
    ("r18", 351.0): {
        "note": "Afonso tracks the high ball and puts away the overhead winner."
    },
    ("r20", 396.5): {
        "label": "Lunge in the transition zone",
        "note": "You lunge sideways in mid-court with your trail leg kicking up and your torso pitching sideways.",
    },
    ("r21", 413.0): {"note": "Afonso serves cleanly from the left baseline."},
    ("r21", 419.0): {
        "note": "You reach wide right at the NVZ to cover the extra angle created by the staggered positioning."
    },
    ("r24", 467.0): {
        "note": "You meet the ball out in front at the right NVZ with a compact stroke."
    },
    ("r25", 485.5): {
        "label": "Solid return",
        "note": "Afonso hits a solid forehand return from the left baseline.",
    },
    ("r26", 504.0): {
        "note": "You reach far right at the NVZ instead of taking a quick step to the ball."
    },
    ("r27", 538.0): {
        "note": "Arriving at the left NVZ you fold at the waist to dig a low ball instead of bending your knees."
    },
    ("r28", 549.0): {
        "note": "Afonso moves up quickly to the NVZ after his right-side return."
    },
    ("r30", 583.0): {
        "note": "Afonso moves up quickly to the NVZ after his right-side return."
    },
    ("r30", 585.5): {
        "label": "Big swing on a high ball",
        "note": "You take a big overhead swing on a high ball at the kitchen line instead of staying grounded and compact.",
    },
    ("r31", 604.0): {
        "note": "You load into your legs at the left baseline and hit a clean return."
    },
    ("r32", 625.0): {
        "note": "Afonso reaches low in mid-court with a wide lunge to dig a low ball."
    },
}

LENS_WHAT = {
    "r04": "At the left kitchen line while Afonso is still arriving on the right, Karl lunges toward the middle and takes a big swing at a high ball.",
    "r08": "Karl holds behind the left baseline after serving, hits a controlled third shot, and moves up in step with Afonso toward the kitchen line.",
    "r10": "After returning from the left baseline, Afonso walks slowly into mid-court instead of sprinting to the kitchen, leaving a big staggered gap.",
    "r11": "During an active kitchen exchange, Afonso straightens up and drops his paddle to hip height while the ball goes to Karl's side.",
    "r12": "Caught in mid-court off his return, Afonso folds deep at the waist to dig a low ball and stays in mid-court instead of closing to the kitchen.",
    "r15": "After returning from the left baseline, Afonso stays near the baseline instead of moving up, leaving Karl alone at the right kitchen to dig a low ball folded at the waist (303 s).",
    "r16": "Karl sprints straight to the right kitchen line after an off-camera return to line up with Afonso. The point ends soon after, and the result isn't visible.",
    "r17": "Afonso returns from the left baseline and reaches the kitchen line, but finishes standing upright with narrow feet and a low paddle.",
    "r20": "After Afonso hits a third shot from the left baseline, Karl lunges sideways in mid-court on a low ball while Afonso is still back. The result isn't visible.",
    "r22": "After sprinting to the right kitchen line, Karl turns sideways cleanly to track a high lob near the middle-right while Afonso holds the left kitchen. The end of the rally isn't visible.",
    "r21": "After serving from the left baseline, Afonso stays back in mid-court while Karl sprints all the way to the right kitchen line, leaving a big staggered gap.",
    "r23": "Afonso hits a firm forehand return from the left baseline, moves up to the kitchen line, and they win the quick kitchen exchange (paddle tap at 452.5 s).",
    "r24": "Afonso drops into an overly wide straddle on a low ball at the left kitchen. The result isn't visible.",
    "r27": "After switching to the left side, Karl returns cleanly and moves up to the kitchen line, then folds at the waist to dig a low ball. The result isn't visible.",
    "r28": "After reaching across from a wide locked stance at the left kitchen (551 s), Karl takes a big over-the-shoulder swing at a high ball at 554 s. The result isn't visible.",
    "r29": "Karl hits a clean return, moves up to the left kitchen, and reaches straight up facing the net on a high ball at 571.5 s. The result isn't visible.",
    "r30": "On a high ball at the left kitchen line, Karl takes a big overhead swing (585.5 s), then reaches across his body to the right on a dink at 589 s. The result isn't visible.",
    "r32": "After serving and moving up on the left, Afonso gets caught lunging low in mid-court to dig a ball, then stands upright with a low paddle while Karl covers the right kitchen. They win (paddle tap at 629 s).",
}

LENS_WHY = {
    "r10": "A staggered gap like this lets stronger opponents hit at Afonso's feet.",
    "r12": "Getting caught in mid-court left Afonso digging balls at his shins instead of being set at the line.",
    "r16": "Karl's position was right. The end of the point isn't visible through the fence.",
    "r20": "Karl over-committing into Afonso's middle lane while off-balance left the right side of the court open.",
    "r22": "Karl's sideways lob turn was a clear improvement. The end of the rally isn't visible through the fence.",
    "r23": "Afonso's fast move up and chest-high volley at the kitchen line came right before a quick point win.",
    "r28": "Over-swinging at the kitchen line costs control when both players are already at the net.",
    "r29": "Not turning sideways at 571.5 s gave up leverage on the high ball.",
    "r30": "A big swing at a high kitchen ball left Karl reaching across his body on the next dink.",
    "r32": "Afonso's mid-court dig kept the rally alive long enough for Karl to close out the point at the right kitchen.",
}

COACH_TEXT = {
    ("r23", "soft_game"): {
        "instead": "Keep following your return straight to the kitchen line to control the pace of the rally."
    },
    ("r29", "soft_game"): {
        "verdict": "disagree",
        "instead": "Turn sideways early on high balls, and let deep ones bounce to reset if you're jammed.",
    },
    ("r29", "hands"): {
        "verdict": "disagree",
        "instead": "Turn sideways and use a compact punch on high balls instead of reaching straight up.",
    },
    ("r30", "banger"): {
        "instead": "Plant your feet and punch downward rather than taking a big swing that costs your balance for the next shot."
    },
    ("r30", "hands"): {
        "instead": "Keep your feet set and use a short punch volley, a big swing ruins your recovery for the counter."
    },
}

# Titles: role only where the video shows it, outcome only where a paddle tap shows a win.
TITLES = {
    "r01": "Rally 1: Karl and Afonso return",
    "r02": "Rally 2: Karl serves",
    "r03": "Rally 3: Karl and Afonso return",
    "r04": "Rally 4: Karl and Afonso return",
    "r05": "Rally 5: Karl and Afonso return",
    "r06": "Rally 6: Afonso serves",
    "r07": "Rally 7: between points, nothing to study",
    "r08": "Rally 8: Karl serves",
    "r09": "Rally 9: Karl and Afonso return, point won",
    "r10": "Rally 10: Karl and Afonso return",
    "r11": "Rally 11: Karl and Afonso return",
    "r12": "Rally 12: Karl and Afonso return",
    "r13": "Rally 13: our serve",
    "r14": "Rally 14: Karl and Afonso return",
    "r15": "Rally 15: Karl and Afonso return",
    "r16": "Rally 16: Karl and Afonso return",
    "r17": "Rally 17: Karl and Afonso return",
    "r18": "Rally 18: Karl and Afonso return, point won",
    "r19": "Rally 19: Karl and Afonso return, point won",
    "r20": "Rally 20: our serve",
    "r21": "Rally 21: Afonso serves",
    "r22": "Rally 22: Karl and Afonso return",
    "r23": "Rally 23: Karl and Afonso return, point won",
    "r24": "Rally 24: Karl and Afonso return",
    "r25": "Rally 25: Karl and Afonso return",
    "r26": "Rally 26: Afonso serves",
    "r27": "Rally 27: Karl and Afonso return",
    "r28": "Rally 28: Karl and Afonso return",
    "r29": "Rally 29: Karl and Afonso return",
    "r30": "Rally 30: Karl and Afonso return",
    "r31": "Rally 31: Karl and Afonso return, point won",
    "r32": "Rally 32: Afonso serves, point won",
    "r33": "Rally 33: our serve",
}
VERIFIED_WINS = {"r09", "r18", "r19", "r23", "r31", "r32"}


def derived(d: dict) -> None:
    """Rewrite content built on top of the notes so it only uses checked items.

    Args:
        d: The session data, already updated by the note and lens changes.
    """
    d["intro"]["steps"][1][1] = (
        "Google Gemini watched the whole video and wrote timed notes and drills for each player. "
        "Claude then checked every note against the video and hid anything that wasn't clearly visible during a live point."
    )
    h = d["highlights"]
    h["label"] = (
        "Patterns from the notes that held up when Claude checked them against the video."
    )
    h["callouts"] = [
        {
            "player": "karl",
            "title": "Karl: high balls at the kitchen line",
            "text": "5 of Karl's 31 checked notes are trouble with a high ball at the kitchen: a big swing, or reaching up while facing the net. In Rally 22 he turned sideways instead, and all five coaches agreed with it.",
            "clips": ["r04", "r19", "r28", "r29", "r30", "r22"],
        },
        {
            "player": "afonso",
            "title": "Afonso: staying back after the return or serve",
            "text": "5 times Afonso stayed back in the middle of the court after his return or serve while Karl was already moving to the kitchen. His paddle also dropped to hip height 3 times.",
            "clips": ["r10", "r12", "r15", "r21", "r25", "r11", "r17", "r32"],
        },
        {
            "player": "team",
            "title": "Both: your returns are a strength",
            "text": "Every return the video shows clearly looked solid: 10 for Karl and 9 for Afonso.",
        },
    ]
    why = {
        "r23": "Afonso's model rally: solid return, quick move to the kitchen, chest-high volley out in front. Point won.",
        "r17": "Afonso reaches the kitchen standing tall, with narrow feet and the paddle low.",
        "r21": "The staggered gap: Afonso stays back after serving while Karl is alone at the kitchen.",
    }
    for pk in h["picks"]:
        pk["why"] = why.get(pk["clip"], pk["why"])

    ba = {b["tag"]: b for b in d["before_after"]}
    ba["lob-footwork"]["b"][2] = 7.5
    ba["split-step"]["b"][2] = 2.5
    ba["split-step"]["note"] = (
        "Still there: standing upright and flat-footed while waiting for the serve in both sessions."
    )
    for tag in ("compact-volley", "stance-width"):
        ba[tag]["hidden"] = "the Dec 20 moment is hidden (audit)"

    clips = {
        "Proud Chest Dinks": ([15, 27], None),
        "Two-Step Shuffle Dink": ([21, 26, 28, 30], None),
        "Freeze and Reset": ([12, 32], None),
        "Paddle Up Points": ([11, 17, 32], None),
        "Middle Ball Call": ([28, 30], "Reaching across toward the middle"),
        "Kitchen Wall": ([11, 17], "Dropped paddles at the kitchen line"),
    }
    for dr in d["drills"]:
        if dr["name"] in clips:
            dr["clips"], fixes = clips[dr["name"]]
            dr["fixes"] = fixes or dr["fixes"]

    ps = d["player_summary"]
    ps["karl"]["top_wins"] = [
        "Quick move from the baseline up to the kitchen after your return (rallies 9, 11, 14, 16, 18, 22, 27 and 29).",
        "A patient hold behind the baseline after your serve, then a third shot and a move up with Afonso (Rally 8).",
        "Holding the right kitchen line and covering wide balls (rallies 18 and 32).",
    ]
    ps["karl"]["top_fixes"] = [
        "Folding at the waist on low balls instead of bending your knees (rallies 15 and 27).",
        "Reaching wide or across your body instead of taking a small step (rallies 21, 26, 28 and 30).",
        "Facing the net or taking a big over-the-shoulder swing on high balls (rallies 4, 19, 28, 29 and 30).",
    ]
    ps["afonso"]["top_wins"] = [
        "Clean serves, with a patient hold behind the baseline after serving (rallies 6 and 26).",
        "Overhead and high-volley putaways at the left kitchen (rallies 9, 18 and 19).",
        "Low digs that keep the rally alive (rallies 13 and 32).",
    ]
    ps["afonso"]["top_fixes"] = [
        "Walking up slowly or staying in mid-court after returns and serves, which leaves a staggered gap (rallies 10, 15, 21 and 25).",
        "Lunging and folding at the waist in mid-court to reach low balls (rallies 12 and 32).",
        "Standing upright with the paddle down by the hip while the ball is on Karl's side (rallies 11, 17 and 32).",
    ]

    sec = {x["h"]: x for x in d["report"]["sections"]}
    works = sec["What already works"]["items"]
    works[0] = {
        "t": "Steady serves and baseline patience",
        "p": "After serving, Afonso holds his ground behind the baseline instead of creeping in early ({r:6@112}, {r:26@494.5}).",
    }
    works[2] = {
        "t": "Gritty saves",
        "p": "His low digs keep rallies alive, like the saves in {r:13@257} and {r:32@625}.",
    }
    del works[3]
    fixes = sec["Three fixes"]["items"]
    fixes[1]["p"] = (
        "In the middle of the court, Afonso sometimes lunged and folded at the waist to reach low balls ({r:12@239}, {r:32@625})."
    )
    fixes[2]["p"] = (
        "At the kitchen line, or while watching the ball go to Karl, Afonso sometimes stood upright with the paddle down by his hip "
        "({r:11@225.5}, {r:17@330}, {r:32@626}). Against fast hands, a low paddle leaves no time to react."
    )
    team = sec["Playing as a team"]["items"]
    team[1]["p"] = (
        "Afonso is right-handed, so on the left side his forehand covers the middle. "
        "When Karl is pulled wide to the right, Afonso slides right toward the middle and stays ready."
    )
    sec["Playing as a team"]["items"] = [
        x for x in team if x.get("t") != "Hold the kitchen line"
    ]
    for x in sec["Playing as a team"]["items"]:
        if x.get("t") == "Step to wide dinks":
            x["p"] = x["p"].replace("{r:14@284}", "{r:14@283.5}")


def main() -> None:
    """Load the session, apply every audit change and save it."""
    d = json.loads(DATA.read_text())
    clips = {c["id"]: c for c in d["clips"]}
    seen: set[tuple[str, float]] = set()

    for c in d["clips"]:
        c["title"] = TITLES[c["id"]]
        cut = c["orig"][0] - 0.5
        for n in c["notes"]:
            key = (c["id"], n["t"])
            if key in HIDE_NOTES:
                n["hidden"] = HIDE_NOTES[key]
                seen.add(key)
                continue
            if key in RETIME_NOTES:
                new = RETIME_NOTES[key]
                delta = new - n["t"]
                n["t"] = new
                n["start"] = round(n["start"] + delta, 2)
                n["end"] = round(n["end"] + delta, 2)
                n.pop("overlay", None)
                seen.add(key)
            tkey = (c["id"], n["t"])
            if tkey in NOTE_TEXT:
                n.update(NOTE_TEXT[tkey])
                seen.add(tkey)
            assert n["start"] >= 0 and cut + n["start"] < c["orig"][1] + 0.5, (
                c["id"],
                n["t"],
            )

    for x in d["lenses"]["decisions"]:
        key = (x["clip"], x["t"])
        if key in HIDE_LENSES:
            x["hidden"] = HIDE_LENSES[key]
            seen.add(("L", *key))
            continue
        if key in RETIME_LENSES:
            new = RETIME_LENSES[key]
            x["start"] = round(x["start"] + new - x["t"], 2)
            x["t"] = new
        if x["clip"] in LENS_WHAT:
            x["what"] = LENS_WHAT[x["clip"]]
        if x["clip"] in LENS_WHY:
            x["why"] = LENS_WHY[x["clip"]]
        for k, v in x["coaches"].items():
            if (x["clip"], k) in COACH_TEXT:
                v.update(COACH_TEXT[(x["clip"], k)])

    hidden_lens = {x["clip"] for x in d["lenses"]["decisions"] if x.get("hidden")}
    lens_by_clip = {
        x["clip"]: x for x in d["lenses"]["decisions"] if not x.get("hidden")
    }
    for s in d["spacing"]:
        if s["clip"] in hidden_lens or s["clip"] == "r07":
            s["hidden"] = s.get("hidden") or "rests on a hidden item (audit)"
            continue
        lens = lens_by_clip[s["clip"]]
        s["t"], s["start"], s["what"] = lens["t"], lens["start"], lens["what"]
        s["outcome"] = "won" if s["clip"] in VERIFIED_WINS else None

    wanted = (
        set(HIDE_NOTES)
        | set(RETIME_NOTES)
        | set(NOTE_TEXT)
        | {("L", *k) for k in HIDE_LENSES}
    )
    assert not wanted - seen, wanted - seen
    assert set(clips) == set(TITLES)
    derived(d)
    DATA.write_text(json.dumps(d, indent=1, ensure_ascii=False) + "\n")
    vis = [n for c in d["clips"] for n in c["notes"] if not n.get("hidden")]
    print("notes visible", len(vis), "of", sum(len(c["notes"]) for c in d["clips"]))
    print("lenses visible", len(lens_by_clip), "of", len(d["lenses"]["decisions"]))


if __name__ == "__main__":
    main()
