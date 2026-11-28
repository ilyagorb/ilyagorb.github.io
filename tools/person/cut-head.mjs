// Cuts the head (hair, face, beard, a little neck) out of the owner's headshot for the figure
// beside the dig site, South Park "photo head" style, and writes assets/person-head.png. Only the
// cut-out is kept in the repo, never the photo.
//
// Run (Windows; Node has no JPEG decoder, so System.Drawing decodes it first, outside the repo):
//   powershell -File tools/person/decode-photo.ps1 headshot.jpg C:	empphoto.bgra
//   node tools/person/cut-head.mjs C:	empphoto.bgra [previewDir]
//
// The segmentation is tuned to that photo (277 x 294): within a generous ellipse round the head,
// skin and beard are the strongly warm pixels, hair the darker warm-grey ones; the light, warm wall
// behind the hair is bright, the banner and windows are blue. The largest such region, with its
// holes (eyes, teeth) filled, is the head; it is smoothed, feathered by about a pixel, and the
// colours along its edge are taken from just inside it so no background shows through as a halo.

import fs from "node:fs";
import path from "node:path";
import { png } from "../png.mjs";

const [raw, pdir] = process.argv.slice(2);
if (!raw) { console.error("usage: node tools/person/cut-head.mjs <photo.bgra> [previewDir]"); process.exit(1); }
const [w, h, st] = fs.readFileSync(raw + ".size", "utf8").trim().split(/\s+/).map(Number);
const src = fs.readFileSync(raw);
const rgbAt = (x, y) => { const i = y * st + x * 4; return [src[i + 2], src[i + 1], src[i]]; };

// ---- classify within the region round the head --------------------------------------------------
const CX = 138, CY = 128, RX = 64, RY = 104;              // ellipse round the head (photo px)
const bottom = (x) => 224 - ((x - 140) / 34) ** 2 * 8;    // the cut under the beard: a gentle arc
let m = new Float32Array(w * h);
for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
  if (((x - CX) / RX) ** 2 + ((y - CY) / RY) ** 2 > 1 || y > bottom(x)) continue;
  if (x < 81 && y > 90) continue;                                    // a dark patch of background by the left ear
  if (y > 176 && x > 187 - (y - 176) * 0.65) continue;               // the collar's shadow right of the beard
  const [r, g, b] = rgbAt(x, y), lum = 0.3 * r + 0.59 * g + 0.11 * b;
  m[y * w + x] = (r - g > 35 && r - b > 40) || (lum < 160 && r - b > 8) ? 1 : 0;
}
const N4 = [[1, 0], [-1, 0], [0, 1], [0, -1]];
const flood = (seed, ok) => {
  const seen = new Uint8Array(w * h), q = [...seed];
  for (const i of q) seen[i] = 1;
  while (q.length) {
    const j = q.pop(), x = j % w, y = (j / w) | 0;
    for (const [dx, dy] of N4) { const X = x + dx, Y = y + dy, k = Y * w + X; if (X >= 0 && Y >= 0 && X < w && Y < h && !seen[k] && ok(k)) { seen[k] = 1; q.push(k); } }
  }
  return seen;
};
const morph = (a, rad, grow) => {                          // dilate (grow) or erode with a disc
  const o = new Float32Array(w * h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    let v = grow ? 0 : 1;
    for (let dy = -rad; dy <= rad; dy++) for (let dx = -rad; dx <= rad; dx++) {
      if (dx * dx + dy * dy > rad * rad + 0.5) continue;
      const X = x + dx, Y = y + dy, s = X < 0 || Y < 0 || X >= w || Y >= h ? 0 : a[Y * w + X];
      v = grow ? Math.max(v, s) : Math.min(v, s);
    }
    o[y * w + x] = v;
  }
  return o;
};
// open (drops specks of the logo and the dark corner by the left ear), keep the largest region
m = morph(morph(m, 2, false), 2, true);
{
  const lab = new Int32Array(w * h).fill(-1); let best = -1, bestN = 0, id = 0;
  for (let i = 0; i < w * h; i++) if (m[i] > 0.5 && lab[i] < 0) {
    const q = [i]; let n = 0; lab[i] = id;
    while (q.length) {
      const j = q.pop(), x = j % w, y = (j / w) | 0; n++;
      for (const [dx, dy] of N4) { const X = x + dx, Y = y + dy, k = Y * w + X; if (X >= 0 && Y >= 0 && X < w && Y < h && lab[k] < 0 && m[k] > 0.5) { lab[k] = id; q.push(k); } }
    }
    if (n > bestN) { bestN = n; best = id; } id++;
  }
  for (let i = 0; i < w * h; i++) m[i] = lab[i] === best ? 1 : 0;
}
// fill the holes: only what the border reaches is background
{
  const border = []; for (let x = 0; x < w; x++) border.push(x, (h - 1) * w + x); for (let y = 0; y < h; y++) border.push(y * w, y * w + w - 1);
  const bg = flood(border.filter((i) => m[i] < 0.5), (k) => m[k] < 0.5);
  for (let i = 0; i < w * h; i++) m[i] = bg[i] ? 0 : 1;
}
// close small notches along the edge
m = morph(morph(m, 2, true), 2, false);

// ---- smooth edge and alpha ----------------------------------------------------------------------
const blur = (a, s) => {
  const r = Math.ceil(s * 3), k = Array.from({ length: 2 * r + 1 }, (_, i) => Math.exp(-((i - r) ** 2) / (2 * s * s))), ks = k.reduce((p, q) => p + q);
  const t = new Float32Array(w * h), o = new Float32Array(w * h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { let v = 0; for (let i = -r; i <= r; i++) v += k[i + r] * a[y * w + clampI(x + i, w)]; t[y * w + x] = v / ks; }
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { let v = 0; for (let i = -r; i <= r; i++) v += k[i + r] * t[clampI(y + i, h) * w + x]; o[y * w + x] = v / ks; }
  return o;
};
function clampI(v, n) { return v < 0 ? 0 : v >= n ? n - 1 : v; }
const soft = blur(m, 1.4);
// the contour sits a little inside the mask (0.56) so no background rim is left; ~1 px ramp
const alpha = soft.map((v) => Math.min(1, Math.max(0, (v - 0.56) / 0.22 + 0.5)));

// ---- colours: the edge band takes its colour from just inside -----------------------------------
const core = morph(alpha.map((a) => (a >= 0.999 ? 1 : 0)), 2, false);
const out = { x0: w, y0: h, x1: 0, y1: 0 };
const rgba = Buffer.alloc(w * h * 4);
for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
  const i = y * w + x, a = alpha[i];
  if (a <= 0.01) continue;
  let [r, g, b] = rgbAt(x, y);
  if (!core[i]) {
    let n = 0, R = 0, G = 0, B = 0;
    for (let rad = 3; rad <= 6 && n === 0; rad++) for (let dy = -rad; dy <= rad; dy++) for (let dx = -rad; dx <= rad; dx++) {
      const X = x + dx, Y = y + dy;
      if (X < 0 || Y < 0 || X >= w || Y >= h || !core[Y * w + X] || dx * dx + dy * dy > rad * rad) continue;
      const wt = 1 / (1 + dx * dx + dy * dy), c = rgbAt(X, Y); R += c[0] * wt; G += c[1] * wt; B += c[2] * wt; n += wt;
    }
    // blend towards the inside colour, more so the further out the pixel is
    if (n) { const t = Math.min(1, (1 - a) * 1.4 + 0.35); r = r * (1 - t) + (R / n) * t; g = g * (1 - t) + (G / n) * t; b = b * (1 - t) + (B / n) * t; }
  }
  rgba[i * 4] = r; rgba[i * 4 + 1] = g; rgba[i * 4 + 2] = b; rgba[i * 4 + 3] = Math.round(a * 255);
  out.x0 = Math.min(out.x0, x); out.y0 = Math.min(out.y0, y); out.x1 = Math.max(out.x1, x); out.y1 = Math.max(out.y1, y);
}

// ---- crop and write -----------------------------------------------------------------------------
const P = 2, cx0 = Math.max(0, out.x0 - P), cy0 = Math.max(0, out.y0 - P), cw = Math.min(w, out.x1 + P + 1) - cx0, ch = Math.min(h, out.y1 + P + 1) - cy0;
const crop = Buffer.alloc(cw * ch * 4);
for (let y = 0; y < ch; y++) rgba.copy(crop, y * cw * 4, ((cy0 + y) * w + cx0) * 4, ((cy0 + y) * w + cx0 + cw) * 4);
const here = path.dirname(new URL(import.meta.url).pathname.replace(/^\/(\w:)/, "$1"));
const file = path.join(here, "../../assets/person-head.png");
fs.writeFileSync(file, png(cw, ch, crop));
// where the chin is (bottom of the beard on the centre line), for person.json
console.log(`person-head.png ${cw}x${ch} (photo crop at ${cx0},${cy0}); ${fs.statSync(file).size} bytes`);

if (pdir) {
  fs.mkdirSync(pdir, { recursive: true });
  for (const [name, bg] of [["head-dark", [16, 21, 28]], ["head-light", [235, 235, 235]], ["head-red", [200, 30, 60]]]) {
    const k = 3, o = Buffer.alloc(cw * k * ch * k * 4);
    for (let y = 0; y < ch * k; y++) for (let x = 0; x < cw * k; x++) {
      const i = (((y / k) | 0) * cw + ((x / k) | 0)) * 4, a = crop[i + 3] / 255, j = (y * cw * k + x) * 4;
      for (let c = 0; c < 3; c++) o[j + c] = crop[i + c] * a + bg[c] * (1 - a); o[j + 3] = 255;
    }
    fs.writeFileSync(path.join(pdir, `${name}.png`), png(cw * k, ch * k, o));
  }
}
