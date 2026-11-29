/* Background worker: heavy image math off the main thread. */
importScripts('core.js');
const C = self.MummyCore;
const imgs = new Map(); // uid -> {rgba, w, h, gray}

self.onmessage = (e) => {
  const m = e.data;
  try {
    if (m.type === 'img') { imgs.set(m.uid, { rgba: new Uint8ClampedArray(m.buf), w: m.w, h: m.h }); return; }
    if (m.type === 'drop') { imgs.delete(m.uid); return; }
    if (m.type === 'align') {
      const B = gray(m.baseUid), P = gray(m.photoUid);
      const T = C.alignSimilarity(B.gray, B.w, B.h, P.gray, P.w, P.h, m.roi, m.opts);
      self.postMessage({ req: m.req, ok: true, T });
      return;
    }
    if (m.type === 'compose') {
      const list = m.uids.map(u => u == null ? null : imgs.get(u));
      const out = C.composite(m.project, list);
      const fp = C.fingerprint(out);
      self.postMessage({ req: m.req, ok: true, buf: out.buffer, fp }, [out.buffer]);
      return;
    }
  } catch (err) {
    self.postMessage({ req: m.req, ok: false, error: String(err && err.message || err) });
  }
};
function gray(uid) {
  const I = imgs.get(uid);
  if (!I) throw new Error('photo not loaded');
  if (!I.gray) I.gray = C.toGray(I.rgba, I.w, I.h);
  return I;
}
