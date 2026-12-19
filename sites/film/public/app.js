// Film Room: clips + timed coaching notes. Data lives in data/*.json (one file per session).
(() => {
  "use strict";
  const PAD = 0.4; // seconds of lead-in and lead-out around a flagged moment
  const app = document.getElementById("app");
  const sessSel = document.getElementById("session");
  const S = { sessions: [], byId: {}, tags: [], tagById: {}, cur: null };
  let stopFns = [];

  const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const fmt = (t) => (t == null ? "" : (t < 60 ? t.toFixed(1) + "s" : Math.floor(t / 60) + ":" + (t % 60).toFixed(1).padStart(4, "0")));
  const tagName = (id) => (S.tagById[id] ? S.tagById[id].name : id);
  const clipLink = (sid, c, t) => `#/clip/${sid}/${c.id}` + (t != null ? `?t=${t}` : "");
  const counts = (notes) => ({ good: notes.filter((n) => n.verdict === "good").length, bad: notes.filter((n) => n.verdict !== "good").length });

  async function load() {
    const [idx, tags] = await Promise.all([fetch("data/sessions.json").then((r) => r.json()), fetch("data/tags.json").then((r) => r.json())]);
    S.tags = tags;
    tags.forEach((t) => (S.tagById[t.id] = t));
    const full = await Promise.all(idx.map((s) => fetch("data/" + s.file).then((r) => r.json())));
    S.sessions = full.sort((a, b) => b.date.localeCompare(a.date));
    S.sessions.forEach((s) => (S.byId[s.id] = s));
    const saved = localStorage.getItem("film.session");
    S.cur = S.byId[saved] ? saved : S.sessions[0].id;
    sessSel.innerHTML = S.sessions.map((s) => `<option value="${esc(s.id)}">${esc(s.title)}</option>`).join("");
    sessSel.value = S.cur;
    sessSel.onchange = () => { S.cur = sessSel.value; localStorage.setItem("film.session", S.cur); location.hash = "#/"; route(); };
    window.addEventListener("hashchange", route);
    route();
  }

  function parse() {
    const h = location.hash.replace(/^#\/?/, "");
    const [path, qs] = h.split("?");
    return { parts: path.split("/").filter(Boolean), q: new URLSearchParams(qs || "") };
  }

  function route() {
    stopFns.forEach((f) => f());
    stopFns = [];
    const { parts, q } = parse();
    const view = parts[0] || "clips";
    document.querySelectorAll("[data-nav]").forEach((a) => a.classList.toggle("on", a.dataset.nav === (view === "clip" ? "clips" : view)));
    window.scrollTo(0, 0);
    if (view === "clip") return viewClip(parts[1], parts[2], q);
    if (view === "video") return viewExtra(parts[1], parseInt(parts[2], 10));
    if (view === "themes") return viewThemes();
    if (view === "compare") return viewCompare(q);
    if (view === "drills") return viewDrills();
    if (view === "visuals") return viewVisuals(q);
    if (view === "quiz") return viewQuiz();
    return viewClips();
  }

  // ---------- Clip list ----------
  function viewClips() {
    const s = S.byId[S.cur];
    const missing = s.clips.filter((c) => !c.src).length;
    const guesses = s.clips.filter((c) => c.match === "guess").length;
    const extras = s.extras || [];
    const withVid = s.clips.filter((c) => c.src).length;
    app.innerHTML = `
      <section class="hero">
        <div class="eyebrow">Pickleball film room</div>
        <h1 class="htitle">One afternoon of pickleball, reviewed clip by clip</h1>
        <p class="hsub">${s.clips.length} short clips from ${esc(s.title.replace(/ session$/, ""))}${s.conditions ? ", " + esc(s.conditions.toLowerCase()) : ""}. Each clip plays with coaching notes that pop up at the exact moment they happen.</p>
        <ol class="steps">
          <li><strong>Filmed</strong><span>Phone clips of real doubles games, 12 to 26 seconds each.</span></li>
          <li><strong>Reviewed by AI</strong><span>Google Gemini watched every clip and wrote the timed notes, drills, comic and infographic. Claude built this site, the quiz and the video from those notes.</span></li>
          <li><strong>Study it here</strong><span>Open a clip and tap a note to replay that moment in slow motion.</span></li>
        </ol>
        <p class="hnote"><span class="ai">AI generated</span> No human coach reviewed this. "You" in the notes means the player in white shorts and a light blue cap.</p>
      </section>
      ${features(s)}
      ${s.summary ? `<h2>The big themes</h2><div class="panel small">${esc(s.summary)}</div>
        <p class="small"><a href="#/themes">See every theme →</a> · <a href="#/compare">Compare two moments →</a> · <a href="#/drills">Practice plan →</a></p>` : ""}
      ${missing || guesses ? `<p class="muted small">${guesses ? `${guesses === 1 ? "1 video is a likely match" : guesses + " videos are likely matches"} (marked). ` : ""}${missing ? `${missing === 1 ? "1 clip has" : missing + " clips have"} notes but no video yet.` : ""}</p>` : ""}
      <h2>Clips</h2>
      <div class="grid">${s.clips.map((c) => {
        const k = counts(c.notes);
        const tags = [...new Set(c.notes.filter((n) => n.verdict !== "good").map((n) => n.tag))];
        return `<a class="card" href="${clipLink(s.id, c)}">
          <div class="thumb" style="${c.poster ? `background-image:url('${esc(c.poster)}')` : ""}">
            <span class="num">${c.n}</span>${c.match === "guess" ? `<span class="guess">likely match</span>` : ""}${c.src ? "" : `<span class="novid">no video yet</span>`}${c.duration ? `<span class="dur">${fmt(c.duration)}</span>` : ""}
          </div>
          <div class="body">
            <div class="title">${esc(c.title)}</div>
            <div class="muted small">${esc(c.focus || "")}</div>
            <div class="counts"><span class="g">${k.good} good</span><span class="b">${k.bad} to fix</span></div>
            <div class="chips">${tags.map((t) => `<span class="chip bad">${esc(tagName(t))}</span>`).join("")}</div>
          </div></a>`;
      }).join("")}</div>
      ${extras.length ? `<h2>Videos not matched to notes yet</h2>
      <p class="muted small">Tell Claude which clip number one of these is and it gets its notes.</p>
      <div class="grid">${extras.map((e, i) => `<a class="card" href="#/video/${s.id}/${i}">
        <div class="thumb" style="background-image:url('${esc(e.poster)}')">${e.duration ? `<span class="dur">${fmt(e.duration)}</span>` : ""}</div>
        <div class="body"><div class="title small">${esc(e.file)}</div>${e.note ? `<div class="muted small">${esc(e.note)}</div>` : ""}</div></a>`).join("")}</div>` : ""}`;
  }

  // Big tappable cards for the comic, infographic and YouTube video
  function features(s) {
    const vs = s.visuals || [];
    const comic = vs.findIndex((v) => /comic/i.test(v.kind || ""));
    const cards = [];
    if (comic >= 0) cards.push(`<a class="feat feat-big" href="#/visuals?show=${comic}">
      <div class="fimg" style="background-image:url('${esc(vs[comic].thumb || "")}')"></div>
      <div class="fbody"><span class="kicker">Comic book</span><div class="ftitle">${esc(vs[comic].title)}</div><div class="small muted">Read the comic →</div></div></a>`);
    vs.forEach((v, i) => { if (i !== comic) cards.push(`<a class="feat" href="#/visuals?show=${i}">
      <div class="fimg" style="background-image:url('${esc(v.thumb || (v.images && v.images[0].src) || "")}')"></div>
      <div class="fbody"><span class="kicker">${esc(v.kind || "Graphic")}</span><div class="ftitle">${esc(v.title)}</div><div class="small muted">Open →</div></div></a>`); });
    if ((s.quiz || []).length) cards.push(`<a class="feat" href="#/quiz"><div class="fimg yt">?</div>
      <div class="fbody"><span class="kicker">Quiz</span><div class="ftitle">${s.quiz.length} questions on your clips</div><div class="small muted">Take the quiz →</div></div></a>`);
    cards.push(s.youtube
      ? `<a class="feat" href="${esc(s.youtube)}" target="_blank" rel="noopener"><div class="fimg yt">▶</div><div class="fbody"><span class="kicker">YouTube</span><div class="ftitle">Coaching video</div><div class="small muted">Watch →</div></div></a>`
      : `<div class="feat soon"><div class="fimg yt">▶</div><div class="fbody"><span class="kicker">YouTube</span><div class="ftitle">Coaching video</div><div class="small muted">Coming soon</div></div></div>`);
    return `<div class="feats">${cards.join("")}</div>`;
  }

  // ---------- Quiz ----------
  function viewQuiz() {
    const s = S.byId[S.cur];
    const qs = s.quiz || [];
    let i = 0, score = 0;
    const draw = () => {
      if (i >= qs.length) {
        app.innerHTML = `<h1>Quiz done</h1><p class="panel">You got <strong>${score} of ${qs.length}</strong>.</p>
          <p><button id="again">Try again</button> <a class="btn" href="#/">Back to clips</a></p>`;
        document.getElementById("again").onclick = () => { i = 0; score = 0; draw(); };
        return;
      }
      const x = qs[i];
      const c = s.clips.find((k) => k.n === x.clip);
      app.innerHTML = `<p class="muted small"><span class="ai">AI generated</span> Question ${i + 1} of ${qs.length} · score ${score}</p>
        <h1 class="qq">${esc(x.q)}</h1>
        <div class="opts">${x.options.map((o, j) => `<button class="opt" data-j="${j}">${esc(o)}</button>`).join("")}</div>
        <div id="res"></div>`;
      const opts = app.querySelectorAll(".opt");
      opts.forEach((b) => (b.onclick = () => {
        const j = +b.dataset.j;
        if (j === x.answer) score++;
        opts.forEach((o) => { o.disabled = true; const k = +o.dataset.j; if (k === x.answer) o.classList.add("right"); else if (k === j) o.classList.add("wrong"); });
        document.getElementById("res").innerHTML = `<div class="panel small"><strong class="${j === x.answer ? "g" : "b"}">${j === x.answer ? "Right." : "Not quite."}</strong> ${esc(x.why)}
          ${c ? `<br><a href="${clipLink(s.id, c, c.notes.some((n) => n.start === x.t) ? x.t : undefined)}">See it in Clip ${c.n} →</a>` : ""}</div>
          <p><button id="next" class="on">${i + 1 < qs.length ? "Next question" : "See score"}</button></p>`;
        document.getElementById("next").onclick = () => { i++; draw(); window.scrollTo(0, 0); };
      }));
    };
    draw();
  }

  // ---------- Unmatched video ----------
  function viewExtra(sid, i) {
    const s = S.byId[sid] || S.byId[S.cur];
    const e = (s.extras || [])[i];
    if (!e) return viewClips();
    app.innerHTML = `<p class="small"><a href="#/" class="muted">All clips</a></p>
      <h1 class="small">${esc(e.file)}</h1>
      <p class="muted small">${fmt(e.duration)}${e.note ? " · " + esc(e.note) : ""}</p>
      <div id="pl"></div><div class="controls" id="ctl"></div>`;
    const ctl = makePlayer(document.getElementById("pl"), { n: "", src: e.src, poster: e.poster, duration: e.duration, notes: [] });
    if (ctl.video) document.getElementById("ctl").appendChild(rateButtons([ctl], 1));
  }

  // ---------- Player ----------
  // Builds a video + caption + timeline. onTick(t, activeIdx[]) lets the caller highlight notes.
  function makePlayer(el, clip, onTick) {
    el.innerHTML = clip.src
      ? `<div class="player"><video playsinline preload="auto"${clip.poster ? ` poster="${esc(clip.poster)}"` : ""}></video><div class="cap"></div></div><div class="timeline"></div>`
      : `<div class="player"><div class="empty">No video is matched to Clip ${clip.n} yet.<br>The notes below still work.</div></div>`;
    const ctl = { video: null, loop: null, setLoop() {}, play() {}, seek() {}, rate: 1, setRate() {} };
    if (!clip.src) return ctl;
    const v = el.querySelector("video");
    const cap = el.querySelector(".cap");
    const tl = el.querySelector(".timeline");
    ctl.video = v;
    v.muted = true; // autoplay-safe; user can unmute with native controls
    v.controls = true;
    // Cloudflare static assets ignore Range requests, which breaks seeking (and Safari playback).
    // Clips are 1 to 3 MB, so load each one whole into memory and play it from there.
    let pending = null, wantPlay = false, blobUrl = null, gone = false;
    fetch(clip.src).then((r) => { if (!r.ok) throw new Error(r.status); return r.blob(); }).then((b) => {
      if (gone) return;
      blobUrl = URL.createObjectURL(b);
      v.src = blobUrl;
    }).catch(() => { cap.innerHTML = `<div class="bad">Couldn't load this video</div>`; });
    v.addEventListener("loadedmetadata", () => {
      if (pending != null) { v.currentTime = pending; pending = null; }
      if (wantPlay) { wantPlay = false; v.play().catch(() => {}); }
    });
    let dur = clip.duration || 0;
    const drawTimeline = () => {
      if (!dur) return;
      let row = 0;
      tl.innerHTML = clip.notes.map((n) => {
        const l = (n.start / dur) * 100, w = Math.max(((n.end - n.start) / dur) * 100, 0.8);
        row = 1 - row;
        return `<div class="seg ${n.verdict} ${row ? "" : "r2"}" style="left:${l}%;width:${w}%" title="${esc(n.label)}"></div>`;
      }).join("") + `<div class="loop" hidden></div><div class="head"></div>`;
      drawLoop();
    };
    const drawLoop = () => {
      const lp = tl.querySelector(".loop");
      if (!lp) return;
      if (!ctl.loop || !dur) { lp.hidden = true; return; }
      lp.hidden = false;
      lp.style.left = (ctl.loop[0] / dur) * 100 + "%";
      lp.style.width = ((ctl.loop[1] - ctl.loop[0]) / dur) * 100 + "%";
    };
    v.addEventListener("loadedmetadata", () => { dur = v.duration || dur; drawTimeline(); });
    drawTimeline();
    const scrub = (e) => {
      const r = tl.getBoundingClientRect();
      const x = (e.touches ? e.touches[0].clientX : e.clientX) - r.left;
      v.currentTime = Math.max(0, Math.min(1, x / r.width)) * (dur || v.duration || 0);
    };
    tl.addEventListener("pointerdown", (e) => { scrub(e); tl.setPointerCapture(e.pointerId); tl.onpointermove = scrub; });
    tl.addEventListener("pointerup", () => (tl.onpointermove = null));

    let last = "";
    let raf = 0;
    const tick = () => {
      const t = v.currentTime;
      if (ctl.loop && !v.paused && (t >= ctl.loop[1] || t < ctl.loop[0] - 0.25)) v.currentTime = ctl.loop[0];
      const act = [];
      clip.notes.forEach((n, i) => { if (t >= n.start - 0.05 && t <= n.end + 0.05) act.push(i); });
      const key = act.join(",");
      if (key !== last) {
        last = key;
        cap.innerHTML = act.map((i) => `<div class="${clip.notes[i].verdict}">${esc(clip.notes[i].label)}</div>`).join("");
        onTick && onTick(t, act);
      }
      const hd = tl.querySelector(".head");
      if (hd && dur) hd.style.left = (t / dur) * 100 + "%";
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    stopFns.push(() => { gone = true; cancelAnimationFrame(raf); v.pause(); v.removeAttribute("src"); v.load(); if (blobUrl) URL.revokeObjectURL(blobUrl); });

    ctl.setLoop = (a, b) => { ctl.loop = a == null ? null : [Math.max(0, a), Math.min(b, dur || b)]; drawLoop(); };
    ctl.setRate = (r) => { ctl.rate = r; v.playbackRate = r; };
    v.addEventListener("play", () => (v.playbackRate = ctl.rate));
    ctl.seek = (t) => { t = Math.max(0, t); if (v.readyState >= 1) v.currentTime = t; else pending = t; };
    ctl.play = () => { if (v.readyState >= 1) v.play().catch(() => {}); else wantPlay = true; };
    return ctl;
  }

  function rateButtons(ctls, initial) {
    const rates = [0.25, 0.5, 1];
    const wrap = document.createElement("span");
    wrap.className = "controls";
    wrap.innerHTML = rates.map((r) => `<button data-r="${r}" class="${r === initial ? "on" : ""}">${r === 1 ? "1x" : r + "x"}</button>`).join("");
    wrap.onclick = (e) => {
      const r = parseFloat(e.target.dataset.r);
      if (!r) return;
      ctls.forEach((c) => c.setRate(r));
      wrap.querySelectorAll("button").forEach((b) => b.classList.toggle("on", parseFloat(b.dataset.r) === r));
    };
    ctls.forEach((c) => c.setRate(initial));
    return wrap;
  }

  // ---------- Single clip ----------
  function viewClip(sid, cid, q) {
    const s = S.byId[sid] || S.byId[S.cur];
    const i = s.clips.findIndex((c) => c.id === cid);
    if (i < 0) return viewClips();
    const c = s.clips[i];
    const prev = s.clips[i - 1], next = s.clips[i + 1];
    app.innerHTML = `
      <p class="small"><a href="#/" class="muted">All clips</a></p>
      <h1>Clip ${c.n}: ${esc(c.title)}</h1>
      <p class="muted small">${esc(c.focus || "")}${c.duration ? " · " + fmt(c.duration) : ""}${c.file ? " · " + esc(c.file) : ""}</p>
      ${c.match === "guess" ? `<p class="small guessline">Likely match (${esc(c.match_why || "")}). If it's the wrong one, tell Claude.</p>` : ""}
      <div class="layout">
        <div>
          <div id="pl"></div>
          <div class="controls" id="ctl"></div>
          <div class="panel fix small"><strong>Fix:</strong> ${esc(c.fix || "")}</div>
        </div>
        <div class="notes" id="notes">${c.notes.map((n, j) => `
          <div class="note ${n.verdict}" data-j="${j}">
            <div class="t">${fmt(n.start)} to ${fmt(n.end)} · ${esc(tagName(n.tag))}</div>
            <div class="l">${n.verdict === "good" ? "✓ " : ""}${esc(n.label)}</div>
            <div class="small">${esc(n.note)}</div>
            ${n.fix ? `<div class="fx">${esc(n.fix)}</div>` : ""}
          </div>`).join("")}
          <p class="muted small"><span class="ai">AI generated</span> Notes by Google Gemini from this clip. Tap a note to loop that moment in slow motion.</p>
        </div>
      </div>
      <div class="pager">
        ${prev ? `<a class="btn" href="${clipLink(s.id, prev)}">← Clip ${prev.n}</a>` : "<span></span>"}
        ${next ? `<a class="btn" href="${clipLink(s.id, next)}">Clip ${next.n} →</a>` : "<span></span>"}
      </div>`;
    const notesEl = document.getElementById("notes");
    const ctl = makePlayer(document.getElementById("pl"), c, (t, act) => {
      notesEl.querySelectorAll(".note").forEach((el) => el.classList.toggle("active", act.includes(+el.dataset.j)));
    });
    const bar = document.getElementById("ctl");
    if (!ctl.video) return;
    bar.appendChild(rateButtons([ctl], 1));
    const loopBtn = document.createElement("button");
    loopBtn.textContent = "Loop: off";
    const setLoopUi = () => { loopBtn.textContent = ctl.loop ? "Loop: on" : "Loop: off"; loopBtn.classList.toggle("on", !!ctl.loop); };
    loopBtn.onclick = () => { ctl.setLoop(ctl.loop ? null : 0, ctl.video.duration || 999); setLoopUi(); };
    const step = (d) => { ctl.video.pause(); ctl.seek(ctl.video.currentTime + d); };
    const back = document.createElement("button"); back.textContent = "◀ frame"; back.onclick = () => step(-1 / 30);
    const fwd = document.createElement("button"); fwd.textContent = "frame ▶"; fwd.onclick = () => step(1 / 30);
    bar.append(loopBtn, back, fwd);
    const focusNote = (j, autoplay = true) => {
      const n = c.notes[j];
      ctl.setLoop(n.start - PAD, n.end + PAD);
      setLoopUi();
      ctl.setRate(0.5);
      bar.querySelectorAll("[data-r]").forEach((b) => b.classList.toggle("on", parseFloat(b.dataset.r) === 0.5));
      ctl.seek(n.start - PAD);
      if (autoplay) ctl.play();
      if (window.innerWidth < 900) document.getElementById("pl").scrollIntoView({ behavior: "smooth", block: "start" });
    };
    notesEl.onclick = (e) => { const el = e.target.closest(".note"); if (el) focusNote(+el.dataset.j); };
    const t = parseFloat(q.get("t"));
    if (!isNaN(t)) {
      const j = c.notes.findIndex((n) => Math.abs(n.start - t) < 0.05);
      if (j >= 0) ctl.video.addEventListener("loadedmetadata", () => focusNote(j, false), { once: true });
      else ctl.video.addEventListener("loadedmetadata", () => ctl.seek(t), { once: true });
    }
  }

  // ---------- Compare ----------
  function allMoments() {
    const out = [];
    S.sessions.forEach((s) => s.clips.forEach((c) => c.notes.forEach((n, j) => out.push({ key: `${s.id}:${c.id}:${j}`, s, c, n, j }))));
    return out;
  }
  function viewCompare(q) {
    const ms = allMoments();
    const find = (k) => ms.find((m) => m.key === k);
    // Default: the big kitchen swing (Clip 9) next to the model compact volley (Clip 10)
    const vid = ms.filter((m) => m.c.src);
    let defA = ms.find((m) => m.c.n === 9 && m.n.tag === "compact-volley" && m.c.src);
    let defB = ms.find((m) => m.c.n === 10 && m.n.tag === "compact-volley" && m.n.verdict === "good" && m.c.src);
    if (!defA || !defB) {
      // Otherwise pair a flaw with a good example of the same tag from another clip
      for (const a of vid.filter((m) => m.n.verdict !== "good")) {
        const b = vid.find((m) => m.n.verdict === "good" && m.n.tag === a.n.tag && m.c !== a.c);
        if (b) { defA = a; defB = b; break; }
      }
    }
    defA = defA || vid[0] || ms[0];
    defB = defB || vid.find((m) => m.c !== defA.c) || ms[1];
    let A = find(q.get("a")) || defA, B = find(q.get("b")) || defB;
    const opts = (sel) => S.sessions.map((s) => `<optgroup label="${esc(s.title)}">${ms.filter((m) => m.s === s).map((m) =>
      `<option value="${m.key}" ${m.key === sel.key ? "selected" : ""}>${m.n.verdict === "good" ? "✓" : "✗"} Clip ${m.c.n} ${fmt(m.n.start)}: ${esc(m.n.label)}</option>`).join("")}</optgroup>`).join("");
    app.innerHTML = `
      <h1>Compare</h1>
      <p class="muted small">Pick any two moments. Both loop in slow motion side by side.</p>
      <div class="controls" id="cctl" style="margin:8px 0"><button id="both" class="on">Play both</button></div>
      <div class="cmp">
        <div><select id="sa">${opts(A)}</select><div id="pa"></div><div class="small" id="na"></div></div>
        <div><select id="sb">${opts(B)}</select><div id="pb"></div><div class="small" id="nb"></div></div>
      </div>`;
    const setup = (m, pid, nid) => {
      const ctl = makePlayer(document.getElementById(pid), m.c);
      document.getElementById(nid).innerHTML = `<p><strong class="${m.n.verdict === "good" ? "g" : "b"}">${esc(m.n.label)}</strong> · ${esc(tagName(m.n.tag))}<br>${esc(m.n.note)}</p>`;
      if (ctl.video) {
        ctl.setLoop(m.n.start - PAD, m.n.end + PAD);
        ctl.video.addEventListener("loadedmetadata", () => { ctl.seek(m.n.start - PAD); }, { once: true });
      }
      return ctl;
    };
    const ca = setup(A, "pa", "na"), cb = setup(B, "pb", "nb");
    document.getElementById("cctl").appendChild(rateButtons([ca, cb], 0.5));
    document.getElementById("both").onclick = () => {
      [[ca, A], [cb, B]].forEach(([c, m]) => { if (c.video) { c.seek(m.n.start - PAD); c.play(); } });
    };
    const go = () => { location.hash = `#/compare?a=${encodeURIComponent(document.getElementById("sa").value)}&b=${encodeURIComponent(document.getElementById("sb").value)}`; };
    document.getElementById("sa").onchange = go;
    document.getElementById("sb").onchange = go;
  }

  // ---------- Themes (tags across clips and sessions) ----------
  function viewThemes() {
    const rows = S.tags.map((t) => {
      const per = S.sessions.map((s) => {
        const items = [];
        s.clips.forEach((c) => c.notes.forEach((n) => { if (n.tag === t.id) items.push({ s, c, n }); }));
        return { s, items, ...counts(items.map((x) => x.n)) };
      });
      const all = per.flatMap((p) => p.items);
      return { t, per, all, ...counts(all.map((x) => x.n)) };
    }).filter((r) => r.all.length).sort((a, b) => b.bad - a.bad || b.good - a.good);
    const cur = S.byId[S.cur];
    app.innerHTML = `
      <h1>Themes</h1>
      <p class="muted small">Every note is tagged. Problems that keep showing up rise to the top. Each new session adds a line to the trend.</p>
      ${rows.map((r) => {
        const tot = r.good + r.bad || 1;
        const trend = r.per.length > 1 ? `<div class="trend">${r.per.slice().reverse().map((p) => `${esc(p.s.title)}: ${p.bad} to fix, ${p.good} good`).join(" → ")}</div>` : "";
        return `<div class="panel theme">
          <div class="head"><strong>${esc(r.t.name)}</strong><span class="small"><span class="b">${r.bad} to fix</span> · <span class="g">${r.good} good</span></span></div>
          <div class="small muted">${esc(r.t.cue)}</div>
          <div class="bar"><div class="g" style="width:${(r.good / tot) * 100}%"></div><div class="b" style="width:${(r.bad / tot) * 100}%"></div></div>
          ${trend}
          <ul class="small">${r.all.map((x) => `<li><a href="${clipLink(x.s.id, x.c, x.n.start)}"><span class="${x.n.verdict === "good" ? "g" : "b"}">${x.n.verdict === "good" ? "✓" : "✗"}</span> Clip ${x.c.n} at ${fmt(x.n.start)}: ${esc(x.n.label)}</a>${S.sessions.length > 1 ? ` <span class="muted">(${esc(x.s.title)})</span>` : ""}</li>`).join("")}</ul>
        </div>`;
      }).join("")}
      <p class="muted small">Showing all sessions. Current session: ${esc(cur.title)}.</p>`;
  }

  // ---------- Drills ----------
  function viewDrills() {
    const s = S.byId[S.cur];
    const ds = s.drills || [];
    app.innerHTML = `
      <h1>Practice plan</h1>
      <p class="muted small"><span class="ai">AI generated</span> Suggested by Google Gemini from ${esc(s.title)}. Watch the linked clips first so you know the habit you're replacing.</p>
      ${ds.map((d, i) => `<div class="panel theme">
        <div class="head"><strong>${i + 1}. ${esc(d.name)}</strong><span class="small muted">${d.minutes} min</span></div>
        <div class="small">${esc(d.how)}</div>
        <div class="chips">${(d.clips || []).map((n) => { const c = s.clips.find((x) => x.n === n); return c ? `<a class="chip" href="${clipLink(s.id, c)}">Clip ${n}</a>` : ""; }).join("")}
        ${d.tag ? `<a class="chip" href="#/themes">${esc(tagName(d.tag))}</a>` : ""}</div>
      </div>`).join("") || `<p class="muted">No drills for this session.</p>`}`;
  }

  // ---------- Visuals (infographics, comics) ----------
  function viewVisuals(q) {
    const s = S.byId[S.cur];
    const vs = s.visuals || [];
    app.innerHTML = `<h1>Visuals</h1><p class="muted small"><span class="ai">AI generated</span> Made by Google Gemini from the ${esc(s.title)} clips. Tap a picture to open it full size.</p>
      ${vs.map((v, i) => `<h2 id="vh${i}" class="vh">${esc(v.title)} <span class="muted small">${esc(v.kind || "")}</span></h2><div class="visual" id="v${i}"></div>`).join("") ||
        `<p class="muted">No visuals for this session.</p>`}`;
    const show = (el, imgs) => {
      el.innerHTML = imgs.map((im) => `<a href="${esc(im.src)}" target="_blank" rel="noopener"><img loading="lazy" src="${esc(im.src)}"${
        im.width ? ` width="${im.width}" height="${im.height}"` : ""} alt=""></a>`).join("");
    };
    vs.forEach((v, i) => {
      const el = document.getElementById("v" + i);
      if (v.images) return show(el, v.images);
      el.innerHTML = `<p class="muted small">Loading...</p>`;
      fetch(v.pages).then((r) => { if (!r.ok) throw 0; return r.json(); })
        .then((j) => show(el, j.pages))
        .catch(() => { el.innerHTML = `<p class="muted small">The pages aren't added yet.</p>`; });
    });
    const want = q && q.get("show");
    if (want != null) { const h = document.getElementById("vh" + want); if (h) h.scrollIntoView({ block: "start" }); }
  }

  load().catch((e) => { app.innerHTML = `<p class="b">Couldn't load the data: ${esc(e.message)}</p>`; });
})();
