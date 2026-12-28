// Film Room: clips + timed coaching notes. Data lives in data/*.json (one file per session).
(() => {
  "use strict";
  const PAD = 0.4; // seconds of lead-in and lead-out around a flagged moment
  const app = document.getElementById("app");
  const sessSel = document.getElementById("session");
  const S = { sessions: [], byId: {}, tags: [], tagById: {}, cur: null, player: null, pref: "karl", howto: [], rsort: "useful", rtag: "" };
  let stopFns = [];

  const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const fmt = (t) => (t == null ? "" : (t < 60 ? t.toFixed(1) + "s" : Math.floor(t / 60) + ":" + (t % 60).toFixed(1).padStart(4, "0")));
  const tagName = (id) => (S.tagById[id] ? S.tagById[id].name : id);
  const clipLink = (sid, c, t) => `#/clip/${sid}/${c.id}` + (t != null ? `?t=${t}` : "");
  const pOf = (n) => n.player || "karl";
  const vis = (n) => !n.hidden && (!S.player || pOf(n) === S.player);
  const pName = (s, p) => (s.players && s.players[p] ? s.players[p].name : p === "karl" ? "Karl" : p);
  const shareLink = (s, p) => `${location.origin}/#/?s=${s.id}&player=${p}`;
  function viewLink(s, p) {
    const { parts } = parse();
    return `${location.origin}/#/${parts.join("/")}?s=${s.id}&player=${p}`;
  }
  // On dates marked others_at_bottom the page is Karl's: the player buttons sit in a toggle at the bottom.
  const othersBottom = (s) => !!(s && s.others_at_bottom);
  function playerBar(s, force) {
    if (!s.players) return "";
    if (othersBottom(s) && !force) return "";
    const ks = Object.keys(s.players).sort((a, b) => (b === "karl") - (a === "karl"));
    const opts = [...ks.map((k) => [k, pName(s, k)]), [null, ks.length === 2 ? "Both" : "All"]];
    return `<div class="pseg" role="group" aria-label="Whose notes">${opts.map(([k, l]) => `<button class="pb${(S.player || null) === k ? " on" : ""}" data-player="${k || "all"}" aria-pressed="${(S.player || null) === k}">${esc(l)}</button>`).join("")}
      ${S.player ? `<button class="share" data-copy="${esc(viewLink(s, S.player))}" aria-label="Copy a link to this view" aria-live="polite">Send link</button>` : ""}</div>`;
  }
  document.addEventListener("click", (e) => {
    const c = e.target.closest("[data-copy]");
    if (c) {
      const was = c.textContent; const done = () => { c.textContent = "Copied"; setTimeout(() => (c.textContent = was), 2000); };
      if (navigator.clipboard) navigator.clipboard.writeText(c.dataset.copy).then(done, () => prompt("Copy this link", c.dataset.copy));
      else prompt("Copy this link", c.dataset.copy);
      return;
    }
    const sc = e.target.closest("[data-scroll]");
    if (sc) {
      const el = document.getElementById(sc.dataset.scroll);
      if (el) el.scrollIntoView({ behavior: "smooth" });
    }
  });
  // More menu: place it under the button, and close it on a tap anywhere else.
  const moreEl = document.querySelector(".more");
  if (moreEl) {
    moreEl.addEventListener("toggle", () => {
      if (moreEl.open) moreEl.style.setProperty("--mtop", Math.round(moreEl.querySelector("summary").getBoundingClientRect().bottom + 4) + "px");
    });
    document.addEventListener("click", (e) => { if (moreEl.open && !moreEl.contains(e.target)) moreEl.open = false; });
  }
  document.addEventListener("click", (e) => {
    const b = e.target.closest("[data-player]");
    if (!b) return;
    S.pref = b.dataset.player;
    S.player = S.pref === "all" ? null : S.pref;
    localStorage.setItem("film.player", S.pref);
    const { parts, q } = parse();
    q.delete("player"); q.delete("s");
    if (S.player) { q.set("s", S.cur); q.set("player", S.player); }
    const qs = q.toString();
    history.replaceState(null, "", "#/" + parts.join("/") + (qs ? "?" + qs : ""));
    route(true);
  });
  // How-to videos: groups whose tags match the visible player's fix notes in this session
  const howFor = (tag) => S.howto.find((h) => h.tags.includes(tag));
  function howtoSection(s, title) {
    const fixTags = new Set(s.clips.flatMap((c) => c.notes.filter((n) => vis(n) && n.verdict !== "good").map((n) => n.tag)));
    const hs = S.howto.filter((h) => h.tags.some((t) => fixTags.has(t)));
    if (!hs.length) return "";
    const who = (h) => s.players ? Object.keys(s.players).filter((p) => (!S.player || p === S.player) && s.clips.some((c) => c.notes.some((n) => !n.hidden && pOf(n) === p && n.verdict !== "good" && h.tags.includes(n.tag)))) : [];
    return `<h2 id="howto">${title}</h2><p class="small muted">Short lessons from well-known coaching channels, one for each habit in the notes. They open on YouTube.</p>
      <div class="howto">${hs.map((h) => `<div class="panel hw"><div class="tt">${esc(h.habit)}</div>
        ${s.players && !S.player ? `<div class="chips">${who(h).map((p) => `<span class="chip pl-${p}">${esc(pName(s, p))}</span>`).join("")}</div>` : ""}
        <ul class="small">${h.videos.map((v) => `<li><a href="${esc(v.url)}" target="_blank" rel="noopener">${esc(v.title)}</a> <span class="muted">· ${esc(v.channel)}</span></li>`).join("")}</ul></div>`).join("")}</div>`;
  }
  // ---------- Style lenses (five coaching styles judging one decision per rally) ----------
  const COACH = {
    soft_game: ["Soft-game coach", "Patience, dinks and resets"],
    banger: ["Banger", "Pace and attacking first"],
    hands: ["Hands coach", "Fast volleys at the kitchen line"],
    counterpuncher: ["Counterpuncher", "Absorb pace, make them miss"],
    strategist: ["Team strategist", "Moving as a pair, owning the middle"],
  };
  const fitLabel = (e) => e.best_fit === "split" ? e.best_fit_note : e.best_fit === "can't tell" ? "Unclear (fence blocks the finish)" : (COACH[e.best_fit] || [e.best_fit])[0];
  function lensCard(s, e, withLink) {
    const c = s.clips.find((x) => x.id === e.clip);
    const ag = Object.values(e.coaches).filter((x) => x.verdict === "agree").length;
    return `<div class="panel lens" id="ln-${e.clip}-${e.t}">
      <div class="lh">${withLink && c ? `<a href="${clipLink(s.id, c, e.start)}"><strong>${esc(c.title)}</strong></a>` : ""}
        <span class="pn pl-${e.player}">${esc(pName(s, e.player))}</span> <span class="small muted">at ${fmt(e.start)} · ${ag} of 5 agree</span></div>
      <div class="small">${esc(e.what)}</div>
      <table class="lt small">${Object.entries(e.coaches).map(([k, x]) => `<tr class="${x.verdict === "agree" ? "ag" : "dg"}${e.best_fit === k ? " bf" : ""}"><th>${esc(COACH[k][0])}</th><td class="vd">${x.verdict === "agree" ? "✓ Agrees" : "✗ Instead"}</td><td>${esc(x.instead)}</td></tr>`).join("")}</table>
      <div class="small"><strong>Best fit:</strong> ${esc(fitLabel(e))}${e.why ? `. ${esc(e.why)}` : ""}</div>
      ${e.clash ? `<div class="small cue">${esc(e.clash)}</div>` : ""}
    </div>`;
  }
  function viewLenses() {
    const s = S.byId[S.cur];
    const L = s.lenses;
    if (!L) { app.innerHTML = `<h1>Style lenses</h1><p class="muted">This session has no style review. Pick the Dec 20 session at the top.</p>`; return; }
    const ds = L.decisions.filter(vis);
    const pk = ["karl", "afonso", "team"].filter((k) => L.profiles[k] && (!S.player || k === S.player || k === "team"));
    const fits = {};
    ds.forEach((e) => (fits[e.best_fit] = (fits[e.best_fit] || 0) + 1));
    app.innerHTML = `<div class="hero"><div class="eyebrow">Style lenses</div><h1 class="htitle">Five coaching styles, one decision per rally</h1>
      <p class="hsub">All five agree: almost surely right. They split: a style choice.</p></div>
      ${playerBar(s)}
      <div class="coaches">${Object.entries(COACH).map(([k, [n, d]]) => `<div class="chip"><strong>${esc(n)}</strong> · ${esc(d)}${fits[k] ? ` · best fit ${fits[k]}×` : ""}</div>`).join("")}</div>
      <h2>Playing style</h2><div class="two">${pk.map((k) => `<div class="panel"><div class="tt">${k === "team" ? "Both of you" : esc(pName(s, k))}</div>
        <div class="small"><strong>Closest style:</strong> ${esc(L.profiles[k].closest_style)}</div>
        <div class="small g"><strong>Borrow:</strong> ${esc(L.profiles[k].borrow)}</div>
        <div class="small b"><strong>Stop:</strong> ${esc(L.profiles[k].stop)}</div></div>`).join("")}</div>
      <h2>Rally by rally <span class="muted small">${ds.length} decisions</span></h2>
      ${ds.map((e) => lensCard(s, e, true)).join("")}`;
  }
  const pvis = (s, p) => ((s.player_visuals || {})[p] || []).map((v, i) => `<figure class="pvis"${i ? "" : ' id="pvis"'}><a href="${esc(v.src)}" target="_blank" rel="noopener"><img loading="lazy" src="${esc(v.src)}" alt="${esc(v.alt)}"></a>${v.caption ? `<figcaption class="small">${esc(v.caption)}</figcaption>` : ""}</figure>`).join("");

  // Short slow-motion loops: autoplay muted; a still image when the device asks for less motion
  const RM = window.matchMedia && matchMedia("(prefers-reduced-motion: reduce)").matches;
  const loopVid = (src, poster, alt) => `<video class="lp" src="${esc(src)}" poster="${esc(poster)}" autoplay muted loop playsinline disablepictureinpicture preload="metadata" aria-label="${esc(alt)}, slow-motion loop"></video>`;
  document.addEventListener("click", (e) => {
    const b = e.target.closest(".tapplay");
    if (!b) return;
    const v = document.createElement("div");
    v.innerHTML = `<video class="lp" src="${b.dataset.src}" autoplay muted loop playsinline disablepictureinpicture></video>`;
    b.replaceWith(v.firstChild);
  });
  // ---------- Home: watch, top 3, explore ----------
  const ytId = (u) => ((u || "").match(/(?:v=|youtu\.be\/)([\w-]{11})/) || [])[1];
  function viewHome() {
    const s = S.byId[S.cur];
    const p = S.player;
    const H = (s.home || {})[p || "all"];
    const rec = p && (s.player_recaps || {})[p];
    const yt = ytId(s.recap && s.recap.url);
    const clipAt = (id, t) => { const c = s.clips.find((x) => x.id === id); return c ? clipLink(s.id, c, t) : "#/rallies"; };
    const watch = rec
      ? `<video class="hvid" controls playsinline preload="metadata" poster="${esc(rec.poster)}" src="${esc(rec.src)}" aria-label="Your recap video"></video><p class="hcap">Your recap</p>`
      : yt ? `<button class="hvid ytf" data-yt="${yt}" aria-label="Play the full video"><img src="https://i.ytimg.com/vi/${yt}/hqdefault.jpg" alt=""><span class="play" aria-hidden="true">▶</span></button><p class="hcap">All 33 rallies, with notes</p>` : "";
    const whoTag = (w) => w ? `<span class="who w-${w}">${w === "team" ? "Together" : esc(pName(s, w))}</span>` : "";
    const ext = (h) => /^https?:/.test(h);
    const fixes = H ? H.fixes.map((f, i) => `<div class="hfix panel">
        <a class="fimg2" href="${clipAt(f.clip, f.at)}&fix=${i + 1}" aria-label="Watch: ${esc(f.t)}">${(s.loops || {})[f.clip] && !RM ? (s.loops[f.clip].lines ? loopVid(s.loops[f.clip].lines, s.loops[f.clip].lposter, f.t) : s.loops[f.clip].still ? `<img loading="lazy" src="${esc(f.img)}" alt="">` : loopVid(s.loops[f.clip].card, s.loops[f.clip].poster, f.t)) : `<img loading="lazy" src="${esc(f.img)}" alt="">`}<span class="fn">${i + 1}</span></a>
        <div class="fb">${whoTag(f.who)}<div class="ft">${esc(f.t)}</div>
          <div class="fbtn"><a class="btn2" href="${clipAt(f.clip, f.at)}&fix=${i + 1}">▶ See it</a><a class="btn2 alt" href="${esc(f.how)}"${ext(f.how) ? ' target="_blank" rel="noopener"' : ""}>How to fix${ext(f.how) ? ' <span aria-hidden="true">↗</span><span class="sr-only">(opens YouTube)</span>' : ""}</a></div></div></div>`).join("") : "";
    const keeps = H ? `<div class="keeps"><div class="kl">Keep doing</div>${H.keeps.map(([t, id, at]) => `<a class="krow" href="${clipAt(id, at)}"><span aria-hidden="true">✓</span> ${esc(t)}</a>`).join("")}</div>` : "";
    // Karl's views link every other date; another player's view stays on their own date.
    const prev = S.sessions.filter((x) => x.id !== s.id);
    const karlOk = !p || p === "karl";
    const tiles = [
      ["🎾", "Rallies", "#/rallies"],
      (s.drills || []).length ? ["🏋️", "Drills", "#/drills"] : null,
      s.next ? ["✅", "Checklist", "#/next"] : null,
      s.report && (!p || p === s.report.player) ? ["📄", p ? "Your report" : `${pName(s, s.report.player)}'s report`, "#/report"] : null,
      s.comic ? ["📖", "Comic", s.comic.href] : null,
      stills(s) ? ["📸", "Body photos", "#/stills"] : null,
      s.spacing ? ["👥", "Team", "#/team"] : null,
      s.lenses ? ["🎓", "5 coaches", "#/lenses"] : null,
      rec && yt ? ["▶️", "Full video", s.recap.url, null, 1] : null,
      !p && (s.player_recaps || {}).afonso ? ["▶️", "Afonso recap", s.player_recaps.afonso.src, null, 1] : null,
      karlOk && S.sessions.length > 1 ? ["📈", "Over time", "#/progress"] : null,
      karlOk ? ["🎯", "Serving", "#/serves"] : null,
      ...(karlOk ? prev.map((x) => ["📅", x.title.replace(/ session$/, ""), `#/?s=${x.id}`]) : []),
    ].filter(Boolean);
    const other = p && !othersBottom(s) ? Object.keys(s.players).filter((k) => k !== p).map((k) => pName(s, k))[0] : "";
    app.innerHTML = `<div class="home">
      <div class="hhead"><h1>${p ? `Hi ${esc(pName(s, p))}` : `${Object.keys(s.players).map((k) => esc(pName(s, k))).join(" &amp; ")}`}</h1><span class="hdate">${esc(s.title.replace(/ session$/, ""))}${other ? ` · with ${esc(other)}` : ""}</span></div>
      ${playerBar(s)}
      ${karlOk ? highlights() : ""}
      ${watch ? `<section class="blk"><h2 class="bh">Watch</h2>${watch}</section>` : ""}
      ${H ? `<section class="blk"><h2 class="bh">${H.fixes.length ? (p ? "Your top 3" : "Top 3 to fix") : "What went well"}</h2>${H.fixes.length ? `<div class="fixes">${fixes}</div>` : ""}${keeps}${!H.fixes.length && s.far_note ? `<p class="small muted">${esc(s.far_note)}</p>` : ""}</section>` : ""}
      ${!p || p === "karl" ? overTime() : ""}
      <section class="blk"><h2 class="bh">Explore</h2><div class="tiles">${tiles.map(([ic, l, h, soon, ext]) => h
        ? `<a class="tl" href="${esc(h)}"${ext ? ' target="_blank" rel="noopener"' : ""}><span class="ic" aria-hidden="true">${ic}</span><span>${esc(l)}</span></a>`
        : `<div class="tl off"><span class="ic" aria-hidden="true">${ic}</span><span>${esc(l)}</span><span class="soon">${esc(soon)}</span></div>`).join("")}</div></section>
    </div>`;
  }
  document.addEventListener("click", (e) => {
    const b = e.target.closest(".ytf");
    if (!b) return;
    const d = document.createElement("div");
    d.className = "hvid yt";
    d.innerHTML = `<iframe src="https://www.youtube-nocookie.com/embed/${b.dataset.yt}?rel=0&playsinline=1&autoplay=1" title="Full play-by-play video" allow="autoplay; encrypted-media; picture-in-picture; fullscreen" allowfullscreen></iframe>`;
    b.replaceWith(d);
  });
  // ---------- Rallies page ----------
  function viewRallies() {
    const s = S.byId[S.cur];
    if (!s.players) return viewClips();
    const shown = s.clips.filter((c) => c.notes.some(vis));
    app.innerHTML = `<div class="phead"><h1>Rallies</h1><p class="one">Tap a rally. Notes pop up while it plays.</p></div>${playerBar(s)}${rallyList(s, shown, rallyCard(s))}`;
  }
  function viewStills() {
    const s = S.byId[S.cur];
    app.innerHTML = `<div class="phead"><h1>Stills</h1><p class="one">Body position at key moments. Tap one to watch it.</p></div>${playerBar(s)}${stills(s) || `<p class="muted">No stills for this view.</p>`}`;
  }
  // Pose-tracking stills, each linked to its moment in the rally
  function stills(s) {
    const it = s.clips.flatMap((c) => c.notes.filter((n) => vis(n) && n.overlay).map((n) => ({ c, n })));
    return it.length ? `<p class="small muted">Slow-motion loops with the yellow body lines. Tap ▶ to play the ones that only have a photo.</p>
      <div class="stills">${it.map(({ c, n }) => { const L = (s.loops || {})[c.id] || {}; const alt = `${pName(s, pOf(n))} in Rally ${c.n}: ${n.label}`;
        const cap = `<span class="small"><strong>Rally ${c.n}</strong> · ${esc(pName(s, pOf(n)))} · <span class="${n.verdict === "good" ? "g" : "b"}">${esc(n.label)}</span></span>`;
        if (L.lines && !RM) return `<a class="panel still" href="${clipLink(s.id, c, n.start)}">${loopVid(L.lines, L.lposter, alt)}${cap}</a>`;
        if (L.still && !RM) return `<div class="panel still"><button class="tapplay" data-src="${esc(L.still)}" aria-label="Play ${esc(alt)} in slow motion"><img loading="lazy" src="${esc(n.overlay)}" alt=""><span class="tp" aria-hidden="true">▶</span></button><a href="${clipLink(s.id, c, n.start)}">${cap}</a></div>`;
        return `<a class="panel still" href="${clipLink(s.id, c, n.start)}"><img loading="lazy" src="${esc(n.overlay)}" alt="${esc(alt)}">${cap}</a>`; }).join("")}</div>` : "";
  }

  // ---------- Player report (Gemini in-depth report, edited) ----------
  const rallyRefs = (s, txt) => esc(txt).replace(/\{r:(\d+)@([\d.]+)\}/g, (m, n, t) => {
    const c = s.clips.find((x) => x.n === +n);
    return c ? `<a href="${clipLink(s.id, c, +(t - c.cut_start).toFixed(1))}">Rally ${n} at ${fmt(+(t - c.cut_start).toFixed(1))}</a>` : `Rally ${n}`;
  });
  const reportCard = (s) => s.report ? `<a class="panel tile rcard" href="#/report"><strong>${esc(s.report.title)}</strong><span class="small muted">What works, three fixes, team play and three drills, in plain English.</span></a>` : "";
  function viewReport() {
    const s = S.byId[S.cur];
    const R = s.report;
    if (!R) { app.innerHTML = `<h1>Report</h1><p class="muted">This session has no report. Pick the Dec 20 session at the top.</p>`; return; }
    const item = (x) => x.note ? `<div class="small cue">${esc(x.note)}</div>` : x.list ? `<ul>${x.list.map((l) => `<li>${esc(l)}</li>`).join("")}</ul>` :
      `<div class="ri">${x.t ? `<h3>${esc(x.t)}</h3>` : ""}<p>${rallyRefs(s, x.p)}</p>${x.img ? `<p class="small"><strong>Picture it:</strong> ${esc(x.img)}</p>` : ""}${x.cue ? `<p class="small cue">${esc(x.cue)}</p>` : ""}</div>`;
    app.innerHTML = `<div class="hero"><div class="eyebrow">In-depth report</div><h1 class="htitle">${esc(R.title)}</h1>
      <p class="hsub">Tap a rally to watch that moment.</p></div>
      ${R.sections.map((sec) => `<section class="panel rsec"><h2>${esc(sec.h)}</h2>${sec.items.map(item).join("")}</section>`).join("")}
      ${pvis(s, R.player)}`;
  }

  // ---------- Next session checklist ----------
  function viewNext() {
    const s = S.byId[S.cur];
    const N = s.next;
    if (!N) { app.innerHTML = `<h1>Next time</h1><p class="muted">This session has no checklist. Pick the Dec 20 session at the top.</p>`; return; }
    const key = `film.next.${s.id}`;
    const got = JSON.parse(localStorage.getItem(key) || "[]");
    const groups = [...Object.keys(s.players).filter((k) => (!S.player || k === S.player) && (N[k] || []).length).map((k) => [k, pName(s, k)]), ...((N.team || []).length ? [["team", "Together"]] : [])];
    app.innerHTML = `<div class="hero noprint-bg"><div class="eyebrow">Next session</div><h1 class="htitle">Three things each to focus on</h1>
      <p class="hsub">Read before you play. Tick each one when it felt right.</p></div>
      <div class="noprint">${playerBar(s)}</div>
      ${groups.map(([k, label]) => `<section class="panel nx nx-${k}"><h2>${esc(label)}</h2>
        ${N[k].map(([t, d], i) => { const id = `${k}-${i}`; return `<label class="nxi"><input type="checkbox" data-nx="${id}" ${got.includes(id) ? "checked" : ""}><span><strong>${i + 1}. ${esc(t)}</strong><br><span class="small">${esc(d)}</span></span></label>`; }).join("")}
        ${k !== "team" ? `<div class="noprint">${s.report && s.report.player === k ? reportCard(s) : ""}${pvis(s, k)}</div>` : ""}
      </section>`).join("")}
      <p class="controls noprint"><button id="nprint" class="on">Print or save as PDF</button><a class="btn" href="#/drills">Drills for these →</a></p>`;
    document.querySelectorAll("[data-nx]").forEach((cb) => (cb.onchange = () => {
      const cur = JSON.parse(localStorage.getItem(key) || "[]").filter((x) => x !== cb.dataset.nx);
      if (cb.checked) cur.push(cb.dataset.nx);
      localStorage.setItem(key, JSON.stringify(cur));
    }));
    document.getElementById("nprint").onclick = () => window.print();
  }

  // ---------- Team spacing map and win rate ----------
  function halfCourt(sp) {
    const dot = (p, cls, l) => `<g class="ac ac-${cls}" transform="translate(${p[0]} ${p[1]})"><circle r="1.5"/><text y="0.55">${l}</text></g>`;
    return `<svg viewBox="-1 -1 25 22" class="hc2" role="img" aria-label="Approximate positions of Karl and Afonso">
      <rect class="ct" x="0" y="0" width="22" height="20"/><rect class="kz" x="15" y="0" width="7" height="20"/>
      <line class="cl" x1="0" y1="10" x2="15" y2="10"/><line class="nt" x1="22" y1="-0.6" x2="22" y2="20.6"/>
      <text class="lbl" x="1" y="21.6">Baseline</text><text class="lbl" x="15.2" y="21.6">Kitchen</text>
      ${dot(sp.karl, "karl", "K")}${dot(sp.afonso, "afonso", "A")}</svg>`;
  }
  function viewTeam() {
    const s = S.byId[S.cur];
    const sp = s.spacing && s.spacing.filter((x) => !x.hidden);
    if (!sp) { app.innerHTML = `<h1>Team spacing</h1><p class="muted">This session has no spacing notes. Pick the Dec 20 session at the top.</p>`; return; }
    const FORM = { together: "Side by side at the kitchen", staggered: "Staggered (one up, one back)", back: "Both back at the baseline" };
    const used = sp.filter((x) => x.outcome && x.form !== "back");
    const stat = (f) => { const r = used.filter((x) => x.form === f); const w = r.filter((x) => x.outcome === "won").length; return { n: r.length, w, pct: r.length ? Math.round((w * 100) / r.length) : 0 }; };
    const T = stat("together"), G = stat("staggered");
    const enough = T.n >= 5 && G.n >= 5;
    app.innerHTML = `<div class="hero"><div class="eyebrow">Team spacing</div><h1 class="htitle">Where you both stood</h1>
      <p class="hsub">Where you stood at one key moment in each rally. A rough sketch.</p></div>
      ${enough ? `<h2>Points won by spacing</h2>
      <div class="columns2">
        <div class="panel stat2 g"><div class="sv">${T.w} of ${T.n}</div><div class="small"><strong>${T.pct}% won</strong> when you were side by side at the kitchen</div></div>
        <div class="panel stat2 b"><div class="sv">${G.w} of ${G.n}</div><div class="small"><strong>${G.pct}% won</strong> when you were staggered</div></div>
      </div>
      <p class="small muted">Counted from ${used.length} of ${s.clips.length} rallies where the video shows who won the point. That's a small sample, so read it as a hint, not proof.</p>` : `<p class="small muted">The camera rarely shows how a point ends, so there aren't enough confirmed results to compare spacing. A result is shown only where the video makes it clear, like a paddle tap.</p>`}
      <h2>Rally by rally <span class="muted small">${sp.length} rallies</span></h2>
      <div class="grid sp">${sp.map((x) => { const c = s.clips.find((y) => y.id === x.clip); return `<div class="panel spc">
        <div class="lh"><a href="${clipLink(s.id, c, x.start)}"><strong>Rally ${c.n}</strong></a> <span class="chip ${x.form === "together" ? "good" : x.form === "staggered" ? "bad" : ""}">${esc(FORM[x.form])}</span> <span class="small muted">${x.outcome ? "Point " + x.outcome : "Result not shown"}</span></div>
        ${halfCourt(x)}<div class="small muted">${esc(x.what)}</div></div>`; }).join("")}</div>
      <p class="small"><span class="dot2 ac-karl"></span>K is Karl, <span class="dot2 ac-afonso"></span>A is Afonso. The net is on the right.</p>`;
  }

  // Looping top-down court sketch for a drill. Court is 44 ft long (x) and 20 ft wide (y).
  function drillAnim(a) {
    if (!a) return "";
    const kt = (n) => Array.from({ length: n }, (_, i) => (i / (n - 1)).toFixed(3)).join(";");
    const tr = (pts) => `<animateTransform attributeName="transform" type="translate" values="${pts.map((p) => p.join(" ")).join(";")}" keyTimes="${kt(pts.length)}" dur="${a.dur}s" repeatCount="indefinite"/>`;
    const actor = (x) => `<g class="ac ac-${x.who}">${tr(x.pts)}<circle r="1.4"/>${x.label ? `<text y="0.55">${esc(x.label)}</text>` : ""}</g>`;
    return `<figure class="anim"><svg viewBox="-1 -1 46 22" role="img" aria-label="${esc(a.caption)}">
      <rect class="ct" x="0" y="0" width="44" height="20"/><rect class="kz" x="15" y="0" width="14" height="20"/>
      <line class="cl" x1="0" y1="10" x2="15" y2="10"/><line class="cl" x1="29" y1="10" x2="44" y2="10"/>
      <line class="nt" x1="22" y1="-0.6" x2="22" y2="20.6"/>
      ${a.actors.map(actor).join("")}<g class="bl">${tr(a.ball)}<circle r="0.7"/></g></svg>
      <figcaption class="small muted">${esc(a.caption)} <span class="lg2">${[...new Set(a.actors.map((x) => x.who === "opp" ? "feeder" : x.who))].map((w) => `<span class="dot ac-${w}"></span>${{ karl: "Karl", afonso: "Afonso", partner: "Partner", feeder: "Feeder" }[w] || ""} `).join("")}<span class="dot bl"></span>Ball</span></figcaption></figure>`;
  }
  const counts = (notes) => ({ good: notes.filter((n) => n.verdict === "good").length, bad: notes.filter((n) => n.verdict !== "good").length });

  async function load() {
    const [idx, tags, howto] = await Promise.all([fetch("data/sessions.json").then((r) => r.json()), fetch("data/tags.json").then((r) => r.json()), fetch("data/howto.json").then((r) => r.json()).catch(() => [])]);
    S.howto = howto;
    S.tags = tags;
    tags.forEach((t) => (S.tagById[t.id] = t));
    const full = await Promise.all(idx.map((s) => fetch("data/" + s.file).then((r) => r.json())));
    S.sessions = full.sort((a, b) => b.date.localeCompare(a.date));
    // Notes the audit hid stay in the data file for the record, but never reach any view.
    S.sessions.forEach((s) => s.clips.forEach((c) => (c.notes = c.notes.filter((n) => !n.hidden))));
    S.sessions.forEach((s) => (S.byId[s.id] = s));
    const saved = localStorage.getItem("film.session");
    S.cur = S.byId[saved] ? saved : S.sessions[0].id;
    sessSel.innerHTML = S.sessions.map((s) => `<option value="${esc(s.id)}">${esc(s.title)}</option>`).join("");
    sessSel.value = S.cur;
    sessSel.onchange = () => { S.cur = sessSel.value; localStorage.setItem("film.session", S.cur); location.hash = "#/"; route(); };
    window.addEventListener("hashchange", () => route());
    // Karl is the main person: his view is the default unless a link or an earlier pick says otherwise.
    S.pref = localStorage.getItem("film.player") || "karl";
    route();
  }

  function parse() {
    const h = location.hash.replace(/^#\/?/, "");
    const [path, qs] = h.split("?");
    return { parts: path.split("/").filter(Boolean), q: new URLSearchParams(qs || "") };
  }

  function route(keepScroll) {
    stopFns.forEach((f) => f());
    stopFns = [];
    const { parts, q } = parse();
    if (q.get("s") && S.byId[q.get("s")] && q.get("s") !== S.cur) { S.cur = q.get("s"); sessSel.value = S.cur; localStorage.setItem("film.session", S.cur); }
    if (q.has("player")) { S.pref = q.get("player") || "karl"; localStorage.setItem("film.player", S.pref); }
    const sp = S.byId[S.cur].players;
    if (S.pref === "all") S.player = null;
    else if (parts[0] === "progress" || (sp && sp[S.pref])) S.player = S.pref;
    else S.player = sp && sp.karl ? "karl" : null;
    const view = parts[0] || "home";
    renderMenu();
    const navOn = view === "clip" ? "rallies" : view;
    document.querySelectorAll("[data-nav]").forEach((a) => a.classList.toggle("on", a.dataset.nav === navOn));
    const cn = document.querySelector('.qnav [data-nav="rallies"]');
    if (cn) cn.textContent = S.byId[S.cur].players ? "Rallies" : "Clips";
    footer(S.byId[S.cur]);
    dateStrip(view);
    const more = document.querySelector(".more");
    if (more) { more.open = false; more.classList.toggle("on", !!more.querySelector("a.on")); }
    if (keepScroll !== true) window.scrollTo(0, 0);
    dispatch(view, parts, q);
    const cs = view === "clip" && S.byId[parts[1]] ? S.byId[parts[1]] : S.byId[S.cur];
    if (othersBottom(cs) && view !== "progress" && view !== "serves" && app.querySelector(".pseg") === null && cs.players) {
      const open = S.player && S.player !== "karl";
      app.insertAdjacentHTML("beforeend", `<details class="others"${open ? " open" : ""}><summary>Other players</summary>${playerBar(cs, true)}</details>`);
    }
    if (view !== "home" && view !== "clip") app.insertAdjacentHTML("afterbegin", `<p class="back"><a href="#/">← Home</a></p>`);
  }
  // ---------- All features menu: grouped, the showpieces first ----------
  const FEATS = [
    ["Show it off", [
      ["🧊", "3D serve lab", "Spin a 3D model of a topspin and a power serve. Gemini's drawing.", "serve-lab.html", null, "lab"],
      ["🎯", "Serving", "Every serve in slow motion, with Claude's and Gemini's reviews.", "#/serves", null, "serves"],
      ["🆚", "Side by side", "Any two moments looping together in slow motion.", "#/compare", null, "compare"],
      ["📈", "Over time", "Each problem across every date: still there, better or fixed.", "#/progress", null, "progress"],
      ["🦴", "Body-line loops", "Slow-motion loops with yellow lines on the body.", "#/stills", (s) => (s.clips || []).some((c) => (c.notes || []).some((n) => n.overlay)) || !!s.loops, "stills"],
      ["🎓", "5 coaching styles", "Five kinds of coach judge one decision per rally.", "#/lenses", (s) => !!s.lenses, "lenses"],
      ["🖼️", "Gemini pictures", "Infographics and a comic made from the video.", "#/visuals", (s) => (s.visuals || []).length || !!s.comic, "visuals"],
    ]],
    ["Study", [
      ["🎾", "Rallies", "Every rally with timed notes. Tap a note to replay it.", "#/rallies", null, "rallies"],
      ["📝", "Coaching summary", "What went well and what to fix, in one page.", "#/coach", null, "coach"],
      ["🏷️", "Themes", "Problems that keep showing up, ranked.", "#/themes", null, "themes"],
      ["📄", "Afonso's report", "A full write-up for Afonso.", "#/report", (s) => !!s.report, "report"],
      ["❓", "Quiz", "Test yourself on the Dec 19 notes.", "#/quiz", (s) => (s.quiz || []).length, "quiz"],
    ]],
    ["Practice", [
      ["🏋️", "Drills", "A practice plan built from the problems.", "#/drills", null, "drills"],
      ["✅", "Checklist", "Three things to focus on next time.", "#/next", (s) => !!s.next, "next"],
      ["👥", "Team spacing", "Where Karl and Afonso stood in each rally.", "#/team", (s) => !!s.spacing, "team"],
    ]],
  ];
  // A feature that only some dates have links to the newest date that has it.
  function featHref(href, has) {
    if (!has || href.startsWith("serve-")) return [href, ""];
    if (has(S.byId[S.cur])) return [href, ""];
    const s = S.sessions.find((x) => has(x));
    return s ? [`${href}?s=${s.id}`, dLabel(s)] : [null, ""];
  }
  function renderMenu() {
    const el = document.getElementById("menuItems");
    if (!el) return;
    el.innerHTML = FEATS.map(([g, items]) => `<div class="mgrp">${esc(g)}</div>` + items.map(([ic, l, d, href, has, nav]) => {
      const [h, date] = featHref(href, has);
      return h ? `<a class="mi" href="${esc(h)}" data-nav="${nav}"><span class="mic" aria-hidden="true">${ic}</span><span><b>${esc(l)}${date ? ` <small>${esc(date)}</small>` : ""}</b><small>${esc(d)}</small></span></a>` : "";
    }).join("")).join("");
  }
  function highlights() {
    const cards = [
      ["serve-lab.html", "media/home/lab.jpg", "3D serve lab", "Spin a 3D serve, topspin or power"],
      ["#/serves", "clips/serves/serve-02-2026-12-19.jpg", "Serving", "Every serve in slow motion"],
      ["#/compare?a=2026-12-19%3Ac11%3A1&b=2026-12-20%3Ar22%3A1&player=karl&s=2026-12-20", "clips/2026-12-20/dec20-r22.jpg", "Side by side", "Dec 19 vs Dec 20: lob footwork got better"],
      ["#/progress?player=karl", null, "Over time", "Every problem across 3 dates"],
      ["#/stills?s=2026-12-21", "clips/2026-12-21/loops/lines-t0525.jpg", "Body-line loops", "Slow motion with yellow body lines"],
      ["#/lenses?s=2026-12-20", null, "5 coaching styles", "Five coaches judge each rally"],
    ];
    return `<section class="blk hl"><h2 class="bh">Best of the film room</h2><div class="hlrow">${cards.map(([h, img, t, d]) =>
      `<a class="hlc${img ? "" : " noimg"}" href="${esc(h)}">${img ? `<span class="hli" style="background-image:url('${esc(img)}')"></span>` : `<span class="hli hlg" aria-hidden="true">${t === "Over time" ? "📈" : "🎓"}</span>`}<span class="hlt">${esc(t)}</span><span class="hld">${esc(d)}</span></a>`).join("")}</div></section>`;
  }
  // ---------- Dates: one tap between sessions, oldest to newest ----------
  const dLabel = (x) => new Date(x.date + "T12:00:00").toLocaleDateString("en-US", { month: "short", day: "numeric" });
  const KEEP_VIEW = ["home", "rallies", "drills", "next", "stills", "team", "lenses", "report", "coach", "themes", "visuals", "progress", "compare"];
  function dateStrip(view) {
    const el = document.getElementById("dates");
    if (!el) return;
    // Another player's link stays on their own date.
    if (S.player && S.player !== "karl") { el.innerHTML = ""; el.hidden = true; return; }
    const list = [...S.sessions].sort((a, b) => a.date.localeCompare(b.date));
    el.hidden = list.length < 2;
    el.innerHTML = list.map((x) => `<button class="dchip${x.id === S.cur ? " on" : ""}" data-date="${esc(x.id)}" data-view="${esc(KEEP_VIEW.includes(view) ? view : "home")}" aria-pressed="${x.id === S.cur}">${esc(dLabel(x))}</button>`).join("");
    const on = el.querySelector(".on");
    if (on) el.scrollLeft = Math.max(0, on.offsetLeft - el.clientWidth / 2 + on.offsetWidth / 2);
  }
  document.addEventListener("click", (e) => {
    const b = e.target.closest("[data-date]");
    if (!b) return;
    S.cur = b.dataset.date;
    localStorage.setItem("film.session", S.cur);
    if (sessSel) sessSel.value = S.cur;
    const v = b.dataset.view === "home" ? "" : b.dataset.view;
    location.hash = `#/${v}?s=${S.cur}`;
  });

  // Karl's top habits to fix on each date, from the checked notes only. Shares, not counts,
  // because sessions differ in length, clip count and wind.
  function overTime() {
    const list = [...S.sessions].sort((a, b) => a.date.localeCompare(b.date));
    if (list.length < 2) return "";
    const rows = list.map((x) => {
      const fx = x.clips.filter((c) => !c.not_karl).flatMap((c) => c.notes.filter((n) => !n.hidden && pOf(n) === "karl" && n.verdict !== "good"));
      const by = {};
      fx.forEach((n) => (by[n.tag] = (by[n.tag] || 0) + 1));
      const top = Object.entries(by).sort((a, b) => b[1] - a[1]).slice(0, 3).map(([t]) => t);
      return { x, top };
    });
    const seen = {};
    rows.forEach((r) => r.top.forEach((t) => (seen[t] = (seen[t] || 0) + 1)));
    return `<section class="blk"><h2 class="bh">Over time <a class="small" href="#/progress?player=karl">Every problem →</a></h2>
      <div class="otime">${rows.map(({ x, top }) => `<a class="orow${x.id === S.cur ? " on" : ""}" href="#/?s=${esc(x.id)}"><span class="od">${esc(dLabel(x))}</span><span class="ot">${top.length ? top.map((t) => `<span class="ochip${seen[t] > 1 ? " rep" : ""}">${esc(tagName(t))}</span>`).join("") : `<span class="small muted">Nothing to fix</span>`}</span></a>`).join("")}</div>
      <p class="small muted">Your top 3 to fix on each date. Dark ones keep coming back.</p></section>`;
  }

  function footer(s) {
    const f = document.querySelector(".foot");
    if (!f) return;
    const who = s.players ? Object.keys(s.players).map((k) => `<strong>${esc(pName(s, k))}:</strong> ${esc(s.players[k].look)}.`).join(" ") : "";
    f.innerHTML = `${who ? `<p>${who}</p>` : ""}<p>AI notes (Gemini and Claude), checked against the video. They can still be wrong.</p>`;
  }
  function dispatch(view, parts, q) {
    if (view === "clip") return viewClip(parts[1], parts[2], q);
    if (view === "video") return viewExtra(parts[1], parseInt(parts[2], 10));
    if (view === "themes") return viewThemes();
    if (view === "compare") return viewCompare(q);
    if (view === "drills") return viewDrills();
    if (view === "lenses") return viewLenses();
    if (view === "team") return viewTeam();
    if (view === "next") return viewNext();
    if (view === "report") return viewReport();
    if (view === "coach") return viewCoach();
    if (view === "progress") return viewProgress();
    if (view === "serves") return viewServes();
    if (view === "visuals") return viewVisuals(q);
    if (view === "quiz") return viewQuiz();
    if (view === "rallies") return viewRallies();
    if (view === "stills") return viewStills();
    return S.byId[S.cur].players ? viewHome() : viewClips();
  }

  const rallyCard = (s) => function card(c) {
      const vn = c.notes.filter(vis);
      const k = counts(vn);
      const tags = [...new Set(vn.filter((n) => n.verdict !== "good").map((n) => n.tag))];
      return `<a class="card" href="${clipLink(s.id, c)}">
        <div class="thumb" style="${c.poster ? `background-image:url('${esc(c.poster)}')` : ""}">
          <span class="num">${c.n}</span>${c.match === "guess" ? `<span class="guess">likely match</span>` : ""}${c.src ? "" : `<span class="novid">no video yet</span>`}${c.duration ? `<span class="dur">${fmt(c.duration)}</span>` : ""}
        </div>
        <div class="body">
          <div class="title">${esc(c.title)}</div>
          <div class="muted small">${esc(c.focus || "")}</div>
          ${s.players ? `<div class="chips">${(c.players || []).map((p) => `<span class="chip pl-${p}">${esc(pName(s, p))}</span>`).join("")}</div>` : ""}
          <div class="counts"><span class="g">${k.good} good</span><span class="b">${k.bad} to fix</span></div>
          <div class="chips">${tags.map((t) => `<span class="chip bad">${esc(tagName(t))}</span>`).join("")}</div>
        </div></a>`;
  };
  // ---------- Clip list ----------
  function viewClips() {
    const s = S.byId[S.cur];
    const missing = s.clips.filter((c) => !c.src).length;
    const guesses = s.clips.filter((c) => c.match === "guess").length;
    const extras = s.extras || [];
    const withVid = s.clips.filter((c) => c.src).length;
    const I = s.intro;
    const shown = s.players ? s.clips.filter((c) => c.notes.some(vis)) : s.clips;
    const unit = s.players ? "Rally" : "Clip";
    const ps = s.player_summary || {};
    const psKeys = Object.keys(ps).filter((k) => !S.player || k === S.player);
    const hasFeat = (s.visuals || []).length || (s.quiz || []).length || s.youtube || s.dossier;
    app.innerHTML = (`
      <section class="hero">
        <div class="eyebrow">Pickleball film room</div>
        <h1 class="htitle">One afternoon of pickleball, reviewed clip by clip</h1>
        <p class="hsub">${s.clips.length} short clips from ${esc(s.title.replace(/ session$/, ""))}${s.conditions ? ", " + esc(s.conditions.toLowerCase()) : ""}. Each clip plays with coaching notes that pop up at the exact moment they happen.</p>
        <ol class="steps">
          <li><strong>Filmed</strong><span>Phone clips of real doubles games, trimmed to one rally each.</span></li>
          <li><strong>Reviewed by AI</strong><span>Google Gemini watched every clip and wrote the timed notes, drills, comic and infographic. Claude built this site, the quiz and the video from those notes.</span></li>
          <li><strong>Study it here</strong><span>Open a clip and tap a note to replay that moment in slow motion.</span></li>
        </ol>
        <p class="hnote"><span class="ai">AI generated</span> No human coach reviewed this. "You" in the notes means the player in white shorts and a light blue cap.</p>
      </section>
      ${S.sessions.filter((x) => x.id !== s.id && x.players).map((x) => { const lp = localStorage.getItem("film.player"); return `<p class="small"><a href="#/?s=${x.id}${lp && x.players[lp] ? "&player=" + lp : ""}">${esc(x.intro ? x.intro.title : x.title)} →</a></p>`; }).join("")}
      ${highlights()}
      ${hasFeat ? features(s) : ""}
      ${s.summary ? `<h2>The big themes</h2><div class="panel small">${esc(s.summary)}</div>
        <p class="small"><a href="#/themes">See every theme →</a> · <a href="#/compare">Compare two moments →</a> · <a href="#/drills">Practice plan →</a></p>` : ""}
      ${missing || guesses ? `<p class="muted small">${guesses ? `${guesses === 1 ? "1 video is a likely match" : guesses + " videos are likely matches"} (marked). ` : ""}${missing ? `${missing === 1 ? "1 clip has" : missing + " clips have"} notes but no video yet.` : ""}</p>` : ""}
      <h2>Clips</h2>`) + `
      <div class="grid">${shown.map(rallyCard(s)).join("")}</div>`;
    app.innerHTML += `${extras.length ? `<h2>Videos not matched to notes yet</h2>
      <p class="muted small">Tell Claude which clip number one of these is and it gets its notes.</p>
      <div class="grid">${extras.map((e, i) => `<a class="card" href="#/video/${s.id}/${i}">
        <div class="thumb" style="background-image:url('${esc(e.poster)}')">${e.duration ? `<span class="dur">${fmt(e.duration)}</span>` : ""}</div>
        <div class="body"><div class="title small">${esc(e.file)}</div>${e.note ? `<div class="muted small">${esc(e.note)}</div>` : ""}</div></a>`).join("")}</div>` : ""}`;
  }

  // ---------- Rally list: highlights, start-here picks, sorting ----------
  const outcome = (c) => (/point won/i.test(c.title) ? "won" : /point lost/i.test(c.title) ? "lost" : "unclear");
  function rallyIntro(s, shown) {
    const H = s.highlights;
    if (!H) return `<h2>Rallies <span class="muted small">${shown.length} of ${s.clips.length}</span></h2>`;
    const cs = H.callouts.filter((x) => !S.player || x.player === S.player || x.player === "team");
    const num = (id) => { const c = s.clips.find((x) => x.id === id); return c ? `<a href="${clipLink(s.id, c)}">${c.n}</a>` : ""; };
    return `<h2>What stands out</h2>
      <div class="callouts">${cs.map((x) => `<div class="panel callout co-${x.player}"><div class="tt">${esc(x.title)}</div><div class="small">${esc(x.text)}</div>
        ${x.groups ? x.groups.map((g) => `<div class="small muted">${esc(g.l)}: rall${g.clips.length > 1 ? "ies" : "y"} ${g.clips.map(num).join(", ")}</div>`).join("") : x.clips ? `<div class="small muted">Rallies ${x.clips.map(num).join(", ")}</div>` : ""}${x.link ? `<a class="small" href="${x.link}">See the team page →</a>` : ""}</div>`).join("")}</div>
      <p class="small muted">${esc(H.label)}</p>`;
  }
  function rallyList(s, shown, card) {
    const H = s.highlights || { picks: [] };
    const picks = H.picks.filter((p) => !S.player || p.players.includes(S.player));
    const fixes = (c) => c.notes.filter((n) => vis(n) && n.verdict !== "good").length;
    const sorts = [["useful", "Most useful"], ["won", "Wins"], ["lost", "Losses"], ["habit", "By habit"], ["time", "Time order"]].filter(([k]) => (k !== "won" && k !== "lost") || shown.some((c) => outcome(c) === k));
    const tags = [...new Set(shown.flatMap((c) => c.notes.filter((n) => vis(n) && n.verdict !== "good").map((n) => n.tag)))];
    if (S.rsort === "habit" && !tags.includes(S.rtag)) S.rtag = tags[0] || "";
    let list = shown.slice();
    if (S.rsort === "won" || S.rsort === "lost") list = list.filter((c) => outcome(c) === S.rsort);
    if (S.rsort === "habit") list = list.filter((c) => c.notes.some((n) => vis(n) && n.verdict !== "good" && n.tag === S.rtag));
    if (S.rsort === "useful") list.sort((a, b) => fixes(b) - fixes(a) || a.n - b.n);
    const bar = `<div class="rsort" role="group" aria-label="Sort rallies">${sorts.map(([k, l]) => `<button class="pb${S.rsort === k ? " on" : ""}" data-rsort="${k}">${l}</button>`).join("")}</div>
      ${S.rsort === "habit" ? `<div class="rsort">${tags.map((t) => `<button class="chip${S.rtag === t ? " on" : ""}" data-rtag="${esc(t)}">${esc(tagName(t))}</button>`).join("")}</div>` : ""}`;
    const start = S.rsort === "useful" && picks.length ? `<h2 id="start-here">Start here <span class="muted small">${picks.length} rallies worth watching first</span></h2>
      <div class="picks">${picks.map((p) => { const c = s.clips.find((x) => x.id === p.clip); return `<a class="panel pick" href="${clipLink(s.id, c)}">
        <span class="thumb" style="${c.poster ? `background-image:url('${esc(c.poster)}')` : ""}"><span class="num">${c.n}</span></span>
        <span><strong>Rally ${c.n}</strong> ${outcome(c) === "unclear" ? "" : `<span class="chip ${outcome(c) === "won" ? "good" : "bad"}">Point ${outcome(c)}</span>`}<br><span class="small">${esc(p.why)}</span></span></a>`; }).join("")}</div>` : "";
    const grid = `<div class="grid">${list.map(card).join("") || `<p class="muted">No rallies match.</p>`}</div>`;
    const heading = `${S.player ? `Rallies with ${esc(pName(s, S.player))}` : "All rallies"} <span class="muted small">${list.length} of ${s.clips.length}</span>`;
    return `${start}<h2 id="rallies">${S.rsort === "useful" ? `${S.player ? "All your rallies" : "All rallies"} <span class="muted small">${list.length}, most to fix first</span>` : heading}</h2>${bar}${grid}`;
  }
  document.addEventListener("click", (e) => {
    const b = e.target.closest("[data-rsort],[data-rtag]");
    if (!b) return;
    if (b.dataset.rsort) S.rsort = b.dataset.rsort;
    if (b.dataset.rtag) S.rtag = b.dataset.rtag;
    route(true);
    const h = document.getElementById("rallies");
    if (h) h.scrollIntoView({ block: "start" });
  });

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
    if (s.dossier) cards.splice(comic >= 0 ? 1 : 0, 0, `<a class="feat feat-coach" href="#/coach"><div class="fimg yt">★</div>
      <div class="fbody"><span class="kicker">Coaching summary</span><div class="ftitle">Top 5 wins, top 5 fixes, habit grid and clip log</div><div class="small muted">Open the summary →</div></div></a>`);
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
  function fromFix(s, q) {
    const n = +((q && q.get("fix")) || 0);
    const f = n && ((s.home || {})[S.player || "all"] || { fixes: [] }).fixes[n - 1];
    return f ? `<p class="fixfrom">Fix ${n}: ${esc(f.t)}</p>` : "";
  }
  function viewClip(sid, cid, q) {
    const s = S.byId[sid] || S.byId[S.cur];
    const i = s.clips.findIndex((c) => c.id === cid);
    if (i < 0) return viewClips();
    const c0 = s.clips[i];
    const c = s.players ? { ...c0, notes: c0.notes.filter(vis) } : c0;
    const U = s.players ? "Rally" : "Clip";
    const prev = s.clips[i - 1], next = s.clips[i + 1];
    app.innerHTML = `
      <p class="back"><a href="#/rallies">← ${s.players ? "Rallies" : "Clips"}</a></p>
      ${fromFix(s, q)}
      <h1>${s.players ? "" : `Clip ${c.n}: `}${esc(c.title)}</h1>
      ${playerBar(s)}
      <p class="muted small">${esc(c.focus || "")}${c.duration ? " · " + fmt(c.duration) : ""}${c.file ? " · " + esc(c.file) : ""}</p>
      ${c.end_note ? `<p class="small guessline">${esc(c.end_note)}</p>` : ""}
      ${c.match === "guess" ? `<p class="small guessline">Likely match (${esc(c.match_why || "")}). If it's the wrong one, tell Claude.</p>` : ""}
      <div class="layout">
        <div>
          <div id="pl"></div>
          <div class="controls" id="ctl"></div>
          ${c.notes.length ? `<p class="tlkey small"><span class="kg"></span>Good <span class="kb"></span>To fix</p>` : ""}
          ${c.fix ? `<div class="panel fix small"><strong>Fix:</strong> ${esc(c.fix)}</div>` : ""}
        </div>
        <div class="notes" id="notes">${c.notes.map((n, j) => `
          <div class="note ${n.verdict}" data-j="${j}" tabindex="0" role="button" aria-label="Replay: ${esc(n.label)}">
            <div class="t">${fmt(n.start)}${s.players ? ` · <span class="pn pl-${pOf(n)}">${esc(pName(s, pOf(n)))}</span>` : ""}</div>
            <div class="l">${n.verdict === "good" ? "✓ " : ""}${esc(n.label)}</div>
            <div class="small">${esc(n.note)}</div>
            ${n.fix ? `<div class="fx">${esc(n.fix)}</div>` : ""}
            ${n.verdict !== "good" && howFor(n.tag) ? `<a class="howl small" href="${esc(howFor(n.tag).videos[0].url)}" target="_blank" rel="noopener">How to do it right ↗</a>` : ""}
            ${n.overlay ? `<a class="ovl" href="${esc(n.overlay)}" target="_blank" rel="noopener"><img loading="lazy" src="${esc(n.overlay)}" alt="Body position at this moment" onerror="this.parentNode.remove()"><span class="small muted">Yellow lines: body position from pose tracking.</span></a>` : ""}
          </div>`).join("")}
          ${c.notes.length ? "" : `<p class="muted small">${S.player ? `No notes for ${esc(pName(s, S.player))} in this rally.` : "No notes for this rally. The AI notes for it couldn't be confirmed on the video, so they're hidden."}</p>`}
          <p class="muted small">Tap a note to replay that moment slowly.</p>
          ${s.lenses ? s.lenses.decisions.filter((e) => e.clip === c.id && vis(e)).map((e) => `<details class="lensd panel"><summary>What 5 coaches say</summary>${lensCard(s, e, false)}<p class="small"><a href="#/lenses">All rallies →</a></p></details>`).join("") : ""}
        </div>
      </div>
      <div class="pager">
        ${prev ? `<a class="btn" href="${clipLink(s.id, prev)}">← ${U} ${prev.n}</a>` : "<span></span>"}
        ${next ? `<a class="btn" href="${clipLink(s.id, next)}">${U} ${next.n} →</a>` : "<span></span>"}
      </div>`;
    const notesEl = document.getElementById("notes");
    const ctl = makePlayer(document.getElementById("pl"), c, (t, act) => {
      notesEl.querySelectorAll(".note").forEach((el) => el.classList.toggle("active", act.includes(+el.dataset.j)));
    });
    const bar = document.getElementById("ctl");
    if (!ctl.video) return;
    bar.appendChild(rateButtons([ctl], 1));
    const loopBtn = document.createElement("button");
    loopBtn.textContent = "Repeat: off";
    const setLoopUi = () => { loopBtn.textContent = ctl.loop ? "Repeat: on" : "Repeat: off"; loopBtn.classList.toggle("on", !!ctl.loop); };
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
    notesEl.onkeydown = (e) => { if ((e.key === "Enter" || e.key === " ") && e.target.classList.contains("note")) { e.preventDefault(); e.target.click(); } };
    notesEl.onclick = (e) => { if (e.target.closest("a")) return; const el = e.target.closest(".note"); if (el) focusNote(+el.dataset.j); };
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
    const who = S.player || "karl";
    S.sessions.forEach((s) => s.clips.filter((c) => !c.not_karl || who !== "karl").forEach((c) => c.notes.forEach((n, j) => { if (!n.hidden && pOf(n) === who) out.push({ key: `${s.id}:${c.id}:${j}`, s, c, n, j }); })));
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
      `<option value="${m.key}" ${m.key === sel.key ? "selected" : ""}>${m.n.verdict === "good" ? "✓" : "✗"} ${s.players ? "Rally" : "Clip"} ${m.c.n} ${fmt(m.n.start)}: ${esc(m.n.label)}</option>`).join("")}</optgroup>`).join("");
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
        s.clips.forEach((c) => c.notes.forEach((n) => { if (!n.hidden && n.tag === t.id && pOf(n) === (S.player || "karl")) items.push({ s, c, n }); }));
        return { s, items, ...counts(items.map((x) => x.n)) };
      });
      const all = per.flatMap((p) => p.items);
      return { t, per, all, ...counts(all.map((x) => x.n)) };
    }).filter((r) => r.all.length).sort((a, b) => b.bad - a.bad || b.good - a.good);
    const cur = S.byId[S.cur];
    app.innerHTML = `
      <h1>Themes</h1>
      <p class="muted small">Every note is tagged. Problems that keep showing up rise to the top. Each new session adds a line to the trend.${S.player && S.player !== "karl" ? ` Showing ${esc(pName(cur, S.player))}'s notes.` : " Showing Karl's notes."}</p>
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

  // ---------- Coach (from the Coaching Dossier) ----------
  const HABITS = [
    ["Baseline hold", ["baseline-hold"]],
    ["Posture and base", ["waist-hinge", "stance-width"]],
    ["Split-step", ["split-step"]],
    ["Kitchen compact", ["compact-volley", "paddle-ready"]],
    ["Lob and wind", ["lob-footwork", "overhead", "wind"]],
  ];
  const clipChips = (s, ns) => ns.map((n) => { const c = s.clips.find((x) => x.n === n); return c ? `<a class="chip" href="${clipLink(s.id, c)}">${s.players ? "Rally" : "Clip"} ${n}</a>` : ""; }).join("");
  const today = () => new Date().toLocaleDateString("en-CA");
  const drillKey = (s) => `film.drills.${s.id}.${today()}`;
  const getDone = (s) => { try { return JSON.parse(localStorage.getItem(drillKey(s)) || "[]"); } catch { return []; } };

  // Court diagram: 20 x 44 ft court, 8 px per ft, 20 px margin. Near side (you) is at the bottom.
  const CX = (ft) => 20 + ft * 8, CY = (ft) => 20 + ft * 8; // ft from left sideline, ft from far baseline
  const SCEN = [
    { name: "Baseline hold", clips: [1, 10],
      obs: { title: "Clip 1: creeping in after the serve", you: [5, 40.5], ptr: [15, 43], arrows: [[5, 43.5, 5, 40.5]], text: "Momentum carries you 3 to 4 ft inside the baseline before the return lands." },
      mod: { title: "Clip 10: patient hold, then walk in together", you: [5, 45.5], ptr: [15, 45.5], arrows: [[5, 45, 5, 38], [15, 45, 15, 38]], text: "Hold 1 to 2 ft behind the baseline, hit the soft drop, then advance side by side." },
      cue: "Hold 1 to 2 ft behind the baseline, hop as they hit, drop and advance together." },
    { name: "Ready stance", clips: [3, 8],
      obs: { title: "Clips 3 and 8: folded at the waist, wide straddle", you: [6, 29.5], ptr: [14, 29.5], feet: 4, text: "A deep waist hinge drops your eyes and an ultra-wide stance locks your hips." },
      mod: { title: "Model: tall chest, shoulder-width feet", you: [6, 29.5], ptr: [14, 29.5], feet: 2, text: "Proud chest, soft knees, feet shoulder-width plus 2 inches, paddle up in front." },
      cue: "Proud chest, soft knees, shoulder-width plus 2 inches." },
    { name: "Kitchen volley path", clips: [9, 10],
      obs: { title: "Clip 9: big swing from behind the shoulder", you: [6, 30], ptr: [14, 30], swing: "big", text: "A long backswing makes the volley late and hard to control." },
      mod: { title: "Clip 10 at 0:08.2: short punch out in front", you: [6, 30], ptr: [14, 30], swing: "short", text: "Almost no backswing. Contact out in front at chest height." },
      cue: "Paddle up at chest, elbow tucked, short punch out in front." },
    { name: "Lob footwork", clips: [5, 11],
      obs: { title: "Clip 11 at 0:07.5: backpedaling straight back", you: [8, 30], ptr: [14, 30], arrows: [[8, 30, 8, 38]], text: "Backpedaling makes the overhead fade and risks a fall." },
      mod: { title: "Model: drop-step sideways, then turn and run", you: [8, 30], ptr: [14, 30], arrows: [[8, 30, 5, 32], [5, 32, 5, 39]], text: "Turn sideways right away, point your free hand up, or let a deep lob bounce and reset." },
      cue: "Drop-step sideways, never backpedal, point your free hand up." },
    { name: "Drive in the wind", clips: [1],
      obs: { title: "Clip 1: full-power drive into 20 mph gusts", you: [5, 43], ptr: [15, 43], drive: "long", text: "A flat, full-power third-shot drive rides the wind and sails long." },
      mod: { title: "Target: dipping topspin at 65 to 70%", you: [5, 43], ptr: [15, 43], drive: "dip", text: "Take some pace off and add topspin so the ball dips at the returner's feet." },
      cue: "About 65 to 70% pace with topspin, aimed at the returner's feet." },
    { name: "Wind serve", clips: [13],
      obs: { title: "Clip 13: screwball serve into 20 mph gusts", you: [14, 45], ptr: [6, 45], serve: "wild", text: "You went for a screwball serve but forgot to open the paddle face. With the wind, it hit the non-returner: a Nasty Nelson." },
      mod: { title: "Target: open the face, or pick more margin", you: [14, 45], ptr: [6, 45], serve: "safe", text: "Open the paddle face on the screwball serve. In strong gusts, a serve with more margin is the safer pick." },
      cue: "Screwball serve: open the paddle face." },
  ];
  function courtSvg(v) {
    const p = (x, y) => `${CX(x)},${CY(y)}`;
    let g = "";
    (v.arrows || []).forEach(([x1, y1, x2, y2]) => { g += `<line x1="${CX(x1)}" y1="${CY(y1)}" x2="${CX(x2)}" y2="${CY(y2)}" class="arw" marker-end="url(#ah)"/>`; });
    if (v.feet) { const [x, y] = v.you, w = v.feet * 4; g += `<rect x="${CX(x) - w / 2 - 3}" y="${CY(y) + 12}" width="6" height="9" rx="2" class="ft"/><rect x="${CX(x) + w / 2 - 3}" y="${CY(y) + 12}" width="6" height="9" rx="2" class="ft"/>`; }
    if (v.swing === "big") g += `<path d="M ${CX(v.you[0]) + 10} ${CY(v.you[1]) + 26} A 34 34 0 1 1 ${CX(v.you[0]) + 4} ${CY(v.you[1]) - 22}" class="arw bad" marker-end="url(#ah)"/>`;
    if (v.swing === "short") g += `<line x1="${CX(v.you[0]) + 8}" y1="${CY(v.you[1]) - 6}" x2="${CX(v.you[0]) + 8}" y2="${CY(v.you[1]) - 26}" class="arw good" marker-end="url(#ah)"/>`;
    if (v.serve === "wild") g += `<path d="M ${p(14, 44.5)} Q ${p(16, 24)} ${p(6.5, 15.5)}" class="arw bad" marker-end="url(#ah)"/><circle cx="${CX(6)}" cy="${CY(14.5)}" r="9" class="opp"/><text x="${CX(15)}" y="${CY(21)}" class="lbl">gusts</text>`;
    if (v.serve === "safe") g += `<path d="M ${p(14, 44.5)} Q ${p(10, 20)} ${p(5, 6)}" class="arw good" marker-end="url(#ah)"/>`;
    if (v.drive === "long") g += `<path d="M ${p(5, 42)} Q ${p(8, 16)} ${p(9, -1.5)}" class="arw bad" marker-end="url(#ah)"/><text x="${CX(15)}" y="${CY(8)}" class="lbl">sails long</text>`;
    if (v.drive === "dip") g += `<path d="M ${p(5, 42)} Q ${p(8, 22)} ${p(9, 9)}" class="arw good" marker-end="url(#ah)"/><circle cx="${CX(9)}" cy="${CY(9)}" r="4" class="ball"/>`;
    const dot = ([x, y], t, cls) => `<circle cx="${CX(x)}" cy="${CY(y)}" r="11" class="${cls}"/><text x="${CX(x)}" y="${CY(y) + 4}" class="dl">${t}</text>`;
    return `<svg viewBox="0 0 200 400" class="court" role="img" aria-label="${esc(v.title)}">
      <defs><marker id="ah" viewBox="0 0 10 10" refX="7" refY="5" markerWidth="5" markerHeight="5" orient="auto-start-reverse"><path d="M0,0 L10,5 L0,10 z" fill="currentColor"/></marker></defs>
      <rect x="${CX(0)}" y="${CY(0)}" width="160" height="352" class="cr"/>
      <rect x="${CX(0)}" y="${CY(15)}" width="160" height="112" class="kz"/>
      <line x1="${CX(0)}" y1="${CY(22)}" x2="${CX(20)}" y2="${CY(22)}" class="net"/>
      <line x1="${CX(10)}" y1="${CY(0)}" x2="${CX(10)}" y2="${CY(15)}" class="ln"/><line x1="${CX(10)}" y1="${CY(29)}" x2="${CX(10)}" y2="${CY(44)}" class="ln"/>
      <text x="${CX(10)}" y="${CY(22) - 4}" class="lbl">NET</text><text x="${CX(10)}" y="${CY(44) + 14}" class="lbl">YOUR BASELINE</text>
      ${g}${dot(v.ptr, "P", "ptr")}${dot(v.you, "YOU", "you")}</svg>`;
  }

  function viewCoach() {
    const s = S.byId[S.cur];
    const D = s.dossier;
    if (!D) {
      const ps = s.player_summary || {};
      const ks = Object.keys(ps).filter((k) => !S.player || k === S.player);
      app.innerHTML = `<div class="hero"><div class="eyebrow">Coaching summary</div><h1 class="htitle">${esc(s.title)}: what Gemini saw</h1>
        <p class="hsub"><span class="ai">AI generated</span> Top wins and fixes from Google Gemini's review of the whole video.</p></div>${playerBar(s)}
        ${ks.length ? ks.map((k) => `<div class="panel tp good"><div class="tt">${esc(pName(s, k))}: keep doing</div><ul class="small">${ps[k].top_wins.map((x) => `<li>${esc(x)}</li>`).join("")}</ul></div>
          <div class="panel tp bad"><div class="tt">${esc(pName(s, k))}: fix first</div><ul class="small">${ps[k].top_fixes.map((x) => `<li>${esc(x)}</li>`).join("")}</ul></div>`).join("") : `<p class="muted">No coaching summary for this session yet.</p>`}
        <p><a class="btn" href="#/drills">See the drills →</a></p>`;
      return;
    }
    const done = getDone(s);
    const mins = (s.drills || []).filter((d, i) => done.includes(i)).reduce((a, d) => a + d.minutes, 0);
    const totMin = (s.drills || []).reduce((a, d) => a + d.minutes, 0);
    // Habit grid, built from the timed notes on each clip.
    const cell = (c, tags) => {
      const ns = c.notes.filter((n) => tags.includes(n.tag));
      if (!ns.length) return `<span class="hc none" title="Not covered in Clip ${c.n}"></span>`;
      const g = ns.some((n) => n.verdict === "good"), b = ns.some((n) => n.verdict !== "good");
      const k = g && b ? "mixed" : g ? "good" : "bad";
      return `<a class="hc ${k}" href="${clipLink(s.id, c, ns[0].start)}" title="Clip ${c.n}: ${esc(ns.map((n) => n.label).join(", "))}">${c.n}</a>`;
    };
    const cats = [...new Set(Object.values(D.log).map((x) => x[0]))];
    const stats = [["Clips reviewed", s.clips.length], ["Strengths", D.wins.length], ["Top fixes", D.fixes.length], ["Drills today", `${done.length}/${(s.drills || []).length}`, `${mins} of ${totMin} min`]];
    app.innerHTML = `
      <div class="hero"><div class="eyebrow">Coaching summary</div>
        <h1 class="htitle">What the ${s.clips.length} clips say about your game</h1>
        <p class="hsub">Five things to keep doing, five fixes worth the most, and where each one shows up on video. <span class="ai">AI generated</span> ${esc(D.credit)}</p></div>
      <nav class="jump"><a data-to="cpat">Habits</a><a data-to="ctop">Top 5</a><a data-to="ccourt">On the court</a><a data-to="clog">Clip log</a><a data-to="clib">Reading</a><a href="#/drills">Drills →</a></nav>
      <div class="stats">${stats.map(([k, v, sub]) => `<div class="stat"><div class="sv">${v}</div><div class="sk">${k}</div>${sub ? `<div class="small muted">${sub}</div>` : ""}</div>`).join("")}</div>

      <h2 id="cpat">Habits across the session</h2>
      <p class="small muted">Each square is a clip. <span class="g">Green</span> means the notes praise it, <span class="b">red</span> means they flag it, <span class="mx">yellow</span> means both. Tap a square to jump to that moment.</p>
      <div class="panel hm">${HABITS.map(([name, tags]) => `<div class="hr"><div class="hn">${name}</div><div class="hcs" style="--n:${s.clips.length}">${s.clips.map((c) => cell(c, tags)).join("")}</div></div>`).join("")}</div>

      <h2 id="ctop">Top 5</h2>
      <div class="two">
        <div><h3 class="g">Keep doing</h3>${D.wins.map((w, i) => `<div class="panel tp good"><div class="tt">${i + 1}. ${esc(w.title)}</div><div class="small">${esc(w.text)}</div><div class="small cue">Model rep: ${esc(w.model)}</div><div class="chips">${clipChips(s, w.clips)}</div></div>`).join("")}</div>
        <div><h3 class="b">Fix first</h3>${D.fixes.map((w, i) => `<div class="panel tp bad"><div class="tt">${i + 1}. ${esc(w.title)}</div><div class="small">${esc(w.text)}</div><div class="small cue">Say to yourself: "${esc(w.cue)}"</div><div class="chips">${clipChips(s, w.clips)}</div></div>`).join("")}</div>
      </div>

      <h2 id="ccourt">On the court</h2>
      <p class="small muted">Pick a situation, then flip between what the clip shows and the target. Positions are a sketch, not traced from the video.</p>
      <div class="chips scen">${SCEN.map((x, i) => `<button class="sc" data-i="${i}">${esc(x.name)}</button>`).join("")}</div>
      <div class="panel cv"><div class="tog"><button data-m="obs">What the clip shows</button><button data-m="mod">The target</button></div><div class="cvb" id="cvb"></div></div>

      <h2 id="clog">Clip log</h2>
      <div class="filt"><input id="lq" type="search" placeholder="Search: split-step, backpedal, wind..." aria-label="Search clips">
        <select id="lc"><option value="">All shot types</option>${cats.map((c) => `<option>${esc(c)}</option>`).join("")}</select>
        <select id="ls"><option value="">All results</option><option>Major win</option><option>Minor polish</option><option>Key fix</option></select></div>
      <div id="lres" class="small muted"></div><div id="llist" class="loglist"></div>

      <h2 id="clib">Further reading</h2>
      <p class="small muted">Articles and videos the dossier drew on, listed by title so you can search for them.</p>
      ${D.library.map((g) => `<div class="panel lib"><div class="tt">${esc(g.topic)}</div><div class="chips">${clipChips(s, g.clips)}</div><ul class="small">${g.items.map((t) => `<li>${esc(t)}</li>`).join("")}</ul></div>`).join("")}`;

    document.querySelectorAll(".jump [data-to]").forEach((a) => (a.onclick = () => document.getElementById(a.dataset.to).scrollIntoView({ behavior: "smooth" })));
    // Court visualizer
    let si = 0, mode = "obs";
    const drawCourt = () => {
      const x = SCEN[si], v = x[mode];
      document.querySelectorAll(".sc").forEach((b) => b.classList.toggle("on", +b.dataset.i === si));
      document.querySelectorAll(".tog button").forEach((b) => b.classList.toggle("on", b.dataset.m === mode));
      document.getElementById("cvb").innerHTML = `<div class="cvsvg ${mode}">${courtSvg(v)}</div><div><div class="tt ${mode === "obs" ? "b" : "g"}">${esc(v.title)}</div><p class="small">${esc(v.text)}</p><p class="small cue">"${esc(x.cue)}"</p><div class="chips">${clipChips(s, x.clips)}</div></div>`;
    };
    document.querySelectorAll(".sc").forEach((b) => (b.onclick = () => { si = +b.dataset.i; mode = "obs"; drawCourt(); }));
    document.querySelectorAll(".tog button").forEach((b) => (b.onclick = () => { mode = b.dataset.m; drawCourt(); }));
    drawCourt();

    // Clip log
    const bullets = (c) => (D.endcards && D.endcards[c.n]) || [
      ...c.notes.filter((n) => n.verdict === "good").slice(0, 2).map((n) => `${n.label} (${fmt(n.start)}): ${n.note}`),
      ...c.notes.filter((n) => n.verdict !== "good").slice(0, 2).map((n) => `Work on: ${n.fix || n.note} (${fmt(n.start)})`),
    ];
    const stCls = { "Major win": "good", "Key fix": "bad", "Minor polish": "mixed" };
    const drawLog = () => {
      const q = document.getElementById("lq").value.trim().toLowerCase(), fc = document.getElementById("lc").value, fs = document.getElementById("ls").value;
      const rows = s.clips.filter((c) => {
        const [cat, st, role] = D.log[c.n] || ["", "", ""];
        if (fc && cat !== fc) return false;
        if (fs && st !== fs) return false;
        if (!q) return true;
        const hay = [`clip ${c.n}`, c.title, c.file, role, cat, st, ...c.notes.flatMap((n) => [n.label, n.note, n.fix, tagName(n.tag), fmt(n.start)])].join(" ").toLowerCase();
        return hay.includes(q);
      });
      document.getElementById("lres").textContent = `Showing ${rows.length} of ${s.clips.length} clips`;
      document.getElementById("llist").innerHTML = rows.map((c) => {
        const [cat, st, role] = D.log[c.n] || ["", "", ""];
        return `<details class="panel lg"><summary><span class="ln2">Clip ${c.n}</span> <strong>${esc(c.title)}</strong> <span class="chip ${stCls[st] || ""}">${esc(st)}</span><div class="small muted">${esc(cat)} · ${esc(role)} · ${fmt(c.duration)}</div></summary>
          <div class="lgb"><div class="small"><strong>End-card bullets</strong> <button class="cp" data-n="${c.n}">Copy</button></div>
          <ul class="small">${bullets(c).map((b) => `<li>${esc(b)}</li>`).join("")}</ul>
          <div class="small"><strong>Timestamped notes</strong></div>
          <ul class="small">${c.notes.map((n) => `<li><a href="${clipLink(s.id, c, n.start)}"><span class="${n.verdict === "good" ? "g" : "b"}">${fmt(n.start)}</span> ${esc(n.label)}</a>: ${esc(n.note)}</li>`).join("")}</ul>
          <a class="btn" href="${clipLink(s.id, c)}">Watch Clip ${c.n}</a></div></details>`;
      }).join("");
      document.querySelectorAll(".cp").forEach((b) => (b.onclick = async (e) => {
        e.preventDefault();
        const c = s.clips.find((x) => x.n === +b.dataset.n);
        const txt = `Clip ${c.n}: ${c.title}\n` + bullets(c).map((x) => "- " + x).join("\n");
        try { await navigator.clipboard.writeText(txt); b.textContent = "Copied"; } catch { b.textContent = "Copy failed"; }
        setTimeout(() => (b.textContent = "Copy"), 1500);
      }));
    };
    ["lq", "lc", "ls"].forEach((id) => document.getElementById(id).addEventListener("input", drawLog));
    drawLog();
  }

  // ---------- Progress across sessions ----------
  // Every problem across dates, from the checked notes only. A rally counts toward a problem when a note
  // shows that part of the game in it, good or bad. Status needs later clips of the same situation.
  function trendData(who) {
    const sess = S.sessions.slice().sort((a, b) => a.date.localeCompare(b.date));
    const per = sess.map((s) => {
      const by = {};
      s.clips.filter((c) => !c.not_karl || who !== "karl").forEach((c) => c.notes.forEach((n, j) => {
        if (n.hidden || pOf(n) !== who) return;
        const r = (by[n.tag] = by[n.tag] || { seen: new Set(), bad: new Set(), good: new Set(), badM: [], goodM: [] });
        const m = { key: `${s.id}:${c.id}:${j}`, s, c, n };
        r.seen.add(c.id);
        if (n.verdict === "good") { r.good.add(c.id); r.goodM.push(m); } else { r.bad.add(c.id); r.badM.push(m); }
      }));
      return { s, by };
    }).filter((x) => Object.keys(x.by).length);
    const tags = [...new Set(per.flatMap((x) => Object.keys(x.by)))];
    const rows = tags.map((t) => {
      const d = per.map((x) => x.by[t] || null);
      const rate = (r) => (r && r.seen.size ? r.bad.size / r.seen.size : null);
      const badI = d.map((r, i) => (r && r.bad.size ? i : -1)).filter((i) => i >= 0);
      const last = d[d.length - 1];
      let st;
      if (!badI.length) st = "strength";
      else if (per.length < 2 || !last) st = "unknown";
      else if (badI.length === 1 && badI[0] === d.length - 1) st = "new";
      else if (!last.bad.size && last.good.size) st = "fixed";
      else if (rate(last) < rate(d[badI[0]]) - 0.2 && last.good.size) st = "better";
      else st = "ongoing";
      const before = badI.length ? d[badI[0]].badM[0] : null;
      const after = last ? ((st === "fixed" || st === "better" || st === "strength") ? last.goodM[0] : last.badM[0]) : null;
      return { t, d, st, before, after, few: last ? last.seen.size < 3 : true, rate };
    });
    return { per, rows };
  }
  const ST = {
    ongoing: ["Ongoing", "bad"], better: ["Getting better", "mixed"], fixed: ["Looks fixed", "good"],
    new: ["New", "bad"], unknown: ["Not enough video to tell", ""], strength: ["Going well", "good"],
  };
  const ST_ORDER = ["ongoing", "new", "better", "fixed", "unknown"];
  // ---------- Serving ----------
  let SV = null;
  function viewServes() {
    if (!SV) {
      app.innerHTML = `<p class="muted">Loading...</p>`;
      fetch("data/serves.json").then((r) => r.json()).then((d) => { SV = d; if (location.hash.startsWith("#/serves")) viewServes(); });
      return;
    }
    const d = SV;
    const conf = { low: "low confidence", medium: "medium confidence", high: "high confidence" };
    const card = (v) => `<article class="panel svc" id="serve-${v.n}">
        <div class="svhead"><h2 class="bh">${esc(v.title)}</h2><span class="chip">${esc(v.view)}</span></div>
        <div class="svbody">
          <div class="svvid"><video src="${esc(v.src)}" poster="${esc(v.poster)}" data-n="${esc(v.src)}" data-s="${esc(v.slow)}" controls playsinline loop muted preload="none"></video>
            <div class="svsp" role="group" aria-label="Speed"><button class="pb on" data-sv="n">Normal</button><button class="pb" data-sv="s">¼ speed</button></div></div>
          <div class="svtxt">
            <p><strong>Claude's frame check:</strong> ${esc(v.seen)}</p>
            ${v.gemini ? `<p><strong>Gemini's review:</strong> ${esc(v.gemini.type)}, ${esc(conf[v.gemini.conf] || v.gemini.conf)}.</p>
              <ul class="svl"><li><span class="g">Good:</span> ${esc(v.gemini.good)}</li>${v.gemini.fix ? `<li><span class="b">Fix:</span> ${esc(v.gemini.fix)}</li>` : ""}${v.gemini.note ? `<li>${esc(v.gemini.note)}</li>` : ""}</ul>`
              : `<p class="muted small"><strong>Gemini's review:</strong> skipped this serve.</p>`}
            <a class="small" href="#/clip/${esc(v.date)}/${esc(v.clip)}">Open the full clip →</a>
          </div>
        </div></article>`;
    app.innerHTML = `<p class="noprint"><a href="#/">← Home</a></p>
      <div class="hero"><div class="eyebrow">Serving</div><h1 class="htitle">${esc(d.title)}</h1><p>${esc(d.sub)}</p></div>
      <section class="panel svp"><h2 class="bh">What Claude and Gemini agree on</h2><ul>${d.agree.map((x) => `<li>${esc(x)}</li>`).join("")}</ul>
        <h2 class="bh">What Gemini's review would work on</h2><ul>${d.gemini_points.map((x) => `<li>${esc(x)}</li>`).join("")}</ul>
        <p class="small muted">${esc(d.gemini_caveat)}</p></section>
      ${d.serves.map(card).join("")}
      <section class="panel svp"><h2 class="bh">3D serve lab</h2>${d.lab.ready ? `<p>${esc(d.lab.note)}</p><p><a class="btn" href="${esc(d.lab.href)}" target="_blank" rel="noopener">Open the 3D lab ↗</a></p>` : `<p class="muted">${esc(d.lab.note)}</p>`}</section>
      <p class="small muted">${esc(d.later)}</p>`;
    app.querySelectorAll(".svsp").forEach((g) => g.addEventListener("click", (e) => {
      const b = e.target.closest("[data-sv]"); if (!b) return;
      const vid = g.parentElement.querySelector("video");
      g.querySelectorAll(".pb").forEach((x) => x.classList.toggle("on", x === b));
      vid.src = b.dataset.sv === "s" ? vid.dataset.s : vid.dataset.n; vid.play().catch(() => {});
    }));
  }
  function viewProgress() {
    const names = {};
    S.sessions.forEach((s) => Object.entries(s.players || { karl: { name: "Karl" } }).forEach(([k, v]) => (names[k] = v.name)));
    const who = S.player && names[S.player] ? S.player : "karl";
    const order = ["karl", ...Object.keys(names).filter((k) => k !== "karl")];
    const top = order.filter((k) => !/^[a-z]$/.test(k)), rest = order.filter((k) => /^[a-z]$/.test(k));
    const pbtn = (k) => `<button class="pb${k === who ? " on" : ""}" data-player="${k}">${esc(names[k])}</button>`;
    const { per, rows } = trendData(who);
    const short = (s) => dLabel(s);
    const cols = `grid-template-columns:repeat(${Math.max(1, per.length)},1fr)`;
    const probs = rows.filter((r) => r.st !== "strength").sort((a, b) => ST_ORDER.indexOf(a.st) - ST_ORDER.indexOf(b.st));
    const goods = rows.filter((r) => r.st === "strength").sort((a, b) => b.d.reduce((n, r) => n + (r ? r.good.size : 0), 0) - a.d.reduce((n, r) => n + (r ? r.good.size : 0), 0));
    const cell = (r) => r ? `<span class="tcell"><span class="tbar"><span class="tfill" style="width:${(r.bad.size / r.seen.size) * 100}%"></span></span><span class="small">${r.bad.size} of ${r.seen.size}</span></span>`
      : `<span class="tcell small muted">not seen</span>`;
    const link = (r) => {
      const a = r.before, b = r.after;
      if (a && b && a.key !== b.key) return `<a class="small" href="#/compare?a=${encodeURIComponent(a.key)}&b=${encodeURIComponent(b.key)}&player=${who}">Watch ${esc(short(a.s))} next to ${esc(short(b.s))} →</a>`;
      const m = a || b;
      return m ? `<a class="small" href="${clipLink(m.s.id, m.c, m.n.start)}">Watch it →</a>` : "";
    };
    app.innerHTML = `
      <div class="hero"><div class="eyebrow">Over time</div><h1 class="htitle">${who === "karl" ? "Your" : `${esc(names[who])}'s`} problems across dates</h1>
      <p class="hsub">Each bar is the share of rallies with the problem, out of the rallies where that part of the game shows.</p></div>
      <div class="pbar">${top.map(pbtn).join("")}</div>
      ${per.length < 2 ? `<p class="small muted">Only one date has checked notes for ${esc(names[who])} so far. Trends start with the next date.</p>` : ""}
      <div class="trow thead small muted" style="${cols}">${per.map((x) => `<span>${esc(short(x.s))}</span>`).join("")}</div>
      ${probs.map((r) => { const [lab, cls] = ST[r.st]; return `<div class="panel tprob"><div class="head"><strong>${esc(tagName(r.t))}</strong><span class="chip ${cls}">${lab}</span></div>
        <div class="trow" style="${cols}">${r.d.map(cell).join("")}</div>
        ${r.st !== "unknown" && r.few ? `<p class="small muted">Few rallies on the latest date, so this could change.</p>` : ""}
        ${link(r)}</div>`; }).join("") || `<p class="muted">No problems noted for ${esc(names[who])} yet.</p>`}
      ${goods.length ? `<h2>Going well</h2><div class="panel">${goods.map((r) => `<div class="gw"><strong>${esc(tagName(r.t))}</strong> <span class="small muted">${r.d.map((x, i) => x ? `${esc(short(per[i].s))}: ${x.good.size}` : "").filter(Boolean).join(" · ")} good</span> ${r.after ? `<a class="small" href="${clipLink(r.after.s.id, r.after.c, r.after.n.start)}">Watch →</a>` : ""}</div>`).join("")}</div>` : ""}
      <p class="small muted">Rough guide only. The camera angle, the wind (20 mph on Dec 19) and who you played with change what the video can show.</p>
      ${who === "karl" ? beforeAfter() : ""}
      <h2>Ask your own questions</h2>
      <p class="small">All the notes from every session are in one file you can load into a Gemini Gem: <a href="data/all-sessions.json" download>all-sessions.json</a>.</p>
      ${rest.length ? `<details class="others"${rest.includes(who) ? " open" : ""}><summary>Other players</summary><div class="pbar">${rest.map(pbtn).join("")}</div></details>` : ""}`;
  }

  function beforeAfter() {
    const src = S.sessions.find((s) => s.before_after);
    if (!src) return "";
    const RES = { better: ["Better", "good"], mixed: ["Mixed", "mixed"], same: ["Still there", "bad"] };
    const mom = ([sid, cid, t]) => {
      const s = S.byId[sid], c = s && s.clips.find((x) => x.id === cid);
      if (!c) return null;
      const j = c.notes.findIndex((n) => !n.hidden && pOf(n) === "karl" && Math.abs(n.start - t) < 0.05);
      return { s, c, j, n: c.notes[j], key: `${sid}:${cid}:${j}` };
    };
    const card = (m, lbl) => `<a class="bacard" href="${clipLink(m.s.id, m.c, m.n.start)}"><span class="thumb" style="${m.c.poster ? `background-image:url('${esc(m.c.poster)}')` : ""}"></span>
      <span class="small"><strong>${lbl}</strong> · ${m.s.players ? "Rally" : "Clip"} ${m.c.n}<br>${m.n.verdict === "good" ? "✓ " : ""}${esc(m.n.label)}</span></a>`;
    return `<h2>Before and after</h2><p class="small muted">The same habit for Karl on Dec 19 and Dec 20. Tap a picture to watch, or watch both side by side.</p>
      ${src.before_after.map((b) => { const A = mom(b.a), B = mom(b.b); if (!A || !B || A.j < 0 || B.j < 0) return ""; const [rl, rc] = RES[b.result];
        return `<div class="panel ba"><div class="head"><strong>${esc(tagName(b.tag))}</strong><span class="chip ${rc}">${rl}</span></div>
          <div class="bapair">${card(A, "Dec 19")}${card(B, "Dec 20")}</div>
          <div class="small">${esc(b.note)}</div>
          <a class="small" href="#/compare?a=${encodeURIComponent(A.key)}&b=${encodeURIComponent(B.key)}&player=karl&s=${src.id}">Watch side by side →</a></div>`; }).join("")}`;
  }

  // ---------- Drills ----------
  function viewDrills() {
    const s = S.byId[S.cur];
    const ds = s.drills || [];
    const nk = `film.notes.${s.id}`;
    let done = getDone(s), cur = 0, left = (ds[0] ? ds[0].minutes * 60 : 0), tick = null;
    const save = () => localStorage.setItem(drillKey(s), JSON.stringify(done));
    const mm = (x) => `${String(Math.floor(x / 60)).padStart(2, "0")}:${String(x % 60).padStart(2, "0")}`;
    const show = (d) => !S.player || !d.who || d.who === "both" || d.who === S.player;
    const idx = ds.map((d, i) => i).filter((i) => show(ds[i]));
    if (idx.length) { cur = idx[0]; left = ds[cur].minutes * 60; }
    const tot = idx.reduce((a, i) => a + ds[i].minutes, 0);
    const whoL = (w) => (w === "both" ? "Together" : "For " + pName(s, w));
    const byClaude = ds.some((d) => d.source === "Claude");
    app.innerHTML = `
      <div class="hero"><div class="eyebrow">Practice plan${S.player ? " for " + esc(pName(s, S.player)) : ""}</div><h1 class="htitle">${tot} minutes, ${idx.length} drills</h1>
      <p class="hsub">Tick them off and run the timer. Ticks stay on this phone.</p></div>
      ${playerBar(s)}
      <div class="stats"><div class="stat"><div class="sv" id="dcount"></div><div class="sk">Done today</div><div class="small muted" id="dmin"></div></div></div>
      <div class="panel timer"><div class="small muted">Timer</div><div class="tname" id="tname"></div><div class="tclock" id="tclock"></div>
        <div class="controls"><button id="tgo" class="on">Start</button><button id="treset">Reset</button></div></div>
      ${idx.map((i, k) => [ds[i], i, k]).map(([d, i, k]) => `<div class="panel theme drill${d.who ? " who-" + d.who : ""}" id="dr${i}">
        ${d.who && (!S.player || d.who === "both") ? `<div class="small whol">${esc(whoL(d.who))}</div>` : ""}
        <div class="head"><label class="ck"><input type="checkbox" data-i="${i}" ${done.includes(i) ? "checked" : ""}> <strong>${k + 1}. ${esc(d.name)}</strong></label><span class="small muted">${d.minutes} min</span></div>
        ${d.fixes ? `<div class="small cue">${esc(d.fixes)}</div>` : ""}
        <div class="small">${esc(d.how)}</div>
        ${drillAnim(d.anim)}
        ${d.video ? `<div class="small"><a href="${esc(d.video.url)}" target="_blank" rel="noopener">▶ ${esc(d.video.title)}</a> <span class="muted">· ${esc(d.video.channel)}. Shows the skill this drill builds.</span></div>` : ""}
        ${d.card ? `<a class="dcard" href="${esc(d.card)}" target="_blank" rel="noopener"><img loading="lazy" src="${esc(d.card)}" width="1000" height="1000" alt="Drill card: ${esc(d.name)}"></a>` : ""}
        ${d.card_note ? `<div class="small muted">${esc(d.card_note)}</div>` : ""}
        ${d.source && d.source !== "Gemini" && d.source !== "Claude" ? `<div class="small muted">Source: ${esc(d.source)}</div>` : ""}
        <div class="chips">${clipChips(s, d.clips || [])}${d.tag ? `<a class="chip" href="#/themes">${esc(tagName(d.tag))}</a>` : ""}<button class="chip ld" data-i="${i}">Load in timer</button></div>
      </div>`).join("") || `<p class="muted">No drills for this session.</p>`}
      ${howtoSection(s, "How-to videos")}
      <h2>Court notes</h2><textarea id="dnotes" rows="5" placeholder="How did the drills feel today? What clicked, what didn't?"></textarea>
      <p class="controls"><button id="dexp">Download summary (.txt)</button><button id="dclr">Clear today's ticks</button></p>`;
    const ta = document.getElementById("dnotes");
    ta.value = localStorage.getItem(nk) || "";
    ta.oninput = () => localStorage.setItem(nk, ta.value);
    const drawCount = () => {
      const dv = idx.filter((i) => done.includes(i));
      document.getElementById("dcount").textContent = `${dv.length}/${idx.length}`;
      document.getElementById("dmin").textContent = `${dv.reduce((a, i) => a + ds[i].minutes, 0)} of ${tot} min`;
    };
    const drawT = () => {
      document.getElementById("tname").textContent = ds[cur] ? ds[cur].name : "";
      document.getElementById("tclock").textContent = mm(left);
      document.getElementById("tgo").textContent = tick ? "Pause" : (left === 0 ? "Done" : "Start");
      document.querySelectorAll(".ld").forEach((b) => (b.textContent = +b.dataset.i === cur ? "In timer" : "Load in timer"));
    };
    const stop = () => { if (tick) clearInterval(tick); tick = null; };
    const beep = () => { try { const a = new AudioContext(), o = a.createOscillator(); o.connect(a.destination); o.frequency.value = 880; o.start(); o.stop(a.currentTime + 0.6); } catch {} if (navigator.vibrate) navigator.vibrate([300, 150, 300]); };
    document.getElementById("tgo").onclick = () => {
      if (tick) { stop(); return drawT(); }
      if (left === 0) return;
      tick = setInterval(() => {
        left = Math.max(0, left - 1);
        if (left === 0) { stop(); beep(); if (!done.includes(cur)) { done.push(cur); save(); const cb = document.querySelector(`input[data-i="${cur}"]`); if (cb) cb.checked = true; drawCount(); } }
        drawT();
      }, 1000);
      drawT();
    };
    document.getElementById("treset").onclick = () => { stop(); left = ds[cur].minutes * 60; drawT(); };
    document.querySelectorAll(".ld").forEach((b) => (b.onclick = () => { stop(); cur = +b.dataset.i; left = ds[cur].minutes * 60; drawT(); window.scrollTo({ top: 0, behavior: "smooth" }); }));
    document.querySelectorAll(".drill input").forEach((cb) => (cb.onchange = () => { const i = +cb.dataset.i; done = cb.checked ? [...new Set([...done, i])] : done.filter((x) => x !== i); save(); drawCount(); }));
    document.getElementById("dclr").onclick = () => { done = []; save(); document.querySelectorAll(".drill input").forEach((cb) => (cb.checked = false)); drawCount(); };
    document.getElementById("dexp").onclick = () => {
      const txt = `Film Room practice: ${s.title} (${today()})\n\n` + idx.map((i) => `[${done.includes(i) ? "x" : " "}] ${ds[i].name} (${ds[i].minutes} min)`).join("\n") + `\n\nNotes:\n${ta.value}\n`;
      const a = document.createElement("a"); a.href = URL.createObjectURL(new Blob([txt], { type: "text/plain" })); a.download = `practice-${today()}.txt`; a.click();
    };
    stopFns.push(stop);
    drawCount(); drawT();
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
