/* Every Seat: page logic. Image math lives in core.js (MummyCore). */
{
  const C = window.MummyCore;
  const $ = (id) => document.getElementById(id);
  const LS_TPL = 'everyseat.template.v2.', LS_RIDE = 'everyseat.ride';
  const APP = 'every-seat';

  // ---------- state ----------
  let ride = 'mummy';
  try { ride = localStorage.getItem(LS_RIDE) || 'mummy'; } catch (e) { /* storage may be off */ }
  if (!C.PRESETS[ride]) ride = 'mummy';
  let tpl = loadTemplate(ride);
  let P = newProject();
  let imgs = [];         // parallel to P.photos: {uid, canvas, w, h, rgba, blob, thumb, missing}
  let sel = -1;          // selected photo
  let seat = null;       // selected base seat in the Fill tool
  let tool = 'grid', gridMode = 'corners', brushMode = 'add', brushSize = 50, everyone = false;
  const view = { s: 1, ox: 0, oy: 0, key: '' };
  let result = null, resultKey = '', building = null, comparing = false;
  let undoStack = [];
  let uidSeq = 1;
  let hover = null, liveStroke = null;

  function newProject() {
    return { app: APP, version: 2, template: { ride: tpl.id, name: tpl.name, rows: tpl.rows, cols: tpl.cols, frame: frameOf(tpl.id) }, base: 0, feather: 6, grow: 0.06, protectFrame: true, fit: 'shape', photos: [], fill: {} };
  }
  function frameOf(id) { const p = C.PRESETS[id]; return p && p.frame ? JSON.parse(JSON.stringify(p.frame)) : []; }
  function validFrame(f) { return Array.isArray(f) && f.length <= 20 && f.every(poly => Array.isArray(poly) && poly.length >= 3 && poly.length <= 64 && poly.every(p => Array.isArray(p) && p.length === 2 && p.every(v => Number.isFinite(v) && v >= -0.5 && v <= 1.5))); }
  function loadTemplate(id) {
    try {
      const t = JSON.parse(localStorage.getItem(LS_TPL + id) || 'null');
      if (validTemplate(t)) return Object.assign(t, { id });
    } catch (e) { /* storage may be off */ }
    return JSON.parse(JSON.stringify(C.PRESETS[id] || C.PRESETS.mummy));
  }
  function validTemplate(t) {
    return t && Number.isInteger(t.rows) && Number.isInteger(t.cols) && t.rows > 0 && t.cols > 0 && t.rows <= 8 && t.cols <= 8 &&
      Array.isArray(t.lattice) && t.lattice.length === (t.rows + 1) * (t.cols + 1) &&
      t.lattice.every(p => Array.isArray(p) && p.length === 2 && p.every(Number.isFinite));
  }

  // ---------- worker ----------
  let worker = null, reqSeq = 0;
  const pending = new Map();
  try {
    worker = new Worker('worker.js');
    worker.onmessage = (e) => { const p = pending.get(e.data.req); if (p) { pending.delete(e.data.req); e.data.ok ? p.res(e.data) : p.rej(new Error(e.data.error)); } };
    worker.onerror = () => { worker = null; pending.forEach(p => p.rej(new Error('worker failed'))); pending.clear(); };
  } catch (e) { worker = null; }
  function call(msg, transfer) {
    if (!worker) return Promise.reject(new Error('no worker'));
    const req = ++reqSeq; msg.req = req;
    return new Promise((res, rej) => { pending.set(req, { res, rej }); worker.postMessage(msg, transfer || []); });
  }
  function sendImg(I) { if (worker) { const copy = I.rgba.slice(); worker.postMessage({ type: 'img', uid: I.uid, w: I.w, h: I.h, buf: copy.buffer }, [copy.buffer]); } }
  function dropImg(I) { if (worker && I && I.uid) worker.postMessage({ type: 'drop', uid: I.uid }); }

  // ---------- helpers ----------
  const rows = () => P.template.rows, cols = () => P.template.cols;
  const live = (i) => !!(imgs[i] && !imgs[i].missing);
  const baseOk = () => P.photos.length > 0 && live(P.base);
  function toast(msg) { const t = $('toast'); t.textContent = msg; t.classList.add('on'); clearTimeout(toast.t); toast.t = setTimeout(() => t.classList.remove('on'), 2800); }
  function status(msg, bad) { const s = $('status'); s.textContent = msg || ''; s.classList.toggle('bad', !!bad); }
  function seatName(id) { const [r, c] = id.split('-').map(Number); return rows() > 1 ? `row ${r + 1}, seat ${c + 1}` : `seat ${c + 1}`; }
  function allSeats() { const a = []; for (let r = 0; r < rows(); r++) for (let c = 0; c < cols(); c++) a.push(r + '-' + c); return a; }
  const inRange = (id) => { const t = C.parseId(id); return !!t && t[0] < rows() && t[1] < cols(); };
  function snapshot() { undoStack.push(JSON.stringify(P)); if (undoStack.length > 50) undoStack.shift(); $('undo').disabled = false; }
  function undo() {
    const s = undoStack.pop(); if (!s) { toast('Nothing to undo'); return; }
    const old = JSON.parse(s);
    if (old.photos.length !== P.photos.length) { toast('Nothing to undo'); return; }
    P = old; syncControls(); changed();
  }
  function gridFromCorners(q, R, Cc) {
    const H = C.homography([[0, 0], [1, 0], [1, 1], [0, 1]], q);
    const out = [];
    for (let r = 0; r <= R; r++) for (let c = 0; c <= Cc; c++) out.push(C.homApply(H, c / Cc, r / R).map(round1));
    return out;
  }
  function corners(lat, R, Cc) { const v = (r, c) => lat[r * (Cc + 1) + c]; return [v(0, 0), v(0, Cc), v(R, Cc), v(R, 0)]; }
  function templateLattice(w, h) {
    if (tpl.rows === rows() && tpl.cols === cols()) return C.makeLatticeFromNorm(tpl.lattice, w, h).map(q => q.map(round1));
    return gridFromCorners(corners(C.makeLatticeFromNorm(tpl.lattice, w, h), tpl.rows, tpl.cols), rows(), cols());
  }
  function sameAsBase(i) {
    const b = P.photos[P.base], p = P.photos[i];
    if (!b || !b.lattice || i === P.base) return templateLattice(p.w, p.h);
    return b.lattice.map(([x, y]) => [round1(x / b.w * p.w), round1(y / b.h * p.h)]);
  }
  function round1(v) { return Math.round(v * 10) / 10; }
  // everyone you marked, in photo order: [{photo, from}]
  function candidates() {
    const out = [];
    P.photos.forEach((p, i) => { if (!live(i)) return; for (const id of (everyone ? allSeats() : p.marks)) if (inRange(id)) out.push({ photo: i, from: id }); });
    return out;
  }
  const sameCand = (a, b) => !!(a && b && a.photo === b.photo && a.from === b.from);

  // ---------- loading photos ----------
  async function sha256(buf) {
    try {
      const d = await crypto.subtle.digest('SHA-256', buf);
      return [...new Uint8Array(d)].map(b => b.toString(16).padStart(2, '0')).join('');
    } catch (e) { return 'fnv-' + C.fingerprint(new Uint8Array(buf)); }
  }
  async function decode(blob) {
    const url = URL.createObjectURL(blob);
    try {
      const im = new Image(); im.src = url; await im.decode();
      const cv = document.createElement('canvas'); cv.width = im.naturalWidth; cv.height = im.naturalHeight;
      const ctx = cv.getContext('2d', { willReadFrequently: true }); ctx.drawImage(im, 0, 0);
      const rgba = ctx.getImageData(0, 0, cv.width, cv.height).data;
      const tc = document.createElement('canvas'); tc.width = 200; tc.height = Math.round(cv.height * 200 / cv.width);
      tc.getContext('2d').drawImage(cv, 0, 0, tc.width, tc.height);
      return { canvas: cv, w: cv.width, h: cv.height, rgba, thumb: tc.toDataURL('image/jpeg', 0.7) };
    } finally { URL.revokeObjectURL(url); }
  }
  async function addFiles(files) {
    files = [...files].filter(f => (f.type || '').startsWith('image/') || /\.(jpe?g|png|webp)$/i.test(f.name));
    if (!files.length) return;
    status('Loading photos…');
    let added = 0;
    for (const f of files) {
      try {
        const buf = await f.arrayBuffer();
        const sha = await sha256(buf);
        if (P.photos.some((p, i) => p.sha256 === sha && live(i))) { toast(`${f.name} is already here`); continue; }
        const blob = new Blob([buf], { type: f.type || 'image/jpeg' });
        const D = await decode(blob);
        const I = Object.assign({ uid: uidSeq++, blob }, D);
        const miss = P.photos.findIndex((p, i) => p.sha256 === sha && imgs[i] && imgs[i].missing);
        if (miss >= 0) { imgs[miss] = I; sendImg(I); added++; continue; }
        P.photos.push({ name: f.name.slice(0, 120), sha256: sha, w: D.w, h: D.h, lattice: null, marks: [], gain: 1 });
        imgs.push(I); sendImg(I);
        const i = P.photos.length - 1;
        P.photos[i].lattice = sameAsBase(i);
        if (sel < 0) sel = i;
        added++;
      } catch (e) { toast(`Couldn't read ${f.name}`); }
    }
    undoStack = [];
    const missing = imgs.filter(I => I && I.missing).length;
    status(missing ? `Still missing ${missing} photo${missing > 1 ? 's' : ''} from the project. Add the same files.` : added ? `${P.photos.length} photo${P.photos.length > 1 ? 's' : ''} loaded.` : '', !!missing);
    if (added && P.photos.length >= 2 && tool === 'grid') toast('Fit the grid on each photo, then mark your people');
    changed(); fit();
  }

  // ---------- photo strip ----------
  function renderPhotos() {
    const box = $('photos'); box.textContent = '';
    P.photos.forEach((p, i) => {
      const b = document.createElement('button');
      b.className = 'ph' + (live(i) ? '' : ' missing'); b.type = 'button';
      b.setAttribute('aria-current', i === sel ? 'true' : 'false');
      const img = document.createElement('img'); img.alt = ''; if (imgs[i] && imgs[i].thumb) img.src = imgs[i].thumb;
      const s = document.createElement('span');
      const n = document.createElement('em'); n.textContent = (i === P.base ? '★ base' : '#' + (i + 1));
      s.append(n, document.createTextNode(p.marks.length ? ` · ${p.marks.length} marked` : ''));
      const s2 = document.createElement('span'); s2.textContent = live(i) ? p.name : 'missing: ' + p.name; s2.style.color = 'var(--muted)';
      b.append(img, s, s2);
      b.onclick = () => { sel = i; changed(false); fitIfNeeded(); };
      box.append(b);
    });
    $('makeBase').disabled = sel < 0 || sel === P.base;
    $('removePhoto').disabled = sel < 0;
    $('empty').hidden = P.photos.length > 0;
  }

  // ---------- changes and the composite ----------
  let saveT = 0;
  function changed(save) {
    refreshPanel(); renderPhotos(); renderPicker(); draw();
    if (tool === 'fill' || tool === 'brush') ensureResult();
    if (save !== false) { clearTimeout(saveT); saveT = setTimeout(autosave, 700); }
  }
  function keyOf() {
    return JSON.stringify([P.template, P.base, P.feather, P.grow, P.protectFrame, P.fit, P.fill, P.photos.map((p, i) => [live(i), p.lattice, p.gain])]);
  }
  function composeProject() {
    const q = JSON.parse(JSON.stringify(P));
    for (const id of Object.keys(q.fill)) if (!live(q.fill[id].photo)) delete q.fill[id];
    return q;
  }
  async function ensureResult() {
    if (!baseOk()) { result = null; return null; }
    const key = keyOf();
    if (result && resultKey === key) return result;
    if (building && building.key === key) return building.p;
    const B = imgs[P.base];
    const job = (async () => {
      setHud('Building…');
      const proj = composeProject();
      let buf, fp;
      try {
        const r = await call({ type: 'compose', project: proj, uids: imgs.map((I, i) => live(i) ? I.uid : null) });
        buf = new Uint8ClampedArray(r.buf); fp = r.fp;
      } catch (e) {
        await new Promise(r => setTimeout(r, 30));
        buf = C.composite(proj, imgs.map((I, i) => live(i) ? I : null)); fp = C.fingerprint(buf);
      }
      if (keyOf() !== key) return null; // something changed meanwhile; a newer build follows
      const cv = document.createElement('canvas'); cv.width = B.w; cv.height = B.h;
      cv.getContext('2d').putImageData(new ImageData(buf, B.w, B.h), 0, 0);
      result = cv; resultKey = key;
      const n = C.planPieces(proj).pieces.length;
      $('buildInfo').textContent = `${n} seat${n === 1 ? '' : 's'} swapped · ${B.w}×${B.h} · build check ${fp}`;
      return cv;
    })();
    building = { key, p: job };
    try { return await job; } finally {
      if (building && building.key === key) { building = null; refreshPanel(); }
      draw();
      if (keyOf() !== key && (tool === 'fill' || tool === 'brush')) ensureResult();
    }
  }

  // ---------- tools and panel ----------
  const HINTS = {
    grid: 'Drag the corner dots so the grid covers the seats; use Every point to fine-tune a line. Pinch or scroll to zoom, drag empty space to pan, arrow keys nudge.',
    people: 'Tap the seats where you (and anyone you want to reuse) sit in this photo. Do this on every photo, base included.',
    fill: 'Tap a seat on the result, then pick who sits there from the strip. Spin fills every seat at random.',
    brush: 'Paint on the result inside a swapped seat. Add brings in more of that person (a raised hand, hair); Erase takes it away.',
  };
  const TITLES = { grid: 'Fit the seat grid', people: 'Mark your people', fill: 'Fill the seats', brush: 'Touch up edges' };
  function setTool(t) {
    tool = t; liveStroke = null;
    document.querySelectorAll('[data-tool]').forEach(b => b.setAttribute('aria-pressed', b.dataset.tool === t ? 'true' : 'false'));
    for (const k of ['grid', 'people', 'fill', 'brush']) $('p' + k[0].toUpperCase() + k.slice(1)).hidden = k !== t;
    $('ptTitle').textContent = TITLES[t]; $('toolHint').textContent = HINTS[t];
    if (t === 'fill' || t === 'brush') ensureResult();
    changed(false); fitIfNeeded();
  }
  function refreshPanel() {
    const p = P.photos[sel];
    $('gain').disabled = !p;
    if (p) { $('gain').value = Math.round((p.gain || 1) * 100); $('gainV').textContent = $('gain').value + '%'; }
    for (const id of ['gSame', 'gAuto']) $(id).disabled = !p || sel === P.base || !baseOk() || !live(sel);
    $('gReset').disabled = !p;
    $('exportImg').disabled = !baseOk(); $('saveProj').disabled = !P.photos.length;
    $('undo').disabled = !undoStack.length;
    const f = seat && P.fill[seat];
    for (const id of ['nL', 'nR', 'nU', 'nD', 'nS', 'nB', 'nReset']) $(id).disabled = !f;
    $('seatLabel').textContent = seat ? (f ? `${cap(seatName(seat))}: ${candName(f)}` : `${cap(seatName(seat))}: kept from the base photo`) : 'No seat selected.';
    let hud = '';
    if (building) hud = 'Building…';
    else if (p && !live(sel) && (tool === 'grid' || tool === 'people')) hud = 'This photo is missing. Add the same file again.';
    else if ((tool === 'grid' || tool === 'people') && p) hud = sel === P.base ? 'Base photo' : 'Photo #' + (sel + 1);
    else if (tool === 'fill' && baseOk() && !seat) hud = 'Tap a seat';
    setHud(hud);
  }
  const cap = (s) => s[0].toUpperCase() + s.slice(1);
  function candName(f) { return `${f.photo === P.base ? 'base' : 'photo #' + (f.photo + 1)}, ${seatName(f.from)}`; }
  function setHud(t) { $('hudText').textContent = t; }
  function syncControls() {
    $('feather').value = P.feather; $('featherV').textContent = P.feather + ' px';
    $('grow').value = Math.round(P.grow * 100); $('growV').textContent = Math.round(P.grow * 100) + '%';
    $('protect').checked = P.protectFrame !== false;
    $('keepShape').checked = P.fit === 'shape';
    $('rows').value = rows(); $('cols').value = cols();
    $('ride').value = C.PRESETS[P.template.ride] ? P.template.ride : 'custom';
  }

  // ---------- the "who sits here" strip ----------
  const cropCache = new Map();
  function cropURL(cand) {
    const I = imgs[cand.photo], ph = P.photos[cand.photo];
    const [r, c] = C.parseId(cand.from);
    const q = C.seatQuad(ph.lattice, cols(), r, c, 0.04);
    const key = I.uid + '|' + JSON.stringify(q.map(p => p.map(Math.round)));
    if (cropCache.has(key)) return cropCache.get(key);
    const xs = q.map(p => p[0]), ys = q.map(p => p[1]);
    const x0 = Math.max(0, Math.min(...xs)), y0 = Math.max(0, Math.min(...ys)), x1 = Math.min(I.w, Math.max(...xs)), y1 = Math.min(I.h, Math.max(...ys));
    const H = 96, W = Math.max(40, Math.min(140, Math.round(H * (x1 - x0) / Math.max(1, y1 - y0))));
    const cv = document.createElement('canvas'); cv.width = W; cv.height = H;
    const s = Math.max(W / Math.max(1, x1 - x0), H / Math.max(1, y1 - y0));
    const g = cv.getContext('2d'); g.imageSmoothingQuality = 'high';
    g.drawImage(I.canvas, (x0 + x1) / 2 - W / s / 2, (y0 + y1) / 2 - H / s / 2, W / s, H / s, 0, 0, W, H);
    const url = cv.toDataURL('image/jpeg', 0.8);
    cropCache.set(key, url); if (cropCache.size > 300) cropCache.delete(cropCache.keys().next().value);
    return url;
  }
  function renderPicker() {
    const box = $('picker');
    const show = tool === 'fill' && !!seat && baseOk();
    box.hidden = !show; if (!show) return;
    box.textContent = '';
    const cur = P.fill[seat];
    const mk = (label, img, on, pressed) => {
      const b = document.createElement('button'); b.type = 'button'; b.className = 'pick'; b.setAttribute('aria-pressed', pressed ? 'true' : 'false');
      if (img) { const im = document.createElement('img'); im.alt = ''; im.src = img; b.append(im); }
      const sp = document.createElement('span'); sp.textContent = label; b.append(sp);
      b.onclick = on; box.append(b); return b;
    };
    mk('Keep', null, () => assign(seat, null), !cur);
    const cands = candidates();
    for (const c of cands) mk(`${c.photo === P.base ? '★' : '#' + (c.photo + 1)} ${seatShort(c.from)}`, cropURL(c), () => assign(seat, c), sameCand(cur, c));
    if (!cands.length) { const p = document.createElement('p'); p.className = 'pickhint'; p.textContent = 'Mark people first (step 2), or tick Show everyone.'; box.append(p); }
    const on = box.querySelector('[aria-pressed=true]'); if (on) on.scrollIntoView({ block: 'nearest', inline: 'center' });
  }
  function assign(id, cand) {
    snapshot();
    if (!cand || (cand.photo === P.base && cand.from === id)) delete P.fill[id];
    else P.fill[id] = { photo: cand.photo, from: cand.from, dx: 0, dy: 0, k: 1, strokes: [] };
    changed();
  }
  function cycle(dir) {
    if (!seat) { toast('Tap a seat first'); return; }
    const list = [null].concat(candidates()), cur = P.fill[seat] || null;
    let i = list.findIndex(c => (c === null && cur === null) || sameCand(c, cur)); if (i < 0) i = 0;
    assign(seat, list[(i + dir + list.length) % list.length]);
  }
  function spin() {
    const cands = candidates(); if (!cands.length) { toast('Mark people first, or tick Show everyone'); return; }
    snapshot();
    const order = cands.slice();
    for (let i = order.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [order[i], order[j]] = [order[j], order[i]]; }
    allSeats().forEach((id, n) => { const c = order[n % order.length]; if (c.photo === P.base && c.from === id) delete P.fill[id]; else P.fill[id] = { photo: c.photo, from: c.from, dx: 0, dy: 0, k: 1, strokes: [] }; });
    changed();
  }
  function nudge(dx, dy, dk) {
    const f = seat && P.fill[seat]; if (!f) return;
    snapshot(); const unit = Math.max(1, Math.round(imgs[P.base].w / 600));
    f.dx = round1((f.dx || 0) + dx * unit); f.dy = round1((f.dy || 0) + dy * unit); f.k = Math.round(((f.k || 1) * (1 + dk)) * 1000) / 1000;
    changed();
  }

  // ---------- viewer ----------
  const cv = $('cv'), ctx = cv.getContext('2d');
  function shown() {
    if (!P.photos.length) return null;
    if (tool === 'fill' || tool === 'brush') {
      if (!baseOk()) return null;
      const B = imgs[P.base];
      return { src: comparing || !result ? B.canvas : result, w: B.w, h: B.h, coords: 'base', id: 'b' + P.base };
    }
    if (!live(sel)) return null;
    const I = imgs[sel]; return { src: I.canvas, w: I.w, h: I.h, coords: 'sel', id: 's' + sel };
  }
  function fit() {
    const S = shown(); if (!S) { draw(); return; }
    const r = cv.getBoundingClientRect(); if (!r.width) return;
    const s = Math.min(r.width / S.w, r.height / S.h) * 0.98;
    view.s = s; view.ox = (r.width - S.w * s) / 2; view.oy = (r.height - S.h * s) / 2; view.key = S.id + S.w;
    draw();
  }
  function fitIfNeeded() { const S = shown(); if (S && view.key !== S.id + S.w) fit(); }
  function zoomAt(f, sx, sy) {
    const ns = Math.min(12, Math.max(0.05, view.s * f));
    view.ox = sx - (sx - view.ox) * ns / view.s; view.oy = sy - (sy - view.oy) * ns / view.s; view.s = ns; draw();
  }
  const toImg = (sx, sy) => [(sx - view.ox) / view.s, (sy - view.oy) / view.s];
  const toScr = (x, y) => [x * view.s + view.ox, y * view.s + view.oy];

  let raf = 0;
  function draw() { if (!raf) raf = requestAnimationFrame(() => { raf = 0; paint(); }); }
  function paint() {
    const r = cv.getBoundingClientRect(), dpr = window.devicePixelRatio || 1;
    const W = Math.round(r.width * dpr), H = Math.round(r.height * dpr);
    if (cv.width !== W || cv.height !== H) { cv.width = W; cv.height = H; }
    ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.clearRect(0, 0, W, H);
    const S = shown(); if (!S) return;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.imageSmoothingEnabled = view.s < 2; ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(S.src, view.ox, view.oy, S.w * view.s, S.h * view.s);
    if (comparing) return;
    if (S.coords === 'sel') {
      const lat = P.photos[sel].lattice; if (!lat) return;
      if (tool === 'grid') { drawFrame(S.w, S.h); drawGrid(lat, true); }
      if (tool === 'people') { drawMarks(lat); drawGrid(lat, false); }
      return;
    }
    const lat = P.photos[P.base].lattice;
    if (tool === 'fill') {
      drawGrid(lat, false, 0.28);
      drawFillLabels(lat);
      if (seat && inRange(seat)) { const f = P.fill[seat]; outline(f ? placed(seat, f) : quadOf(lat, seat, 0), '#ff6a1f', 3, []); }
    } else if (tool === 'brush') {
      drawGrid(lat, false, 0.28);
      for (const id of Object.keys(P.fill)) if (inRange(id)) outline(placed(id, P.fill[id]), '#ff6a1f', 2, [6, 5]);
      if (liveStroke) { ctx.save(); path(liveStroke.pts); ctx.lineCap = ctx.lineJoin = 'round'; ctx.lineWidth = liveStroke.size * view.s; ctx.strokeStyle = liveStroke.mode === 'add' ? 'rgba(255,106,31,.45)' : 'rgba(159,211,255,.45)'; ctx.stroke(); ctx.restore(); }
      if (hover) { const [x, y] = toScr(hover[0], hover[1]); ctx.beginPath(); ctx.arc(x, y, brushSize / 2 * view.s, 0, 7); ctx.strokeStyle = brushMode === 'add' ? '#ff6a1f' : '#9fd3ff'; ctx.lineWidth = 2; ctx.stroke(); }
    }
  }
  function drawFrame(w, h) {
    if (P.protectFrame === false || !validFrame(P.template.frame)) return;
    ctx.save(); ctx.fillStyle = 'rgba(232,179,75,.13)'; ctx.strokeStyle = 'rgba(232,179,75,.55)'; ctx.setLineDash([5, 5]); ctx.lineWidth = 1.5;
    for (const poly of P.template.frame) { path(poly.map(([x, y]) => [x * w, y * h])); ctx.closePath(); ctx.fill(); ctx.stroke(); }
    ctx.restore();
  }
  function quadOf(lat, id, g) { const [r, c] = C.parseId(id); return C.seatQuad(lat, cols(), r, c, g); }
  function placed(id, f) { return C.placedQuad(P.photos[P.base].lattice, cols(), { to: C.parseId(id), dx: +f.dx || 0, dy: +f.dy || 0, k: +f.k || 1 }, P.grow); }
  function path(pts) { ctx.beginPath(); pts.forEach((p, i) => { const [x, y] = toScr(p[0], p[1]); i ? ctx.lineTo(x, y) : ctx.moveTo(x, y); }); }
  function outline(q, color, w, dash) { ctx.save(); path(q); ctx.closePath(); ctx.setLineDash(dash); ctx.lineWidth = w; ctx.strokeStyle = color; ctx.shadowColor = 'rgba(0,0,0,.8)'; ctx.shadowBlur = 3; ctx.stroke(); ctx.restore(); }
  function tag(x, y, text, on) {
    ctx.font = '700 14px Inter, sans-serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    const w = ctx.measureText(text).width + 14;
    ctx.fillStyle = on ? '#ff6a1f' : 'rgba(20,13,8,.8)'; ctx.fillRect(x - w / 2, y - 12, w, 24);
    ctx.fillStyle = on ? '#1b0b02' : '#e8b34b'; ctx.fillText(text, x, y);
  }
  function drawGrid(lat, handles, alpha) {
    const R = rows(), Cc = cols(), v = (r, c) => lat[r * (Cc + 1) + c];
    ctx.save(); ctx.globalAlpha = alpha || 1;
    ctx.lineWidth = 2; ctx.strokeStyle = '#e8b34b'; ctx.shadowColor = 'rgba(0,0,0,.8)'; ctx.shadowBlur = 3;
    for (let r = 0; r <= R; r++) { path([...Array(Cc + 1)].map((_, c) => v(r, c))); ctx.stroke(); }
    for (let c = 0; c <= Cc; c++) { path([...Array(R + 1)].map((_, r) => v(r, c))); ctx.stroke(); }
    ctx.restore();
    if (!handles) return;
    ctx.save();
    const list = gridMode === 'corners' ? [[0, 0], [0, Cc], [R, Cc], [R, 0]] : gridMode === 'points' ? [].concat(...[...Array(R + 1)].map((_, r) => [...Array(Cc + 1)].map((_, c) => [r, c]))) : [];
    for (const [r, c] of list) {
      const [x, y] = toScr(...v(r, c));
      ctx.beginPath(); ctx.arc(x, y, gridMode === 'corners' ? 11 : 8, 0, 7);
      ctx.fillStyle = 'rgba(255,106,31,.92)'; ctx.fill(); ctx.lineWidth = 2; ctx.strokeStyle = '#fff'; ctx.stroke();
    }
    for (const id of allSeats()) { const [r, c] = C.parseId(id); const [x, y] = toScr(...C.cellPoint(lat, Cc, r, c, 0.5, 0.12)); tag(x, y, seatShort(id), false); }
    ctx.restore();
  }
  function drawMarks(lat) {
    const marks = P.photos[sel].marks;
    ctx.save();
    for (const id of marks) {
      if (!inRange(id)) continue;
      const [r, c] = C.parseId(id);
      path(quadOf(lat, id, 0)); ctx.closePath(); ctx.fillStyle = 'rgba(255,106,31,.30)'; ctx.fill();
      const [x, y] = toScr(...C.cellPoint(lat, cols(), r, c, 0.5, 0.5));
      tag(x, y, 'marked', true);
    }
    ctx.restore();
  }
  function drawFillLabels(lat) {
    ctx.save();
    for (const id of allSeats()) {
      const f = P.fill[id]; if (!f) continue;
      const [r, c] = C.parseId(id), [x, y] = toScr(...C.cellPoint(lat, cols(), r, c, 0.5, 0.92));
      const who = f.photo === P.base ? '★' : '#' + (f.photo + 1);
      tag(x, y, f.from === id ? who : `${who} · ${seatShort(f.from)}`, id === seat);
    }
    ctx.restore();
  }
  function seatShort(id) { const [r, c] = C.parseId(id); return rows() > 1 ? `${r + 1}·${c + 1}` : `seat ${c + 1}`; }

  // ---------- pointer input ----------
  const ptrs = new Map();
  let act = null, pinch = null;
  function local(e) { const r = cv.getBoundingClientRect(); return [e.clientX - r.left, e.clientY - r.top]; }
  cv.addEventListener('pointerdown', (e) => {
    if (!shown()) return;
    cv.setPointerCapture(e.pointerId);
    ptrs.set(e.pointerId, local(e));
    if (ptrs.size === 2) { cancelAct(); const [a, b] = [...ptrs.values()]; pinch = { d: Math.hypot(a[0] - b[0], a[1] - b[1]) || 1, c: [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2] }; return; }
    if (ptrs.size > 2) return;
    const [sx, sy] = local(e), [ix, iy] = toImg(sx, sy);
    act = { kind: 'pan', sx, sy, ox: view.ox, oy: view.oy, moved: 0, start: [ix, iy] };
    if (tool === 'grid' && live(sel)) {
      const lat = P.photos[sel].lattice, R = rows(), Cc = cols();
      if (gridMode === 'move') { snapshot(); act = { kind: 'move', start: [ix, iy], orig: lat.map(p => p.slice()) }; }
      else {
        const idx = gridMode === 'corners' ? [0, Cc, R * (Cc + 1) + Cc, R * (Cc + 1)] : lat.map((_, i) => i);
        let best = -1, bd = e.pointerType === 'touch' ? 28 : 16;
        for (const i of idx) { const [x, y] = toScr(...lat[i]); const d = Math.hypot(x - sx, y - sy); if (d < bd) { bd = d; best = i; } }
        if (best >= 0) { snapshot(); act = { kind: gridMode, vi: best, orig: lat.map(p => p.slice()), start: [ix, iy] }; }
      }
    } else if (tool === 'brush') {
      const id = C.seatAt(P.photos[P.base].lattice, rows(), cols(), ix, iy);
      const target = id && P.fill[id] ? id : nearestFilled(ix, iy);
      if (!target) { toast('Swap a seat first (Fill seats)'); act = null; return; }
      liveStroke = { mode: brushMode, size: brushSize, pts: [[round1(ix), round1(iy)]], seat: target };
      act = { kind: 'brush' };
    }
    draw();
  });
  cv.addEventListener('pointermove', (e) => {
    const p = local(e);
    if (tool === 'brush' && e.pointerType !== 'touch') { hover = toImg(...p); draw(); }
    if (!ptrs.has(e.pointerId)) return;
    ptrs.set(e.pointerId, p);
    if (pinch && ptrs.size === 2) {
      const [a, b] = [...ptrs.values()], d = Math.hypot(a[0] - b[0], a[1] - b[1]) || 1, c = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
      view.ox += c[0] - pinch.c[0]; view.oy += c[1] - pinch.c[1];
      zoomAt(d / pinch.d, c[0], c[1]); pinch = { d, c }; return;
    }
    if (!act) return;
    const [ix, iy] = toImg(...p);
    if (act.kind === 'pan') { act.moved = Math.max(act.moved, Math.hypot(p[0] - act.sx, p[1] - act.sy)); view.ox = act.ox + p[0] - act.sx; view.oy = act.oy + p[1] - act.sy; draw(); return; }
    const ph = P.photos[sel];
    if (act.kind === 'move') { const dx = ix - act.start[0], dy = iy - act.start[1]; ph.lattice = act.orig.map(([x, y]) => [round1(x + dx), round1(y + dy)]); }
    else if (act.kind === 'points') { ph.lattice[act.vi] = [round1(act.orig[act.vi][0] + ix - act.start[0]), round1(act.orig[act.vi][1] + iy - act.start[1])]; }
    else if (act.kind === 'corners') {
      const R = rows(), Cc = cols(), oq = corners(act.orig, R, Cc), nq = oq.map(q => q.slice());
      const which = [0, Cc, R * (Cc + 1) + Cc, R * (Cc + 1)].indexOf(act.vi);
      nq[which] = [act.orig[act.vi][0] + ix - act.start[0], act.orig[act.vi][1] + iy - act.start[1]];
      const H = C.homography(oq, nq);
      ph.lattice = act.orig.map(([x, y]) => C.homApply(H, x, y).map(round1));
    } else if (act.kind === 'brush') {
      const last = liveStroke.pts[liveStroke.pts.length - 1];
      if (Math.hypot(ix - last[0], iy - last[1]) > Math.max(2, brushSize / 8)) liveStroke.pts.push([round1(ix), round1(iy)]);
    }
    draw();
  });
  function endPtr(e) {
    if (!ptrs.has(e.pointerId)) return;
    ptrs.delete(e.pointerId);
    if (pinch) { if (ptrs.size < 2) pinch = null; act = null; return; }
    if (!act) return;
    const a = act; act = null;
    if (a.kind === 'pan' && a.moved < 8) tap(a.start[0], a.start[1]);
    else if (a.kind === 'move' || a.kind === 'points' || a.kind === 'corners') changed();
    else if (a.kind === 'brush' && liveStroke) {
      const st = liveStroke; liveStroke = null;
      const f = P.fill[st.seat]; if (!f) return;
      snapshot(); (f.strokes = f.strokes || []).push({ mode: st.mode, size: st.size, pts: st.pts });
      changed();
    }
  }
  function cancelAct() { if (act && act.orig && live(sel)) P.photos[sel].lattice = act.orig; act = null; liveStroke = null; }
  cv.addEventListener('pointerup', endPtr); cv.addEventListener('pointercancel', endPtr);
  cv.addEventListener('pointerleave', () => { if (hover) { hover = null; draw(); } });
  cv.addEventListener('wheel', (e) => { e.preventDefault(); const [sx, sy] = local(e); zoomAt(Math.exp(-e.deltaY * 0.0015), sx, sy); }, { passive: false });

  function tap(ix, iy) {
    if (tool === 'people' && live(sel)) {
      const ph = P.photos[sel], id = C.seatAt(ph.lattice, rows(), cols(), ix, iy);
      if (!id) return;
      snapshot();
      const k = ph.marks.indexOf(id);
      if (k >= 0) {
        ph.marks.splice(k, 1);
        for (const d of Object.keys(P.fill)) if (P.fill[d].photo === sel && P.fill[d].from === id) delete P.fill[d];
      } else {
        ph.marks.push(id); ph.marks.sort();
        // put this person in the same seat on the base, unless that seat already has someone
        if (sel !== P.base && !P.fill[id]) P.fill[id] = { photo: sel, from: id, dx: 0, dy: 0, k: 1, strokes: [] };
      }
      changed();
    } else if (tool === 'fill' && baseOk()) {
      seat = C.seatAt(P.photos[P.base].lattice, rows(), cols(), ix, iy);
      changed(false);
    }
  }
  function nearestFilled(ix, iy) {
    const lat = P.photos[P.base].lattice; let best = null, bd = Infinity;
    for (const id of Object.keys(P.fill)) { if (!inRange(id)) continue; const [r, c] = C.parseId(id); const [x, y] = C.cellPoint(lat, cols(), r, c, 0.5, 0.5); const d = Math.hypot(x - ix, y - iy); if (d < bd) { bd = d; best = id; } }
    return best;
  }

  // ---------- controls ----------
  document.querySelectorAll('[data-tool]').forEach(b => b.onclick = () => setTool(b.dataset.tool));
  document.querySelectorAll('[data-gm]').forEach(b => b.onclick = () => { gridMode = b.dataset.gm; document.querySelectorAll('[data-gm]').forEach(x => x.setAttribute('aria-pressed', x === b ? 'true' : 'false')); draw(); });
  document.querySelectorAll('[data-bm]').forEach(b => b.onclick = () => { brushMode = b.dataset.bm; document.querySelectorAll('[data-bm]').forEach(x => x.setAttribute('aria-pressed', x === b ? 'true' : 'false')); draw(); });
  $('undo').onclick = undo;
  $('zIn').onclick = () => { const r = cv.getBoundingClientRect(); zoomAt(1.4, r.width / 2, r.height / 2); };
  $('zOut').onclick = () => { const r = cv.getBoundingClientRect(); zoomAt(1 / 1.4, r.width / 2, r.height / 2); };
  $('zFit').onclick = fit;
  $('files').onchange = (e) => { addFiles(e.target.files); e.target.value = ''; };
  const vw = $('viewer');
  vw.addEventListener('dragover', (e) => e.preventDefault());
  vw.addEventListener('drop', (e) => { e.preventDefault(); addFiles(e.dataTransfer.files); });
  $('ride').onchange = () => {
    const id = $('ride').value; if (!C.PRESETS[id]) return;
    ride = id; try { localStorage.setItem(LS_RIDE, id); } catch (e) { /* fine */ }
    tpl = loadTemplate(id);
    if (P.photos.length) snapshot();
    P.template = { ride: id, name: tpl.name, rows: tpl.rows, cols: tpl.cols, frame: frameOf(id) };
    for (const p of P.photos) { p.lattice = templateLattice(p.w, p.h); p.marks = p.marks.filter(inRange); }
    for (const k of Object.keys(P.fill)) if (!inRange(k) || !inRange(P.fill[k].from)) delete P.fill[k];
    seat = null; syncControls(); changed(); toast(`Seat grid set for ${tpl.short || tpl.name}`);
  };
  $('makeBase').onclick = () => {
    if (sel < 0 || sel === P.base) return;
    snapshot(); P.base = sel; seat = null; changed(); toast('New base photo. Check its grid.'); fitIfNeeded();
  };
  $('removePhoto').onclick = () => {
    if (sel < 0) return;
    dropImg(imgs[sel]);
    const gone = sel;
    P.photos.splice(gone, 1); imgs.splice(gone, 1);
    for (const k of Object.keys(P.fill)) { const f = P.fill[k]; if (f.photo === gone) delete P.fill[k]; else if (f.photo > gone) f.photo--; }
    if (P.base === gone) { P.base = 0; P.fill = {}; } else if (P.base > gone) P.base--;
    sel = Math.min(gone, P.photos.length - 1); undoStack = []; result = null; resultKey = ''; seat = null;
    if (!P.photos.length) $('buildInfo').textContent = '';
    changed(); fit();
  };
  $('gSame').onclick = () => { if (sel < 0) return; snapshot(); P.photos[sel].lattice = sameAsBase(sel); changed(); };
  $('gReset').onclick = () => { if (sel < 0) return; snapshot(); const p = P.photos[sel]; p.lattice = templateLattice(p.w, p.h); changed(); };
  $('gAuto').onclick = async () => {
    if (sel < 0 || sel === P.base || !baseOk() || !live(sel)) return;
    const b = P.photos[P.base], p = P.photos[sel], target = sel;
    const xs = b.lattice.map(q => q[0]), ys = b.lattice.map(q => q[1]);
    const roi = [Math.max(0, Math.min(...xs)), Math.max(0, Math.min(...ys)), Math.min(b.w, Math.max(...xs)), Math.min(b.h, Math.max(...ys))];
    const s0 = Math.sqrt(p.w / b.w * p.h / b.h);
    const opts = { prior: { s: s0, theta: 0, tx: (p.w - s0 * b.w) / 2, ty: (p.h - s0 * b.h) / 2 }, scaleMin: 0.93, scaleMax: 1.12, reach: 0.06 };
    $('gAuto').disabled = true; setHud('Searching for the seats…');
    try {
      let T;
      try { T = (await call({ type: 'align', baseUid: imgs[P.base].uid, photoUid: imgs[target].uid, roi, opts })).T; }
      catch (e) { const B = imgs[P.base], I = imgs[target]; T = C.alignSimilarity(C.toGray(B.rgba, B.w, B.h), B.w, B.h, C.toGray(I.rgba, I.w, I.h), I.w, I.h, roi, opts); }
      if (P.photos[target] !== p) return;
      snapshot(); p.lattice = C.transformLattice(b.lattice, T).map(q => q.map(round1));
      toast('Grid moved. Check it, and Undo if it looks worse.'); changed();
    } catch (e) { toast('Auto-fit failed; drag the corners instead'); }
    finally { refreshPanel(); }
  };
  $('gain').oninput = () => { $('gainV').textContent = $('gain').value + '%'; };
  $('gain').onchange = () => { if (sel < 0) return; snapshot(); P.photos[sel].gain = +$('gain').value / 100; changed(); };
  $('everyone').onchange = () => { everyone = $('everyone').checked; renderPicker(); };
  $('spin').onclick = spin;
  $('clearFill').onclick = () => { if (!Object.keys(P.fill).length) return; snapshot(); P.fill = {}; changed(); };
  $('prevP').onclick = () => cycle(-1); $('nextP').onclick = () => cycle(1);
  $('nL').onclick = () => nudge(-1, 0, 0); $('nR').onclick = () => nudge(1, 0, 0);
  $('nU').onclick = () => nudge(0, -1, 0); $('nD').onclick = () => nudge(0, 1, 0);
  $('nS').onclick = () => nudge(0, 0, -0.02); $('nB').onclick = () => nudge(0, 0, 0.02);
  $('nReset').onclick = () => { const f = seat && P.fill[seat]; if (!f) return; snapshot(); f.dx = 0; f.dy = 0; f.k = 1; f.strokes = []; changed(); };
  $('bsize').oninput = () => { brushSize = +$('bsize').value; $('bsizeV').textContent = brushSize + ' px'; draw(); };
  $('clearStrokes').onclick = () => { snapshot(); for (const f of Object.values(P.fill)) f.strokes = []; changed(); };
  $('feather').oninput = () => { $('featherV').textContent = $('feather').value + ' px'; };
  $('feather').onchange = () => { snapshot(); P.feather = +$('feather').value; changed(); };
  $('grow').oninput = () => { $('growV').textContent = $('grow').value + '%'; };
  $('grow').onchange = () => { snapshot(); P.grow = +$('grow').value / 100; changed(); };
  $('protect').onchange = () => { snapshot(); P.protectFrame = $('protect').checked; changed(); };
  $('keepShape').onchange = () => { snapshot(); P.fit = $('keepShape').checked ? 'shape' : 'stretch'; changed(); };
  const cmpOn = (e) => { e.preventDefault(); comparing = true; draw(); }, cmpOff = () => { if (comparing) { comparing = false; draw(); } };
  $('compare').addEventListener('pointerdown', cmpOn); ['pointerup', 'pointerleave', 'pointercancel'].forEach(t => $('compare').addEventListener(t, cmpOff));
  $('compare').addEventListener('keydown', (e) => { if (e.key === ' ' || e.key === 'Enter') cmpOn(e); });
  $('compare').addEventListener('keyup', cmpOff);

  function download(blob, name) {
    const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = name;
    document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 5000);
  }
  const stamp = () => new Date().toISOString().slice(0, 10);
  $('exportImg').onclick = async () => {
    const out = await ensureResult(); if (!out) { toast('Add a base photo first'); return; }
    const fmt = $('fmt').value;
    out.toBlob(b => b ? download(b, `every-seat-${P.template.ride || 'ride'}-${stamp()}.${fmt === 'png' ? 'png' : 'jpg'}`) : toast('Could not make the file'), 'image/' + fmt, 0.93);
  };
  function blobToDataURL(b) { return new Promise((res, rej) => { const r = new FileReader(); r.onload = () => res(r.result); r.onerror = rej; r.readAsDataURL(b); }); }
  $('saveProj').onclick = async () => {
    const out = JSON.parse(JSON.stringify(P));
    out.savedAt = new Date().toISOString();
    if ($('embed').checked) for (let i = 0; i < out.photos.length; i++) if (live(i)) out.photos[i].data = await blobToDataURL(imgs[i].blob);
    download(new Blob([JSON.stringify(out)], { type: 'application/json' }), `every-seat-project-${stamp()}.json`);
  };
  $('openProj').onchange = async (e) => {
    const f = e.target.files[0]; e.target.value = ''; if (!f) return;
    try {
      const q = JSON.parse(await f.text());
      if (q.app !== APP || !Array.isArray(q.photos) || !q.template) throw new Error('not a project');
      await loadProject(q, null); toast('Project opened');
    } catch (err) { status('That file is not an Every Seat project.', true); }
  };
  async function loadProject(q, blobs) {
    imgs.forEach(dropImg);
    const R = q.template.rows | 0, Cc = q.template.cols | 0;
    if (!(R > 0 && Cc > 0 && R <= 8 && Cc <= 8)) throw new Error('bad template');
    const rideId = C.PRESETS[q.template.ride] ? q.template.ride : 'custom';
    P = { app: APP, version: 2, template: { ride: rideId, name: String(q.template.name || '').slice(0, 120), rows: R, cols: Cc, frame: validFrame(q.template.frame) ? q.template.frame : frameOf(rideId) }, base: q.base | 0, feather: Math.min(30, Math.max(0, +q.feather || 0)), grow: Math.min(0.3, Math.max(0, +q.grow || 0)), protectFrame: q.protectFrame !== false, fit: q.fit === 'shape' ? 'shape' : 'stretch', photos: [], fill: {} };
    imgs = []; undoStack = []; result = null; resultKey = ''; seat = null;
    for (let i = 0; i < q.photos.length; i++) {
      const s = q.photos[i] || {};
      const ph = { name: String(s.name || 'photo').slice(0, 120), sha256: String(s.sha256 || ''), w: s.w | 0, h: s.h | 0, lattice: null, marks: (Array.isArray(s.marks) ? s.marks : []).filter(x => typeof x === 'string' && inRange(x)), gain: Math.min(1.3, Math.max(0.7, +s.gain || 1)) };
      if (Array.isArray(s.lattice) && s.lattice.length === (R + 1) * (Cc + 1) && s.lattice.every(p => Array.isArray(p) && p.length === 2 && p.every(Number.isFinite))) ph.lattice = s.lattice;
      P.photos.push(ph);
      let blob = blobs ? blobs[i] : null;
      if (!blob && typeof s.data === 'string' && /^data:image\/(jpeg|png|webp);base64,/.test(s.data)) blob = await (await fetch(s.data)).blob();
      if (blob) {
        try { const D = await decode(blob); const I = Object.assign({ uid: uidSeq++, blob }, D); imgs.push(I); sendImg(I); ph.w = D.w; ph.h = D.h; if (!ph.lattice) ph.lattice = templateLattice(D.w, D.h); continue; }
        catch (err) { /* treated as missing */ }
      }
      imgs.push({ missing: true });
      if (!ph.lattice) ph.lattice = templateLattice(ph.w || 1800, ph.h || 1200);
    }
    if (q.fill && typeof q.fill === 'object') for (const [k, f] of Object.entries(q.fill)) {
      if (!inRange(k) || !f || !inRange(f.from) || !(f.photo >= 0 && f.photo < P.photos.length)) continue;
      const strokes = (Array.isArray(f.strokes) ? f.strokes : []).filter(st => st && Array.isArray(st.pts)).map(st => ({ mode: st.mode === 'erase' ? 'erase' : 'add', size: Math.min(400, Math.max(1, +st.size || 20)), pts: st.pts.filter(p => Array.isArray(p) && p.length === 2 && p.every(Number.isFinite)) }));
      P.fill[k] = { photo: f.photo | 0, from: f.from, dx: +f.dx || 0, dy: +f.dy || 0, k: Math.min(3, Math.max(0.3, +f.k || 1)), strokes };
    }
    if (P.base >= P.photos.length) P.base = 0;
    sel = P.photos.length ? P.base : -1;
    const missing = imgs.filter(I => I.missing).length;
    status(missing ? `Add the same ${missing} photo file${missing > 1 ? 's' : ''} to finish loading: ${P.photos.filter((p, i) => imgs[i].missing).map(p => p.name).join(', ')}` : '', !!missing);
    syncControls(); changed(); fit();
  }

  function setDims() {
    const R = Math.min(8, Math.max(1, $('rows').value | 0)), Cc = Math.min(8, Math.max(1, $('cols').value | 0));
    if (R === rows() && Cc === cols()) return;
    snapshot();
    const oR = rows(), oC = cols();
    P.template = { ride: 'custom', name: 'Custom', rows: R, cols: Cc, frame: P.template.frame || [] };
    for (const p of P.photos) { if (p.lattice) p.lattice = gridFromCorners(corners(p.lattice, oR, oC), R, Cc); p.marks = p.marks.filter(inRange); }
    for (const k of Object.keys(P.fill)) if (!inRange(k) || !inRange(P.fill[k].from)) delete P.fill[k];
    seat = null; syncControls(); changed();
  }
  $('rows').onchange = setDims; $('cols').onchange = setDims;
  $('tplSave').onclick = () => {
    const id = P.template.ride; if (!C.PRESETS[id]) { toast('Pick a ride first, or use Export template'); return; }
    if (sel < 0) { toast('Add a photo and fit its grid first'); return; }
    const p = P.photos[sel];
    tpl = Object.assign({}, C.PRESETS[id], { lattice: C.latticeToNorm(p.lattice, p.w, p.h), rows: rows(), cols: cols() });
    try { localStorage.setItem(LS_TPL + id, JSON.stringify(tpl)); toast('New photos will start from this grid'); } catch (e) { toast('This browser would not save it; use Export template'); }
  };
  $('tplExport').onclick = () => {
    const p = P.photos[sel];
    const t = p ? { app: APP + '-template', ride: P.template.ride, name: P.template.name, rows: rows(), cols: cols(), lattice: C.latticeToNorm(p.lattice, p.w, p.h), frame: P.template.frame || [] }
      : { app: APP + '-template', ride: tpl.id, name: tpl.name, rows: tpl.rows, cols: tpl.cols, lattice: tpl.lattice, frame: tpl.frame || [] };
    download(new Blob([JSON.stringify(t, null, 1)], { type: 'application/json' }), 'every-seat-template.json');
  };
  $('tplImport').onchange = async (e) => {
    const f = e.target.files[0]; e.target.value = ''; if (!f) return;
    try {
      const t = JSON.parse(await f.text());
      if (!validTemplate(t)) throw new Error('bad');
      snapshot();
      tpl = { id: 'custom', name: String(t.name || 'Imported').slice(0, 120), rows: t.rows, cols: t.cols, lattice: t.lattice, frame: validFrame(t.frame) ? t.frame : [] };
      P.template = { ride: 'custom', name: tpl.name, rows: t.rows, cols: t.cols, frame: tpl.frame };
      for (const p of P.photos) { p.lattice = templateLattice(p.w, p.h); p.marks = p.marks.filter(inRange); }
      for (const k of Object.keys(P.fill)) if (!inRange(k) || !inRange(P.fill[k].from)) delete P.fill[k];
      seat = null; syncControls(); changed(); toast('Template applied to every photo');
    } catch (err) { status('That file is not a seat grid template.', true); }
  };
  $('tplReset').onclick = () => {
    const id = C.PRESETS[P.template.ride] ? P.template.ride : ride;
    try { localStorage.removeItem(LS_TPL + id); } catch (e) { /* fine */ }
    tpl = JSON.parse(JSON.stringify(C.PRESETS[id])); toast('Back to the built-in grid for new photos');
  };
  $('startOver').onclick = async () => {
    const b = $('startOver');
    if (P.photos.length && !b.dataset.armed) { b.dataset.armed = '1'; b.textContent = 'Tap again to clear everything'; setTimeout(() => { delete b.dataset.armed; b.textContent = 'Start over'; }, 4000); return; }
    delete b.dataset.armed; b.textContent = 'Start over';
    imgs.forEach(dropImg);
    P = newProject(); imgs = []; sel = -1; seat = null; undoStack = []; result = null; resultKey = '';
    $('buildInfo').textContent = ''; status(''); await idb('delete'); syncControls(); setTool('grid');
  };
  window.addEventListener('keydown', (e) => {
    if (e.target.matches('input, select, textarea')) return;
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') { e.preventDefault(); undo(); return; }
    if (!e.key.startsWith('Arrow')) return;
    const d = e.shiftKey ? 10 : 1, dx = e.key === 'ArrowLeft' ? -1 : e.key === 'ArrowRight' ? 1 : 0, dy = e.key === 'ArrowUp' ? -1 : e.key === 'ArrowDown' ? 1 : 0;
    if (tool === 'grid' && live(sel)) { e.preventDefault(); snapshot(); P.photos[sel].lattice = P.photos[sel].lattice.map(([x, y]) => [round1(x + dx * d), round1(y + dy * d)]); changed(); }
    else if (tool === 'fill' && seat && P.fill[seat]) { e.preventDefault(); nudge(dx * d, dy * d, 0); }
  });
  new ResizeObserver(() => { fitIfNeeded(); draw(); }).observe(cv);

  // ---------- autosave in this browser (IndexedDB) ----------
  function idb(op, val) {
    return new Promise((res) => {
      try {
        const rq = indexedDB.open('every-seat', 1);
        rq.onupgradeneeded = () => rq.result.createObjectStore('s');
        rq.onerror = () => res(null);
        rq.onsuccess = () => {
          const db = rq.result, tx = db.transaction('s', op === 'get' ? 'readonly' : 'readwrite'), st = tx.objectStore('s');
          const r = op === 'get' ? st.get('last') : op === 'put' ? st.put(val, 'last') : st.delete('last');
          r.onsuccess = () => res(r.result); r.onerror = () => res(null);
        };
      } catch (e) { res(null); }
    });
  }
  function autosave() { if (P.photos.length) idb('put', { project: JSON.parse(JSON.stringify(P)), blobs: imgs.map(I => (I && I.blob) || null) }); }

  // ---------- start ----------
  const rideSel = $('ride');
  for (const p of Object.values(C.PRESETS)) { const o = document.createElement('option'); o.value = p.id; o.textContent = p.short; rideSel.append(o); }
  const oc = document.createElement('option'); oc.value = 'custom'; oc.textContent = 'Custom grid'; oc.disabled = true; rideSel.append(oc);
  syncControls(); setTool('grid');
  (async () => {
    const last = await idb('get');
    if (last && last.project && Array.isArray(last.project.photos) && last.project.photos.length) {
      try { await loadProject(last.project, last.blobs || []); toast('Picked up where you left off'); } catch (e) { /* start fresh */ }
    }
  })();
}
