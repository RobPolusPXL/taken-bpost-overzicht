// Lokale uitlezing van een Bpost-routelijst. Alles draait in de browser:
// tabelraster zoeken, per rij enkel de cellen ID+Straat, Nr. en Product uitknippen
// en die met Tesseract.js lezen. De kolommen met naam en barcode worden nooit gelezen.

const TESS = "https://cdn.jsdelivr.net/npm/tesseract.js@7/dist/tesseract.min.js";
let workerP = null;

function loadScript(src) {
  return new Promise((res, rej) => {
    if (window.Tesseract) return res();
    const s = document.createElement("script"); s.src = src; s.onload = res; s.onerror = () => rej(new Error("OCR-bibliotheek laden mislukt"));
    document.head.appendChild(s);
  });
}
async function worker() {
  if (!workerP) workerP = (async () => { await loadScript(TESS); return window.Tesseract.createWorker("eng"); })();
  return workerP;
}

// ---------- beeld ----------
async function toGray(file, maxW = 2600) {
  const bmp = await createImageBitmap(file, { imageOrientation: "from-image" });
  const s = Math.min(1, maxW / Math.max(bmp.width, bmp.height));
  const W = Math.round(bmp.width * s), H = Math.round(bmp.height * s);
  const c = new OffscreenCanvas(W, H), x = c.getContext("2d");
  x.drawImage(bmp, 0, 0, W, H);
  const d = x.getImageData(0, 0, W, H).data, g = new Uint8ClampedArray(W * H);
  for (let i = 0, j = 0; j < g.length; i += 4, j++) g[j] = (d[i] * 299 + d[i + 1] * 587 + d[i + 2] * 114) / 1000;
  return { g, W, H };
}

// adaptieve drempel (gemiddelde over blok), donker = 1
function adaptive(g, W, H, b = 12, C = 12) {
  const I = new Float64Array((W + 1) * (H + 1));
  for (let y = 0; y < H; y++) { let r = 0; for (let x = 0; x < W; x++) { r += g[y * W + x]; I[(y + 1) * (W + 1) + x + 1] = I[y * (W + 1) + x + 1] + r; } }
  const o = new Uint8Array(W * H);
  for (let y = 0; y < H; y++) {
    const y0 = Math.max(0, y - b), y1 = Math.min(H, y + b + 1);
    for (let x = 0; x < W; x++) {
      const x0 = Math.max(0, x - b), x1 = Math.min(W, x + b + 1);
      const s = I[y1 * (W + 1) + x1] - I[y0 * (W + 1) + x1] - I[y1 * (W + 1) + x0] + I[y0 * (W + 1) + x0];
      o[y * W + x] = g[y * W + x] < s / ((x1 - x0) * (y1 - y0)) - C ? 1 : 0;
    }
  }
  return o;
}
// opening met een lijn = enkel runs van minstens k pixels houden
function runs(bw, W, H, k, horiz) {
  const o = new Uint8Array(W * H);
  const A = horiz ? H : W, B = horiz ? W : H, at = horiz ? (a, b) => a * W + b : (a, b) => b * W + a;
  for (let a = 0; a < A; a++) {
    let s = -1;
    for (let b = 0; b <= B; b++) {
      const on = b < B && bw[at(a, b)];
      if (on && s < 0) s = b;
      if (!on && s >= 0) { if (b - s >= k) for (let t = s; t < b; t++) o[at(a, t)] = 1; s = -1; }
    }
  }
  return o;
}
function dilate3(m, W, H) {
  const o = new Uint8Array(W * H);
  for (let y = 1; y < H - 1; y++) for (let x = 1; x < W - 1; x++) {
    const i = y * W + x;
    if (m[i - W - 1] | m[i - W] | m[i - W + 1] | m[i - 1] | m[i] | m[i + 1] | m[i + W - 1] | m[i + W] | m[i + W + 1]) o[i] = 1;
  }
  return o;
}
// samenhangende stukken; per stuk punten (gesampled) + kader
function components(m, W, H, minLen, horiz) {
  const lab = new Int32Array(W * H), out = [], st = [];
  let id = 0;
  for (let p = 0; p < m.length; p++) {
    if (!m[p] || lab[p]) continue;
    id++; st.length = 0; st.push(p); lab[p] = id;
    let x0 = W, x1 = 0, y0 = H, y1 = 0; const xs = [], ys = []; let n = 0;
    while (st.length) {
      const q = st.pop(), x = q % W, y = (q / W) | 0;
      if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y;
      if ((n++ & 3) === 0) { xs.push(x); ys.push(y); }
      const nb = [q - 1, q + 1, q - W, q + W];
      for (const r of nb) if (r >= 0 && r < m.length && m[r] && !lab[r] && Math.abs((r % W) - x) <= 1) { lab[r] = id; st.push(r); }
    }
    if ((horiz ? x1 - x0 : y1 - y0) >= minLen) out.push({ x0, x1, y0, y1, xs, ys });
  }
  return out;
}
function fit(us, vs) { // v = a*u + b
  let n = us.length, su = 0, sv = 0, suu = 0, suv = 0;
  for (let i = 0; i < n; i++) { su += us[i]; sv += vs[i]; suu += us[i] * us[i]; suv += us[i] * vs[i]; }
  const a = (n * suv - su * sv) / (n * suu - su * su || 1); return [a, (sv - a * su) / n];
}

function grid(g, W, H) {
  const bw = adaptive(g, W, H);
  const hm = dilate3(runs(bw, W, H, Math.round(W / 15), true), W, H);
  const vm = dilate3(runs(bw, W, H, Math.round(H / 25), false), W, H);
  const hs = components(hm, W, H, W / 10, true).map((c) => ({ ...c, k: fit(c.xs, c.ys) }));
  const vs = components(vm, W, H, H / 5, false).map((c) => ({ ...c, k: fit(c.ys, c.xs) }));
  if (!hs.length || vs.length < 3) throw new Error("Geen tabel gevonden. Neem de foto recht van boven, met de hele tabel in beeld.");
  const long = hs.filter((h) => h.x1 - h.x0 > W * 0.4);
  const ref = long.length ? long : hs;
  const slopeAt = (y) => ref.reduce((b, h) => (Math.abs(h.k[0] * W / 2 + h.k[1] - y) < Math.abs(b.k[0] * W / 2 + b.k[1] - y) ? h : b)).k[0];
  hs.forEach((h) => { const xc = (h.x0 + h.x1) / 2, yc = h.k[0] * xc + h.k[1]; h.ym = yc + slopeAt(yc) * (W / 2 - xc); });
  hs.sort((a, b) => a.ym - b.ym);
  const groups = [];
  for (const h of hs) {
    const last = groups[groups.length - 1];
    if (last && Math.abs(h.ym - last.reduce((s, q) => s + q.ym, 0) / last.length) < H / 100) last.push(h); else groups.push([h]);
  }
  const L = groups.map((gr) => ({ k: fit(gr.flatMap((h) => h.xs), gr.flatMap((h) => h.ys)), x0: Math.min(...gr.map((h) => h.x0)), x1: Math.max(...gr.map((h) => h.x1)) }));
  vs.forEach((v) => (v.xm = v.k[0] * H * 0.6 + v.k[1]));
  vs.sort((a, b) => a.xm - b.xm);
  // Straat|Nr en Nr|Naam liggen dicht bij elkaar
  let best = -1, gap = 1e9;
  for (let i = 0; i < vs.length - 1; i++) { const d = vs[i + 1].xm - vs[i].xm; if (d > 0.02 * W && d < 0.08 * W && d < gap) { gap = d; best = i; } }
  if (best < 0) throw new Error("Kolommen niet herkend. Neem de foto recht van boven.");
  return { L, vSN: vs[best], vNN: vs[best + 1], vNB: vs[best + 2] || null };
}

// vierhoek -> rechthoek (bilineair, volstaat voor smalle stroken), schalen, Otsu
function cell(g, W, H, P, sc) {
  const [tl, tr, br, bl] = P;
  const w = Math.round(Math.max(tr[0] - tl[0], br[0] - bl[0]) * sc), h = Math.round(Math.max(bl[1] - tl[1], br[1] - tr[1]) * sc);
  if (w < 10 || h < 10) return null;
  const pad = Math.round(h * 0.08), side = Math.round(4 * sc), ow = w - 2 * side, oh = h - 2 * pad;
  if (ow < 10 || oh < 10) return null;
  const px = new Uint8ClampedArray(ow * oh);
  let mn = 255, mx = 0;
  for (let y = 0; y < oh; y++) {
    const v = (y + pad) / h;
    for (let x = 0; x < ow; x++) {
      const u = (x + side) / w;
      const sx = (1 - v) * ((1 - u) * tl[0] + u * tr[0]) + v * ((1 - u) * bl[0] + u * br[0]);
      const sy = (1 - v) * ((1 - u) * tl[1] + u * tr[1]) + v * ((1 - u) * bl[1] + u * br[1]);
      const x0 = Math.floor(sx), y0 = Math.floor(sy), fx = sx - x0, fy = sy - y0;
      if (x0 < 0 || y0 < 0 || x0 >= W - 1 || y0 >= H - 1) { px[y * ow + x] = 255; continue; }
      const i = y0 * W + x0;
      const val = (g[i] * (1 - fx) + g[i + 1] * fx) * (1 - fy) + (g[i + W] * (1 - fx) + g[i + W + 1] * fx) * fy;
      px[y * ow + x] = val; if (val < mn) mn = val; if (val > mx) mx = val;
    }
  }
  const hist = new Array(256).fill(0), rng = mx - mn || 1;
  for (let i = 0; i < px.length; i++) { px[i] = ((px[i] - mn) * 255) / rng; hist[px[i]]++; }
  let sum = 0, sB = 0, wB = 0, th = 128, vMax = 0;
  for (let t = 0; t < 256; t++) sum += t * hist[t];
  for (let t = 0; t < 256; t++) { wB += hist[t]; if (!wB) continue; const wF = px.length - wB; if (!wF) break; sB += t * hist[t]; const mB = sB / wB, mF = (sum - sB) / wF, v = wB * wF * (mB - mF) ** 2; if (v > vMax) { vMax = v; th = t; } }
  const B = 20, c = document.createElement("canvas"); c.width = ow + 2 * B; c.height = oh + 2 * B;
  const x = c.getContext("2d"); x.fillStyle = "#fff"; x.fillRect(0, 0, c.width, c.height);
  const id = x.createImageData(ow, oh);
  for (let i = 0; i < px.length; i++) { const v = px[i] > th ? 255 : 0; id.data[i * 4] = id.data[i * 4 + 1] = id.data[i * 4 + 2] = v; id.data[i * 4 + 3] = 255; }
  x.putImageData(id, B, B);
  return c;
}

async function read(w, canvas, psm, whitelist) {
  await w.setParameters({ tessedit_pageseg_mode: String(psm), tessedit_char_whitelist: whitelist || "" });
  return (await w.recognize(canvas)).data.text.trim();
}

// ---------- tekst -> rij ----------
function parseAddr(t) {
  const s = t.replace(/[|_—\[\];!,]/g, " ").replace(/\s+/g, " ").trim();
  const pc = s.match(/\b(\d{4})\s+([A-Z][A-Z\- ]{2,})$/) || s.match(/\b\d{3,4}\s+([A-Z][A-Z\-]{3,})/);
  let gem = pc ? (pc[2] || pc[1]).trim() : "";
  let rest = pc ? s.slice(0, pc.index) + " " + s.slice(pc.index + pc[0].length) : s;
  const idm = rest.match(/\b(\d{1,3})\b/);
  const id = idm ? +idm[1] : null;
  if (idm) rest = rest.slice(0, idm.index) + rest.slice(idm.index + idm[0].length);
  let street = (rest.match(/[A-Z][A-Z' .\-]{3,}/g) || []).map((x) => x.trim()).sort((a, b) => b.length - a.length)[0] || "";
  street = street.replace(/^([A-Z]{1,2}\s+)+/, "").replace(/(\s+[A-Z]{1,2})+$/, "").trim(); // losse ruisletters vooraan/achteraan
  return { id, street, gem };
}
function prod(t) {
  const m = t.match(/\bP\s?([1-9])\b/); if (m) return "P" + m[1];
  if (/sign/i.test(t)) return "IZ Sign";
  return null;
}

// ---------- fuzzy straatnamen ----------
function lev(a, b) {
  const d = Array.from({ length: a.length + 1 }, (_, i) => [i]);
  for (let j = 1; j <= b.length; j++) d[0][j] = j;
  for (let i = 1; i <= a.length; i++) for (let j = 1; j <= b.length; j++) d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
  return d[a.length][b.length];
}
const squash = (s) => s.toUpperCase().replace(/[^A-Z]/g, "");
const SUFFIX = /(STRAAT|LAAN|PLEIN|WEG|HOF|DREEF|BAAN|PARK|LEI|VELD|BERG|STEEG|KAAI|MARKT|PAD|ERF|HEIDE|BOS|VEST)$/;
// een nette naam (bekend achtervoegsel, geen losse letters) vertrouwen we; anders zoeken we de dichtste bekende naam
const looksClean = (s) => SUFFIX.test(squash(s)) && !/(^|\s)[A-Z](\s|$)/.test(s.trim());
export function snapStreet(raw, known, force) {
  const r = squash(raw); if (!r) return raw;
  const clean = !force && looksClean(raw);
  let best = null, bd = 1e9;
  for (const k of known) { const d = lev(r, squash(k)); if (d < bd) { bd = d; best = k; } }
  return best && bd <= (clean ? 2 : Math.max(2, Math.round(r.length * 0.3))) ? best : raw;
}

// ---------- hoofdfunctie ----------
export async function readRoutelijst(file, known = [], onProgress = () => {}) {
  onProgress("Foto voorbereiden…");
  const { g, W, H } = await toGray(file);
  const { L, vSN, vNN, vNB } = grid(g, W, H);
  const w = await worker();
  const hy = (l, x) => l.k[0] * x + l.k[1], vx = (v, y) => v.k[0] * y + v.k[1];
  const rows = [];
  let date = null, declared = null;
  const pairs = [];
  for (let r = 0; r < L.length - 1; r++) {
    const lt = L[r], lb = L[r + 1], h = hy(lb, W / 2) - hy(lt, W / 2);
    if (h > H / 70 && h < H / 10) pairs.push([lt, lb]);
  }
  for (let i = 0; i < pairs.length; i++) {
    onProgress("Rij " + (i + 1) + " van " + pairs.length + " lezen…");
    const [lt, lb] = pairs[i];
    const xm = vSN.xm, yt = hy(lt, xm), yb = hy(lb, xm);
    const left = Math.max(Math.min(lt.x0, lb.x0), 0) + 2;
    const P = (xt, xt2, xb, xb2) => [[xt, hy(lt, xt)], [xt2, hy(lt, xt2)], [xb2, hy(lb, xb2)], [xb, hy(lb, xb)]];
    const a = cell(g, W, H, P(left, vx(vSN, yt), left, vx(vSN, yb)), 3);
    const n = cell(g, W, H, P(vx(vSN, yt), vx(vNN, yt), vx(vSN, yb), vx(vNN, yb)), 3);
    if (!a || !n) continue;
    const ta = await read(w, a, 6);
    if (!/[A-Z]{4,}/.test(ta) || /straat \+|gemeente|geplande/i.test(ta)) {
      const m = ta.match(/(\d{2})\/(\d{2})\/(\d{4})/); if (m && !date) date = m[3] + "-" + m[2] + "-" + m[1];
      const nn = await read(w, n, 7, "0123456789"); if (/datum/i.test(ta) === false && /^\d{2,3}$/.test(nn) && declared == null && date) declared = +nn;
      continue;
    }
    const p = parseAddr(ta.toUpperCase());
    if (!p.street) continue;
    const nr = (await read(w, n, 7, "0123456789/ABCDEFGH")).replace(/\s+/g, "");
    let product = null;
    if (vNB) {
      const xr = Math.min(lt.x1, lb.x1) - 4, xbt = vx(vNB, yt), xbb = vx(vNB, yb);
      if (xr > xbt + 50) { const pc = cell(g, W, H, P(xbt, xr, xbb, xr), 2); if (pc) product = prod(await read(w, pc, 6)); }
    }
    const gemLike = lev(squash(p.street), squash(p.gem || "BERINGEN")) <= 3 && !SUFFIX.test(squash(p.street));
    if (squash(p.street).length < 5 || gemLike) continue;
    rows.push({ id: p.id, street: p.street, gemeente: p.gem, nr: /^\d/.test(nr) ? nr : "", product });
  }
  // straatnamen gelijktrekken: eerst met eerder bewaarde, dan onderling (meest voorkomende variant)
  const pool = known.slice();
  const counts = {};
  rows.forEach((r) => { r.street = snapStreet(r.street, pool); counts[r.street] = (counts[r.street] || 0) + 1; });
  const variants = Object.keys(counts).sort((a, b) => counts[b] - counts[a]);
  rows.forEach((r) => { if (!pool.includes(r.street)) r.street = snapStreet(r.street, variants.filter((v) => v !== r.street && counts[v] > counts[r.street])); });
  const gems = {}; rows.forEach((r) => { if (r.gemeente) gems[r.gemeente] = (gems[r.gemeente] || 0) + 1; });
  const gv = Object.keys(gems).sort((a, b) => gems[b] - gems[a]);
  rows.forEach((r) => { if (r.gemeente) r.gemeente = snapStreet(r.gemeente, gv.slice(0, 1)); });
  return { date, declared, rows };
}
