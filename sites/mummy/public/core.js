/*
 * Mummy every-seat compositor: pure image math (no DOM).
 * Works in the browser (window.MummyCore) and in Node (module.exports) so it can be tested.
 * All results are deterministic for the same pixels and the same project JSON.
 *
 * Coordinates: x right, y down, in pixels of the image they belong to.
 * A seat grid ("lattice") is (rows+1) x (cols+1) vertices, row-major, [x, y] each.
 * Row 0 is the back row (top of the photo), the last row is the front row.
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.MummyCore = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  // ---------- ride presets ----------
  // Lattices are normalized to the print (0..1). Horizontal lines sit at the top of each row's
  // heads, the last line at the riders' laps (Mummy) or feet (Forbidden Journey).
  // They are starting points: the grid gets refit on each photo.
  const PRESETS = {
    mummy: {
      id: 'mummy', name: 'Revenge of the Mummy (Universal Studios Florida)', short: 'Revenge of the Mummy',
      rows: 4, cols: 4,
      lattice: [
        [0.258, 0.030], [0.350, 0.032], [0.442, 0.040], [0.530, 0.052], [0.603, 0.070],
        [0.272, 0.162], [0.378, 0.168], [0.475, 0.182], [0.560, 0.196], [0.645, 0.210],
        [0.283, 0.255], [0.395, 0.278], [0.505, 0.312], [0.600, 0.345], [0.680, 0.378],
        [0.288, 0.405], [0.430, 0.445], [0.560, 0.505], [0.660, 0.560], [0.750, 0.585],
        [0.300, 0.725], [0.450, 0.775], [0.585, 0.830], [0.690, 0.865], [0.778, 0.885],
      ],
      // Frame art printed over the photo (mummies, logos, the U.C. & Sons panel, date): never
      // pasted over and never copied from. Normalized polygons; fits both print sizes.
      frame: [
        [[0.00, 0.00], [0.19, 0.00], [0.20, 0.20], [0.22, 0.40], [0.22, 0.55], [0.24, 0.70], [0.30, 0.85], [0.32, 1.00], [0.00, 1.00]],
        [[0.71, 0.00], [1.00, 0.00], [1.00, 1.00], [0.80, 1.00], [0.80, 0.80], [0.76, 0.62], [0.73, 0.45], [0.70, 0.10]],
        [[0.22, 0.72], [0.45, 0.77], [0.69, 0.87], [0.80, 0.92], [0.80, 1.00], [0.22, 1.00]],
      ],
    },
    fj: {
      id: 'fj', name: 'Harry Potter and the Forbidden Journey (Islands of Adventure)', short: 'Forbidden Journey',
      rows: 1, cols: 4,
      lattice: [
        [0.170, 0.130], [0.365, 0.110], [0.535, 0.085], [0.695, 0.065], [0.880, 0.050],
        [0.220, 0.720], [0.400, 0.700], [0.570, 0.680], [0.750, 0.660], [0.970, 0.640],
      ],
      // Frame art: castle, Harry, the logo block, the date line.
      frame: [
        [[0.00, 0.00], [0.15, 0.00], [0.16, 0.10], [0.19, 0.14], [0.20, 0.30], [0.18, 0.40], [0.12, 0.43], [0.00, 0.42]],
        [[0.00, 0.42], [0.05, 0.40], [0.12, 0.42], [0.20, 0.445], [0.30, 0.505], [0.35, 0.555], [0.38, 0.58], [0.43, 0.575], [0.475, 0.575], [0.485, 0.61], [0.475, 0.655], [0.445, 0.69], [0.405, 0.71], [0.41, 0.76], [0.48, 0.82], [0.56, 0.89], [0.60, 0.95], [0.60, 1.00], [0.00, 1.00]],
        [[0.68, 0.61], [0.96, 0.61], [0.96, 0.96], [0.68, 0.96]],
        [[0.00, 0.95], [1.00, 0.95], [1.00, 1.00], [0.00, 1.00]],
      ],
    },
  };
  const DEFAULT_TEMPLATE = PRESETS.mummy;

  function makeLatticeFromNorm(norm, w, h) {
    return norm.map(([x, y]) => [x * w, y * h]);
  }
  function latticeToNorm(lat, w, h) {
    return lat.map(([x, y]) => [round4(x / w), round4(y / h)]);
  }
  function round4(v) { return Math.round(v * 10000) / 10000; }

  // ---------- basic image ops ----------
  function toGray(rgba, w, h) {
    const g = new Float32Array(w * h);
    for (let i = 0, j = 0; i < g.length; i++, j += 4) {
      g[i] = 0.299 * rgba[j] + 0.587 * rgba[j + 1] + 0.114 * rgba[j + 2];
    }
    return g;
  }

  // Box downsample by an integer factor k.
  function downsample(src, w, h, k) {
    if (k <= 1) return { data: src, w, h };
    const nw = Math.floor(w / k), nh = Math.floor(h / k);
    const out = new Float32Array(nw * nh);
    const inv = 1 / (k * k);
    for (let y = 0; y < nh; y++) {
      for (let x = 0; x < nw; x++) {
        let s = 0;
        for (let yy = 0; yy < k; yy++) {
          let o = (y * k + yy) * w + x * k;
          for (let xx = 0; xx < k; xx++) s += src[o + xx];
        }
        out[y * nw + x] = s * inv;
      }
    }
    return { data: out, w: nw, h: nh };
  }

  // Separable box blur of radius r on a float plane, `passes` times (approximates a Gaussian).
  function boxBlur(src, w, h, r, passes) {
    r = Math.max(0, Math.round(r));
    if (r === 0) return src.slice ? src.slice() : new Float32Array(src);
    let a = new Float32Array(src), b = new Float32Array(w * h);
    const norm = 1 / (2 * r + 1);
    for (let p = 0; p < (passes || 3); p++) {
      // horizontal a -> b
      for (let y = 0; y < h; y++) {
        const o = y * w;
        let acc = 0;
        for (let x = -r; x <= r; x++) acc += a[o + clampi(x, 0, w - 1)];
        for (let x = 0; x < w; x++) {
          b[o + x] = acc * norm;
          acc += a[o + clampi(x + r + 1, 0, w - 1)] - a[o + clampi(x - r, 0, w - 1)];
        }
      }
      // vertical b -> a
      for (let x = 0; x < w; x++) {
        let acc = 0;
        for (let y = -r; y <= r; y++) acc += b[clampi(y, 0, h - 1) * w + x];
        for (let y = 0; y < h; y++) {
          a[y * w + x] = acc * norm;
          acc += b[clampi(y + r + 1, 0, h - 1) * w + x] - b[clampi(y - r, 0, h - 1) * w + x];
        }
      }
    }
    return a;
  }
  function clampi(v, lo, hi) { return v < lo ? lo : v > hi ? hi : v; }

  // Gradient magnitude (central differences) of a lightly blurred plane, then square-rooted
  // to tame very strong edges. Gradients ignore exposure shifts between days.
  function gradMag(src, w, h) {
    const s = boxBlur(src, w, h, 1, 2);
    const g = new Float32Array(w * h);
    for (let y = 1; y < h - 1; y++) {
      for (let x = 1; x < w - 1; x++) {
        const i = y * w + x;
        const gx = s[i + 1] - s[i - 1], gy = s[i + w] - s[i - w];
        g[i] = Math.sqrt(Math.sqrt(gx * gx + gy * gy));
      }
    }
    return g;
  }

  function bilinear(img, w, h, x, y) {
    if (x < 0 || y < 0 || x > w - 1 || y > h - 1) return NaN;
    const x0 = x | 0, y0 = y | 0;
    const x1 = x0 < w - 1 ? x0 + 1 : x0, y1 = y0 < h - 1 ? y0 + 1 : y0;
    const fx = x - x0, fy = y - y0;
    const a = img[y0 * w + x0], b = img[y0 * w + x1], c = img[y1 * w + x0], d = img[y1 * w + x1];
    return (a + (b - a) * fx) + ((c + (d - c) * fx) - (a + (b - a) * fx)) * fy;
  }

  // ---------- similarity transform helpers ----------
  // T maps base pixel b to photo pixel p: p = s * R(theta) * b + t
  function simApply(T, x, y) {
    const c = Math.cos(T.theta) * T.s, s = Math.sin(T.theta) * T.s;
    return [c * x - s * y + T.tx, s * x + c * y + T.ty];
  }

  // Pick structure points inside a base ROI: strongest gradients on a coarse spread grid.
  function pickPoints(G, w, h, roi, count) {
    const [x0, y0, x1, y1] = roi.map(Math.round);
    const cells = 8; // spread points: best ones per cell of an 8x8 grid
    const per = Math.max(1, Math.ceil(count / (cells * cells)));
    const pts = [];
    for (let cy = 0; cy < cells; cy++) {
      for (let cx = 0; cx < cells; cx++) {
        const ax = Math.floor(x0 + (x1 - x0) * cx / cells), bx = Math.floor(x0 + (x1 - x0) * (cx + 1) / cells);
        const ay = Math.floor(y0 + (y1 - y0) * cy / cells), by = Math.floor(y0 + (y1 - y0) * (cy + 1) / cells);
        const cand = [];
        for (let y = Math.max(2, ay); y < Math.min(h - 2, by); y++)
          for (let x = Math.max(2, ax); x < Math.min(w - 2, bx); x++) cand.push(y * w + x);
        cand.sort((i, j) => G[j] - G[i] || i - j);
        // take every 3rd of the top 3*per to avoid clumping on one edge
        for (let k = 0, n = 0; k < cand.length && n < per; k += 3, n++) {
          const i = cand[k];
          pts.push([i % w, (i / w) | 0, G[i]]);
        }
      }
    }
    return pts;
  }

  function nccScore(pts, Gp, pw, ph, T) {
    let n = 0, sa = 0, sb = 0, saa = 0, sbb = 0, sab = 0;
    const c = Math.cos(T.theta) * T.s, s = Math.sin(T.theta) * T.s;
    for (let i = 0; i < pts.length; i++) {
      const bx = pts[i][0], by = pts[i][1], a = pts[i][2];
      const v = bilinear(Gp, pw, ph, c * bx - s * by + T.tx, s * bx + c * by + T.ty);
      if (v !== v) continue;
      n++; sa += a; sb += v; saa += a * a; sbb += v * v; sab += a * v;
    }
    if (n < pts.length * 0.6) return -1;
    const cov = sab - sa * sb / n, va = saa - sa * sa / n, vb = sbb - sb * sb / n;
    if (va <= 0 || vb <= 0) return -1;
    return cov / Math.sqrt(va * vb);
  }

  /**
   * Estimate the similarity transform that maps base pixels to photo pixels,
   * using the camera region (roi, base pixels) only, so the fixed frame art is ignored.
   * @param {Float32Array} baseGray @param {number} bw @param {number} bh
   * @param {Float32Array} photoGray @param {number} pw @param {number} ph
   * @param {number[]} roi [x0,y0,x1,y1] in base pixels
   * @param {{scaleMin?:number,scaleMax?:number,hint?:object}} [opts]
   * @returns {{s:number,theta:number,tx:number,ty:number,score:number}}
   */
  function alignSimilarity(baseGray, bw, bh, photoGray, pw, ph, roi, opts) {
    opts = opts || {};
    const smin = opts.scaleMin || 0.7, smax = opts.scaleMax || 1.5;
    const k0 = Math.max(1, Math.round(Math.max(bw, pw) / 260));
    const levels = [];
    for (let k = k0; k >= 1; k = k > 2 ? Math.round(k / 2) : k - 1) {
      levels.push(k);
      if (k === 1) break;
    }
    if (opts.fullRes === false && levels[levels.length - 1] === 1 && levels.length > 1) levels.pop();
    const pyr = {};
    function level(k) {
      if (!pyr[k]) {
        const b = downsample(baseGray, bw, bh, k), p = downsample(photoGray, pw, ph, k);
        pyr[k] = { b, p, Gb: gradMag(b.data, b.w, b.h), Gp: gradMag(p.data, p.w, p.h) };
      }
      return pyr[k];
    }

    // --- coarse exhaustive search over scale and translation (rotation 0) ---
    const L = level(k0);
    const roiC = roi.map(v => v / k0);
    let cands = [];
    if (opts.hint) {
      cands.push({ s: opts.hint.s, theta: opts.hint.theta || 0, tx: opts.hint.tx / k0, ty: opts.hint.ty / k0, score: 0 });
    } else {
      const pts = pickPoints(L.Gb, L.b.w, L.b.h, roiC, 700);
      const W = L.p.w, H = L.p.h, Gp = L.Gp;
      const vals = pts.map(p => p[2]);
      const mA = vals.reduce((a, b) => a + b, 0) / vals.length;
      let vA = 0; for (const v of vals) vA += (v - mA) * (v - mA);
      const top = [];
      // optional prior: search only near a starting transform (e.g. the same spot in the frame)
      const pr = opts.prior;
      const rc = [(roiC[0] + roiC[2]) / 2, (roiC[1] + roiC[3]) / 2];
      const reach = (opts.reach || 0.15) * Math.max(W, H);
      for (let s = pr ? pr.s * smin : smin; s <= (pr ? pr.s * smax : smax) + 1e-9; s *= 1.02) {
        const dx = new Int32Array(pts.length), dy = new Int32Array(pts.length);
        let minx = 1e9, maxx = -1e9, miny = 1e9, maxy = -1e9;
        for (let i = 0; i < pts.length; i++) {
          dx[i] = Math.round(pts[i][0] * s); dy[i] = Math.round(pts[i][1] * s);
          if (dx[i] < minx) minx = dx[i]; if (dx[i] > maxx) maxx = dx[i];
          if (dy[i] < miny) miny = dy[i]; if (dy[i] > maxy) maxy = dy[i];
        }
        const off = new Int32Array(pts.length);
        for (let i = 0; i < pts.length; i++) off[i] = dy[i] * W + dx[i];
        const n = pts.length;
        let tyA = -miny, tyB = H - maxy, txA = -minx, txB = W - maxx;
        if (pr) {
          // where the prior puts the ROI center, minus where this scale alone puts it
          const ex = pr.s * rc[0] + pr.tx / k0 - s * rc[0], ey = pr.s * rc[1] + pr.ty / k0 - s * rc[1];
          txA = Math.max(txA, Math.floor(ex - reach)); txB = Math.min(txB, Math.ceil(ex + reach));
          tyA = Math.max(tyA, Math.floor(ey - reach)); tyB = Math.min(tyB, Math.ceil(ey + reach));
        }
        for (let ty = tyA; ty < tyB; ty++) {
          for (let tx = txA; tx < txB; tx++) {
            const base = ty * W + tx;
            let sb = 0, sbb = 0, sab = 0;
            for (let i = 0; i < n; i++) {
              const v = Gp[base + off[i]];
              sb += v; sbb += v * v; sab += vals[i] * v;
            }
            const vb = sbb - sb * sb / n;
            if (vb <= 1e-9) continue;
            const sc = (sab - mA * sb) / Math.sqrt(vA * vb);
            if (top.length < 40 || sc > top[top.length - 1].score) {
              top.push({ s, theta: 0, tx, ty, score: sc });
              top.sort((a, b) => b.score - a.score);
              if (top.length > 40) top.pop();
            }
          }
        }
      }
      // non-maximum suppression: keep distinct candidates
      for (const c of top) {
        if (cands.every(d => Math.abs(d.tx - c.tx) > 4 || Math.abs(d.ty - c.ty) > 4 || Math.abs(Math.log(d.s / c.s)) > 0.05)) cands.push(c);
        if (cands.length >= 6) break;
      }
    }

    // --- refine each candidate down the pyramid with a pattern search on s, theta, tx, ty ---
    let best = null;
    for (const c0 of cands) {
      let T = { s: c0.s, theta: c0.theta, tx: c0.tx * k0, ty: c0.ty * k0 }; // full-res units
      let sc = -1;
      for (const k of levels) {
        const Lk = level(k);
        const pts = pickPoints(Lk.Gb, Lk.b.w, Lk.b.h, roi.map(v => v / k), k === 1 ? 2500 : 1600);
        const toLev = t => ({ s: t.s, theta: t.theta, tx: t.tx / k, ty: t.ty / k });
        let cur = toLev(T);
        sc = nccScore(pts, Lk.Gp, Lk.p.w, Lk.p.h, cur);
        let st = { t: 2, s: 0.012, a: 0.006 };
        for (let it = 0; it < 60 && st.t > 0.2; it++) {
          let improved = false;
          const tries = [
            ['tx', st.t], ['tx', -st.t], ['ty', st.t], ['ty', -st.t],
            ['s', st.s], ['s', -st.s], ['theta', st.a], ['theta', -st.a],
          ];
          for (const [key, d] of tries) {
            const cand = Object.assign({}, cur);
            if (key === 's') {
              // scale about the ROI center so translation does not have to compensate
              const cx = (roi[0] + roi[2]) / 2 / k, cy = (roi[1] + roi[3]) / 2 / k;
              const before = simApply(cur, cx, cy);
              cand.s = cur.s * (1 + d);
              const after = simApply(cand, cx, cy);
              cand.tx += before[0] - after[0]; cand.ty += before[1] - after[1];
            } else if (key === 'theta') {
              const cx = (roi[0] + roi[2]) / 2 / k, cy = (roi[1] + roi[3]) / 2 / k;
              const before = simApply(cur, cx, cy);
              cand.theta = cur.theta + d;
              const after = simApply(cand, cx, cy);
              cand.tx += before[0] - after[0]; cand.ty += before[1] - after[1];
            } else cand[key] += d;
            const v = nccScore(pts, Lk.Gp, Lk.p.w, Lk.p.h, cand);
            if (v > sc + 1e-6) { sc = v; cur = cand; improved = true; }
          }
          if (!improved) { st.t /= 2; st.s /= 2; st.a /= 2; }
        }
        T = { s: cur.s, theta: cur.theta, tx: cur.tx * k, ty: cur.ty * k };
      }
      if (!best || sc > best.score) best = Object.assign(T, { score: sc });
    }
    best.s = round6(best.s); best.theta = round6(best.theta);
    best.tx = round6(best.tx); best.ty = round6(best.ty); best.score = round6(best.score);
    return best;
  }
  function round6(v) { return Math.round(v * 1e6) / 1e6; }

  function transformLattice(lattice, T) {
    return lattice.map(([x, y]) => simApply(T, x, y).map(round6));
  }

  // ---------- seat geometry ----------
  function vtx(lat, cols, r, c) { return lat[r * (cols + 1) + c]; }
  // point at (u,v) inside seat (r,c); u,v may be outside 0..1 to grow the seat
  function cellPoint(lat, cols, r, c, u, v) {
    const a = vtx(lat, cols, r, c), b = vtx(lat, cols, r, c + 1), d = vtx(lat, cols, r + 1, c), e = vtx(lat, cols, r + 1, c + 1);
    const x = (1 - u) * (1 - v) * a[0] + u * (1 - v) * b[0] + (1 - u) * v * d[0] + u * v * e[0];
    const y = (1 - u) * (1 - v) * a[1] + u * (1 - v) * b[1] + (1 - u) * v * d[1] + u * v * e[1];
    return [x, y];
  }
  // quad of a seat grown by g on each side (fraction of the seat), corners TL TR BR BL
  function seatQuad(lat, cols, r, c, g) {
    g = g || 0;
    return [cellPoint(lat, cols, r, c, -g, -g), cellPoint(lat, cols, r, c, 1 + g, -g),
      cellPoint(lat, cols, r, c, 1 + g, 1 + g), cellPoint(lat, cols, r, c, -g, 1 + g)];
  }
  function seatAt(lat, rows, cols, x, y) {
    // front rows first, since they are drawn on top
    for (let r = rows - 1; r >= 0; r--) for (let c = 0; c < cols; c++) {
      if (pointInPoly(x, y, seatQuad(lat, cols, r, c, 0))) return r + '-' + c;
    }
    return null;
  }
  function pointInPoly(x, y, poly) {
    let inside = false;
    for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
      const [xi, yi] = poly[i], [xj, yj] = poly[j];
      if ((yi > y) !== (yj > y) && x < (xj - xi) * (y - yi) / (yj - yi) + xi) inside = !inside;
    }
    return inside;
  }

  // Homography mapping 4 src points to 4 dst points (DLT, h33 = 1).
  function homography(src, dst) {
    const A = [], bv = [];
    for (let i = 0; i < 4; i++) {
      const [x, y] = src[i], [u, v] = dst[i];
      A.push([x, y, 1, 0, 0, 0, -u * x, -u * y]); bv.push(u);
      A.push([0, 0, 0, x, y, 1, -v * x, -v * y]); bv.push(v);
    }
    const h = solve(A, bv);
    return [h[0], h[1], h[2], h[3], h[4], h[5], h[6], h[7], 1];
  }
  function solve(A, b) {
    const n = b.length, M = A.map((row, i) => row.concat([b[i]]));
    for (let i = 0; i < n; i++) {
      let p = i;
      for (let r = i + 1; r < n; r++) if (Math.abs(M[r][i]) > Math.abs(M[p][i])) p = r;
      [M[i], M[p]] = [M[p], M[i]];
      const d = M[i][i] || 1e-12;
      for (let r = 0; r < n; r++) if (r !== i) {
        const f = M[r][i] / d;
        for (let c = i; c <= n; c++) M[r][c] -= f * M[i][c];
      }
    }
    return M.map((row, i) => row[n] / (row[i] || 1e-12));
  }
  // Least-squares similarity (uniform scale, rotation, shift) from src points to dst points,
  // returned as a 3x3 matrix so homApply can use it.
  function similarity(src, dst) {
    const n = src.length;
    let sx = 0, sy = 0, dx = 0, dy = 0;
    for (let i = 0; i < n; i++) { sx += src[i][0]; sy += src[i][1]; dx += dst[i][0]; dy += dst[i][1]; }
    sx /= n; sy /= n; dx /= n; dy /= n;
    let num1 = 0, num2 = 0, den = 0;
    for (let i = 0; i < n; i++) {
      const x = src[i][0] - sx, y = src[i][1] - sy, u = dst[i][0] - dx, v = dst[i][1] - dy;
      num1 += x * u + y * v; num2 += x * v - y * u; den += x * x + y * y;
    }
    const a = num1 / (den || 1e-12), b = num2 / (den || 1e-12);
    return [a, -b, dx - a * sx + b * sy, b, a, dy - b * sx - a * sy, 0, 0, 1];
  }
  function homApply(H, x, y) {
    const w = H[6] * x + H[7] * y + H[8];
    return [(H[0] * x + H[1] * y + H[2]) / w, (H[3] * x + H[4] * y + H[5]) / w];
  }

  // ---------- masks ----------
  function fillPoly(mask, w, h, poly, value) {
    let ymin = Infinity, ymax = -Infinity;
    for (const p of poly) { ymin = Math.min(ymin, p[1]); ymax = Math.max(ymax, p[1]); }
    ymin = Math.max(0, Math.floor(ymin)); ymax = Math.min(h - 1, Math.ceil(ymax));
    for (let y = ymin; y <= ymax; y++) {
      const yc = y + 0.5, xs = [];
      for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
        const [xi, yi] = poly[i], [xj, yj] = poly[j];
        if ((yi > yc) !== (yj > yc)) xs.push(xi + (yc - yi) * (xj - xi) / (yj - yi));
      }
      xs.sort((a, b) => a - b);
      for (let k = 0; k + 1 < xs.length; k += 2) {
        const a = Math.max(0, Math.ceil(xs[k] - 0.5)), b = Math.min(w - 1, Math.floor(xs[k + 1] - 0.5));
        for (let x = a; x <= b; x++) mask[y * w + x] = value;
      }
    }
  }
  function strokeMask(mask, w, h, stroke, value) {
    const r = stroke.size / 2, pts = stroke.pts;
    for (let i = 0; i < pts.length; i++) {
      const a = pts[i], b = pts[Math.min(i + 1, pts.length - 1)];
      const x0 = Math.max(0, Math.floor(Math.min(a[0], b[0]) - r)), x1 = Math.min(w - 1, Math.ceil(Math.max(a[0], b[0]) + r));
      const y0 = Math.max(0, Math.floor(Math.min(a[1], b[1]) - r)), y1 = Math.min(h - 1, Math.ceil(Math.max(a[1], b[1]) + r));
      const dx = b[0] - a[0], dy = b[1] - a[1], L2 = dx * dx + dy * dy;
      for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) {
        const px = x + 0.5, py = y + 0.5;
        let t = L2 ? ((px - a[0]) * dx + (py - a[1]) * dy) / L2 : 0;
        t = t < 0 ? 0 : t > 1 ? 1 : t;
        const ex = a[0] + t * dx - px, ey = a[1] + t * dy - py;
        if (ex * ex + ey * ey <= r * r) mask[y * w + x] = value;
      }
    }
  }

  /**
   * project.fill maps each base seat to the person who sits there:
   *   fill['r-c'] = {photo: index, from: 'r-c', dx, dy, k, strokes: [...]}
   * "from" is the seat in that photo; it can differ from the base seat (that is how you clone).
   * dx, dy (base pixels) and k (scale) nudge the pasted piece. Seats with no entry keep the base.
   * Draw order: back rows first so front rows land on top.
   */
  function parseId(id) { const m = /^(\d+)-(\d+)$/.exec(id || ''); return m ? [+m[1], +m[2]] : null; }
  function planPieces(project) {
    const { rows, cols } = project.template;
    const out = [];
    for (const id of Object.keys(project.fill || {}).sort()) {
      const pl = project.fill[id], t = parseId(id), f = parseId(pl && pl.from);
      if (!t || !f || t[0] >= rows || t[1] >= cols || f[0] >= rows || f[1] >= cols) continue;
      if (!(pl.photo >= 0 && pl.photo < project.photos.length)) continue;
      const dx = +pl.dx || 0, dy = +pl.dy || 0, k = +pl.k || 1, strokes = pl.strokes || [];
      if (pl.photo === project.base && pl.from === id && !dx && !dy && k === 1 && !strokes.length) continue;
      out.push({ photo: pl.photo, from: f, to: t, id, dx, dy, k, strokes });
    }
    out.sort((a, b) => a.to[0] - b.to[0] || a.to[1] - b.to[1]);
    return { pieces: out };
  }
  // destination quad on the base after the nudge (scale about its centre, then shift)
  function placedQuad(baseLat, cols, pc, grow) {
    const q = seatQuad(baseLat, cols, pc.to[0], pc.to[1], grow);
    const cx = (q[0][0] + q[1][0] + q[2][0] + q[3][0]) / 4, cy = (q[0][1] + q[1][1] + q[2][1] + q[3][1]) / 4;
    return q.map(([x, y]) => [cx + pc.dx + (x - cx) * pc.k, cy + pc.dy + (y - cy) * pc.k]);
  }

  /**
   * Frame protection. Each ride prints the same frame art (characters, logos, date) over the
   * camera photo. frame is a list of polygons normalized to the print; inside them nothing is
   * pasted over the base and nothing is copied from a source photo. Edges are softened a little.
   * Returns, per photo index, a Float32Array (1 = frame, 0 = free), or nulls with no frame.
   */
  function frameMasks(images, frame) {
    const out = images.map(() => null), cache = {};
    if (!Array.isArray(frame) || !frame.length) return out;
    images.forEach((I, i) => {
      if (!I) return;
      const key = I.w + 'x' + I.h;
      if (!cache[key]) {
        let M = new Float32Array(I.w * I.h);
        for (const poly of frame) fillPoly(M, I.w, I.h, poly.map(([x, y]) => [x * I.w, y * I.h]), 1);
        cache[key] = boxBlur(M, I.w, I.h, Math.max(2, Math.round(I.w / 600)), 2);
      }
      out[i] = cache[key];
    });
    return out;
  }

  /**
   * Composite. images[i] = {rgba: Uint8ClampedArray, w, h} for project.photos[i].
   * Returns a new Uint8ClampedArray the size of the base photo.
   */
  function composite(project, images, onProgress) {
    const { cols } = project.template;
    const bi = project.base, B = images[bi];
    const bw = B.w, bh = B.h;
    const out = new Uint8ClampedArray(B.rgba);
    const baseLat = project.photos[bi].lattice;
    const grow = project.grow == null ? 0.06 : project.grow;
    const feather = project.feather == null ? 6 : project.feather;
    const { pieces } = planPieces(project);
    const fm = project.protectFrame === false ? images.map(() => null) : frameMasks(images, project.template.frame);
    const fb = fm[bi];
    pieces.forEach((pc, n) => {
      const ph = project.photos[pc.photo], P = images[pc.photo];
      const dq = placedQuad(baseLat, cols, pc, grow);
      const sq = seatQuad(ph.lattice, cols, pc.from[0], pc.from[1], grow);
      // 'shape' keeps the person's proportions (scale, turn and shift only); 'stretch' bends the
      // source seat onto the base seat corner to corner, which can squash or shear a person.
      const fit = project.fit === 'shape' ? 'shape' : 'stretch';
      const H = fit === 'shape' ? similarity(dq, sq) : homography(dq, sq); // base -> photo
      // bounding box of the seat and any "add" strokes, plus the feather margin
      let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
      const grow1 = (x, y, r) => { x0 = Math.min(x0, x - r); y0 = Math.min(y0, y - r); x1 = Math.max(x1, x + r); y1 = Math.max(y1, y + r); };
      for (const p of dq) grow1(p[0], p[1], 0);
      for (const st of pc.strokes) if (st.mode !== 'erase') for (const p of st.pts) grow1(p[0], p[1], st.size / 2);
      const m = feather * 3 + 2;
      x0 = Math.max(0, Math.floor(x0) - m); y0 = Math.max(0, Math.floor(y0) - m);
      x1 = Math.min(bw - 1, Math.ceil(x1) + m); y1 = Math.min(bh - 1, Math.ceil(y1) + m);
      if (x1 < x0 || y1 < y0) return;
      const sw = x1 - x0 + 1, sh = y1 - y0 + 1;
      let sub = new Float32Array(sw * sh);
      const shift = pts => pts.map(p => [p[0] - x0, p[1] - y0]);
      fillPoly(sub, sw, sh, shift(dq), 1);
      for (const st of pc.strokes) strokeMask(sub, sw, sh, { size: st.size, pts: shift(st.pts) }, st.mode === 'erase' ? 0 : 1);
      if (feather > 0) sub = boxBlur(sub, sw, sh, feather, 3);
      const gain = ph.gain == null ? 1 : ph.gain;
      const prgba = P.rgba, pw = P.w, phh = P.h, fs = fm[pc.photo];
      for (let y = 0; y < sh; y++) for (let x = 0; x < sw; x++) {
        let a = sub[y * sw + x];
        if (a <= 0.002) continue;
        const X = x + x0, Y = y + y0;
        if (fb) a *= 1 - fb[Y * bw + X];          // keep the base's own frame art on top
        if (a <= 0.002) continue;
        const [u, v] = homApply(H, X + 0.5, Y + 0.5);
        const sx = u - 0.5, sy = v - 0.5;
        if (sx < 0 || sy < 0 || sx > pw - 1 || sy > phh - 1) continue;
        const ix = sx | 0, iy = sy | 0, fx = sx - ix, fy = sy - iy;
        if (fs) a *= 1 - fs[Math.round(sy) * pw + Math.round(sx)]; // never copy the source's frame art
        if (a <= 0.002) continue;
        const ix1 = ix < pw - 1 ? ix + 1 : ix, iy1 = iy < phh - 1 ? iy + 1 : iy;
        const o = (Y * bw + X) * 4;
        for (let ch = 0; ch < 3; ch++) {
          const p00 = prgba[(iy * pw + ix) * 4 + ch], p10 = prgba[(iy * pw + ix1) * 4 + ch];
          const p01 = prgba[(iy1 * pw + ix) * 4 + ch], p11 = prgba[(iy1 * pw + ix1) * 4 + ch];
          const val = ((p00 + (p10 - p00) * fx) * (1 - fy) + (p01 + (p11 - p01) * fx) * fy) * gain;
          out[o + ch] = out[o + ch] + (val - out[o + ch]) * Math.min(1, a);
        }
      }
      if (onProgress) onProgress(n + 1, pieces.length);
    });
    return out;
  }

  // FNV-1a over pixel bytes: a short fingerprint to prove a rebuild is identical.
  function fingerprint(bytes) {
    let h = 0x811c9dc5;
    for (let i = 0; i < bytes.length; i++) { h ^= bytes[i]; h = Math.imul(h, 0x01000193) >>> 0; }
    return ('0000000' + h.toString(16)).slice(-8);
  }

  return {
    PRESETS, DEFAULT_TEMPLATE, parseId, placedQuad, makeLatticeFromNorm, latticeToNorm, toGray, downsample, boxBlur, gradMag,
    alignSimilarity, simApply, transformLattice, cellPoint, seatQuad, seatAt, pointInPoly,
    homography, similarity, homApply, fillPoly, strokeMask, planPieces, frameMasks, composite, fingerprint,
  };
});
