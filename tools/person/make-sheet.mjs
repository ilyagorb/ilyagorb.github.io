// Draws the body of the figure that stands beside the dig site (assets/person.png and
// assets/person.json): pixel art of a man in an open olive casual jacket over a crew-neck tee,
// blue jeans and dark-brown boots, seen from the front. The head is not drawn here: it is a photo
// cut-out (assets/person-head.png, made by cut-head.mjs) that js/person.js sets on the neck, South
// Park style, slightly too big, bobbing and tilting with the per-frame offsets written here.
//
// The body is built from signed-distance shapes in centimetres (x right, y up, feet at the origin)
// and sampled at the centre of each pixel (CM centimetres per pixel), so it stays crisp pixel art;
// then a darker edge where a part overlaps another, and a dark outline round the whole.
//
// Run: node tools/person/make-sheet.mjs [previewDir]
// previewDir gets a contact sheet of every frame, with the head, at 60 and 120 CSS px tall and large.

import fs from "node:fs";
import path from "node:path";
import zlib from "node:zlib";
import { png } from "../png.mjs";

const CM = 3;                                  // centimetres per body pixel
const FW = 48, FH = 88, FX = 22, FY = 86;      // frame, and the feet (x = 0, y = 0) in it
const HEAD = { src: "assets/person-head.png", anchor: [59, 189], cm: 0.44, mouthY: 146 };   // bold oversized caricature head (cm per photo px)
const NECK = [0, 140.5];                       // where the chin sits on the body (cm)
const OUT = "#14171d";

const C = {
  jacket: "#4b5d46", jacketS: "#323f2f", jacketH: "#647a5d", jacketE: "#1f281d", collar: "#5a6f54",
  tee: "#dfe5ec", teeS: "#b4c0ce", teeRib: "#c8d2de", skin: "#e3a07a", skinS: "#bf7a57",
  belt: "#3a2518", buckle: "#9aa4b2",
  denim: "#35557e", denimS: "#233956", denimH: "#4b71a0", cuff: "#4d73a1",
  shoe: "#5a3925", shoeS: "#362015", shoeH: "#7d5238", sole: "#2a211b",
};

// ---- signed distances (cm) ---------------------------------------------------------------------
const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const rad = (a) => (a * Math.PI) / 180;
const circle = (cx, cy, r) => (x, y) => Math.hypot(x - cx, y - cy) - r;
function ellipse(cx, cy, rx, ry) {
  return (x, y) => {
    const px = x - cx, py = y - cy, k0 = Math.hypot(px / rx, py / ry), k1 = Math.hypot(px / (rx * rx), py / (ry * ry));
    return k1 < 1e-9 ? -Math.min(rx, ry) : (k0 * (k0 - 1)) / k1;
  };
}
function box(cx, cy, hw, hh, r = 0, ang = 0) {
  const c = Math.cos(rad(ang)), s = Math.sin(rad(ang));
  return (x, y) => {
    const dx = x - cx, dy = y - cy, lx = dx * c + dy * s, ly = -dx * s + dy * c;
    const qx = Math.abs(lx) - hw + r, qy = Math.abs(ly) - hh + r;
    return Math.hypot(Math.max(qx, 0), Math.max(qy, 0)) + Math.min(Math.max(qx, qy), 0) - r;
  };
}
function cone([ax, ay], [bx, by], ra, rb = ra) {       // a capsule from a (radius ra) to b (radius rb)
  const h = Math.hypot(bx - ax, by - ay), ux = (bx - ax) / h, uy = (by - ay) / h, b = (ra - rb) / h, a = Math.sqrt(1 - b * b);
  return (x, y) => {
    const dx = x - ax, dy = y - ay, py = dx * ux + dy * uy, px = Math.abs(-dx * uy + dy * ux), k = -b * px + a * py;
    if (k < 0) return Math.hypot(px, py) - ra;
    if (k > a * h) return Math.hypot(px, py - h) - rb;
    return a * px + b * py - ra;
  };
}
function poly(v) {
  return (x, y) => {
    let d = (x - v[0][0]) ** 2 + (y - v[0][1]) ** 2, s = 1;
    for (let i = 0, j = v.length - 1; i < v.length; j = i, i++) {
      const ex = v[j][0] - v[i][0], ey = v[j][1] - v[i][1], wx = x - v[i][0], wy = y - v[i][1];
      const h = clamp((wx * ex + wy * ey) / (ex * ex + ey * ey), 0, 1), bx = wx - ex * h, by = wy - ey * h;
      d = Math.min(d, bx * bx + by * by);
      const c1 = y >= v[i][1], c2 = y < v[j][1], c3 = ex * wy > ey * wx;
      if ((c1 && c2 && c3) || (!c1 && !c2 && !c3)) s = -s;
    }
    return s * Math.sqrt(d);
  };
}
const union = (...f) => (x, y) => { let d = Infinity; for (const g of f) d = Math.min(d, g(x, y)); return d; };
const inter = (...f) => (x, y) => { let d = -Infinity; for (const g of f) d = Math.max(d, g(x, y)); return d; };
const minus = (a, b) => (x, y) => Math.max(a(x, y), -b(x, y));
const round = (f, r) => (x, y) => f(x, y) - r;
const below = (y0) => (x, y) => y - y0;
const polar = ([x, y], ang, len) => [x + Math.cos(rad(ang)) * len, y + Math.sin(rad(ang)) * len];
const ease = (t) => (t < 0.5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2);

// ---- the body for one pose ----------------------------------------------------------------------
// raise: 0..1, his left arm (the viewer's right) coming up; wave: the phase of the wave;
// talk: optional gesturing arm angles { l1, l2, lOpen, lFore, r1, r2, rOpen, rFore }
function scene({ raise = 0, wave = 0, talk = null }) {
  const L = [];
  // a part: fill, a shadow on the side away from the light (upper left), maybe a highlight towards
  // it; `edge` draws its border darker where it lies over another part
  const part = (d, f, o = {}) => L.push({ d, f, s: o.s, sv: o.sv ?? [3, -3], h: o.h, hv: o.hv ?? [-3, 3], edge: o.edge, sil: o.sil ?? true });

  // boots (dark-brown leather with subtle toe highlight & grounded dark sole)
  for (const side of [-1, 1]) {
    const cx = side * 10.2;
    part(round(box(cx, 4.6, 6.6, 2.9), 1.8), C.shoe, { s: C.shoeS, h: C.shoeH, sv: [3, -2], hv: [-2.5, 3] });
    part(box(cx, 0.9, 8.4, 1.3), C.sole);
  }

  // cuffed indigo denim jeans with natural leg taper and subtle knee shading
  const legs = inter(
    union(box(0, 75.8, 16.0, 6.2, 2.2), cone([-9.2, 74], [-9.8, 9], 7.1, 5.9), cone([9.2, 74], [9.8, 9], 7.1, 5.9)),
    (x, y) => 8.5 - y,
  );
  part(legs, C.denim, { s: C.denimS, h: C.denimH, sv: [4, -3], hv: [-3, 0] });
  part(inter(legs, box(0, 10.6, 17, 1.7)), C.cuff, { s: C.denim, sv: [4, 0], sil: false });
  part(box(0.8, 74.5, 0.9, 3.6), C.denimS, { sil: false });
  for (const side of [-1, 1]) {
    part(inter(legs, box(side * 9.6, 44, 3.4, 1.1)), C.denimH, { sil: false });
    part(inter(legs, box(side * 9.6, 41.5, 3.0, 0.9)), C.denimS, { sil: false });
  }

  // neck, casual crew-neck tee, and dark leather belt grounding the waistline
  part(box(0, 138.0, 5.4, 3.2, 1), C.skin, { s: C.skinS, sv: [2, 2.5] });
  part(cone([0, 143], [0, 138.5], 3.8, 5.4), C.skinS, { sil: false });
  const neckCut = circle(0, 142.0, 5.8);
  const tee = minus(round(poly([[-7.5, 140], [7.5, 140], [18.5, 136], [16.0, 96], [15.8, 81.2], [-15.8, 81.2], [-16.0, 96], [-18.5, 136]]), 1), neckCut);
  part(tee, C.tee, { s: C.teeS, sv: [3, -3] });
  part(inter(tee, circle(0, 142.0, 8.8)), C.teeRib, { s: C.teeS, sv: [3, -2], sil: false });
  part(inter(tee, box(0, 83.2, 16, 1.3)), C.teeS, { sil: false });
  part(box(0, 80.2, 16.0, 1.8, 0.4), C.belt, { sil: false });
  part(box(0, 80.2, 2.1, 1.6), C.buckle, { sil: false });

  // open olive casual jacket with broader shoulders, natural V-taper, lapels, and pockets
  const openFront = poly([[-5.3, 144], [5.3, 144], [4.9, 74], [-4.9, 74]]);
  const jacket = minus(
    round(poly([[-8.5, 140.8], [8.5, 140.8], [22.2, 136.5], [20.6, 118], [18.5, 96], [19.0, 77.5], [-19.0, 77.5], [-18.5, 96], [-20.6, 118], [-22.2, 136.5]]), 1),
    openFront,
  );
  part(jacket, C.jacket, { s: C.jacketS, h: C.jacketH, sv: [3.5, -3], hv: [-3, 2.5] });
  part(inter(jacket, box(0, 78.6, 20.0, 1.8)), C.jacketS, { sil: false });
  for (const side of [-1, 1]) {
    part(inter(jacket, poly([[side * 4.9, 141.2], [side * 11.4, 139.5], [side * 10.6, 131.5], [side * 4.9, 129.8]])), C.collar, { s: C.jacketS, h: C.jacketH, sv: [side * 2.5, -2], hv: [-2, 2], sil: false });
    part(inter(jacket, box(side * 5.8, 105, 0.9, 24)), C.jacketS, { sil: false });
    part(box(side * 11.8, 90.5, 1.0, 4.4, 0, side * -12), C.jacketS, { sil: false });
  }

  // ---- arms. Clean tapered sleeves and tidy, compact pixel hands (no spiky/deformed blobs).
  const arm = (side, a1, a2, handAng, handMode = "rest", fore = 1, shLift = 0) => {
    const sh = [side * 20.2, 133.5 + shLift];
    const el = polar(sh, a1, 26), wr = polar(el, a2, 24 * fore);
    const hc = polar(wr, handAng, 4.8);

    const drawSleeve = () => {
      const sleeve = union(cone(sh, el, 5.8, 4.8), cone(el, wr, 4.7, 4.2));
      part(sleeve, C.jacket, { s: C.jacketS, h: C.jacketH, sv: [3, -3], edge: C.jacketE });
      const cuffCenter = polar(wr, a2 + 180, 1.6);
      part(inter(sleeve, box(cuffCenter[0], cuffCenter[1], 4.6, 1.6, 0, a2 - 90)), C.jacketS, { s: C.jacketE, sv: [2, -2], sil: false });
    };
    const drawHand = () => {
      // Upper/inner perpendicular so the thumb always sits anatomically on the inner/top edge
      const thumbDir = handAng + 90 * side;
      const finger = (lat, baseLen, tipLen, spreadDeg, r = 1.6) => {
        const b = polar(polar(hc, thumbDir, lat), handAng, baseLen);
        const t = polar(b, handAng + spreadDeg, tipLen);
        return cone(b, t, r, r * 0.92);
      };
      if (handMode === "wave") {
        // Open waving hand with distinct thumb and splayed pixel-art fingers
        const palm = box(hc[0], hc[1], 3.6, 3.1, 2.1, handAng - 90);
        const thumb = finger(3.5, -0.8, 4.9, 48 * side, 1.55);
        const f1 = finger(3.0, 1.5, 5.4, 18 * side, 1.48);
        const f2 = finger(0.0, 1.9, 6.2, 0, 1.48);
        const f3 = finger(-3.1, 1.3, 5.0, -20 * side, 1.48);
        part(union(palm, thumb, f1, f2, f3), C.skin, { s: C.skinS, sv: [2.2, -2.2] });
      } else if (handMode === "open") {
        // Expressive conversational hand: open palm with thumb and slightly splayed fingers
        const palm = box(hc[0], hc[1], 3.4, 3.0, 2.0, handAng - 90);
        const thumb = finger(3.3, -0.6, 4.7, 50 * side, 1.55);
        const f1 = finger(2.8, 1.4, 5.1, 16 * side, 1.48);
        const f2 = finger(0.0, 1.8, 5.8, 0, 1.48);
        const f3 = finger(-2.9, 1.2, 4.7, -18 * side, 1.48);
        part(union(palm, thumb, f1, f2, f3), C.skin, { s: C.skinS, sv: [2.2, -2.2] });
      } else {
        // Relaxed hanging hand: palm with inner thumb and subtle relaxed finger silhouette
        const innerDir = handAng - 90 * side; // inward toward thighs
        const palm = box(hc[0], hc[1], 3.2, 3.2, 2.0, handAng - 90);
        const thumbB = polar(polar(hc, innerDir, 2.5), handAng, -0.4);
        const thumbT = polar(thumbB, handAng - 24 * side, 3.4);
        const f1 = cone(polar(polar(hc, innerDir, 1.5), handAng, 1.8), polar(polar(hc, innerDir, 1.4), handAng, 4.9), 1.55, 1.45);
        const f2 = cone(polar(polar(hc, innerDir, -1.6), handAng, 1.6), polar(polar(hc, innerDir, -1.7), handAng, 4.4), 1.55, 1.45);
        part(union(palm, cone(thumbB, thumbT, 1.6, 1.45), f1, f2), C.skin, { s: C.skinS, sv: [side * 2.2, -2.2] });
      }
    };

    if (handMode === "rest") {
      drawHand();
      drawSleeve();
    } else {
      drawSleeve();
      drawHand();
    }
  };

  // Mirrored anatomical helper for front-facing gestures:
  //   abduct (deg): upper arm angle outward from ribs (0 = straight down, 15..26 = comfortably clear of torso)
  //   foreUp (deg): forearm angle outward-and-up from straight down (4 = relaxed hang, 90 = level outward, 110..125 = expressive open palm)
  const anatArm = (side, abduct, foreUp, foreScale, handMode, shLift = 0) => {
    const a1 = -90 + side * abduct;
    const a2 = -90 + side * foreUp;
    const handAng = a2 + side * (handMode === "open" ? 8 : 0);
    arm(side, a1, a2, handAng, handMode, foreScale, shLift);
  };

  if (talk) {
    // L = viewer's left (side -1, his right arm); R = viewer's right (side +1, his left arm facing the dig site)
    anatArm(-1, talk.la, talk.lf, talk.ls, talk.lm, talk.lsh ?? 0);
    anatArm(1, talk.ra, talk.rf, talk.rs, talk.rm, talk.rsh ?? 0);
  } else {
    // Standing: relaxed natural hang slightly away from hips
    anatArm(-1, 5, 2, 0.98, "rest", 0);
    const r1 = ease(raise), r2 = ease(Math.min(1, raise * 1.35)), wv = Math.sin(wave) * raise;
    const a1 = -85 + 106 * r1 - 5 * wv;                                     // upper arm: hanging → 21° above level
    const a2 = -90 + 174 * r2 + 22 * wv;                                    // forearm: down → up, then waving
    const fore = 0.98 - 0.38 * Math.sin(Math.PI * r2);                      // slight foreshortening mid-raise
    arm(1, a1, a2, a2 + 12 * Math.sin(wave - 1.1) * raise, raise > 0.45 ? "wave" : "rest", fore, 2.6 * raise);
  }
  return L;
}

// ---- rasterise: pixel centres, then edges and the outline ---------------------------------------
const hex = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
function render(pose) {
  const L = scene(pose), top = new Int16Array(FW * FH).fill(-1), col = Array(FW * FH).fill(null);
  for (let py = 0; py < FH; py++) for (let px = 0; px < FW; px++) {
    const x = (px + 0.5 - FX) * CM, y = (FY - py - 0.5) * CM, i = py * FW + px;
    L.forEach((l, n) => {
      if (l.d(x, y) >= 0) return;
      top[i] = n;
      col[i] = l.h && l.d(x + l.hv[0], y + l.hv[1]) > 0 ? l.h : l.s && l.d(x + l.sv[0], y + l.sv[1]) > 0 ? l.s : l.f;
    });
  }
  const at = (x, y) => (x < 0 || y < 0 || x >= FW || y >= FH ? -1 : top[y * FW + x]);
  const N4 = [[1, 0], [-1, 0], [0, 1], [0, -1]];
  const out = col.slice();
  for (let y = 0; y < FH; y++) for (let x = 0; x < FW; x++) {
    const i = y * FW + x, n = top[i];
    if (n < 0) { if (N4.some(([dx, dy]) => at(x + dx, y + dy) >= 0 && L[at(x + dx, y + dy)].sil)) out[i] = OUT; continue; }
    if (L[n].edge && N4.some(([dx, dy]) => { const m = at(x + dx, y + dy); return m >= 0 && m < n && L[m].d !== L[n].d; })) out[i] = L[n].edge;
  }
  return out;
}

// ---- the sheet, and the head's motion per frame -------------------------------------------------
const INTRO = 4, LOOP = 8, IDLE = 8;
// 10 clean, mirrored conversational keyframes driven non-repetitively by js/person.js:
//   0: relaxed neutral stance
//   1: right arm (viewer's right, facing dig site) mid-lift transition
//   2: right hand open explaining (left relaxed)
//   3: presenting toward the dig site (right open & extended, left softly poised)
//   4: left arm (viewer's left) mid-lift transition
//   5: left hand open explaining (right relaxed)
//   6: both arms mid-lift transition
//   7: both hands open explaining (warm framing gesture)
//   8: both hands slight upward emphasis beat
//   9: right hand upward emphasis beat
// Columns: [la, lf, ls, lm, lsh,   ra, rf, rs, rm, rsh,   headTilt]
const TALK_KEYFRAMES = [
  [  5,   2, 0.98, "rest", 0.0,    5,   2, 0.98, "rest", 0.0,   0.0 ], // 0: neutral
  [  5,   4, 0.96, "rest", 0.0,   12,  54, 0.82, "open", 0.3,   0.5 ], // 1: right mid-lift
  [  6,   8, 0.94, "rest", 0.0,   17, 108, 0.68, "open", 0.6,   1.2 ], // 2: right explaining
  [  6,   6, 0.96, "rest", 0.0,   24,  96, 0.86, "open", 0.9,   1.8 ], // 3: presenting toward dig site
  [ 12,  54, 0.82, "open", 0.3,    5,   4, 0.96, "rest", 0.0,  -0.5 ], // 4: left mid-lift
  [ 17, 108, 0.68, "open", 0.6,    6,   8, 0.94, "rest", 0.0,  -1.2 ], // 5: left explaining
  [  8,  34, 0.86, "open", 0.0,   10,  46, 0.84, "open", 0.0,   0.2 ], // 6: both low transition
  [ 10,  58, 0.78, "open", 0.0,   18,  86, 0.76, "open", 0.2,   0.8 ], // 7: grounded asymmetric framing (no shrug)
  [ 12,  72, 0.74, "open", 0.0,   14,  68, 0.76, "open", 0.0,  -0.4 ], // 8: calm waist-level emphasis beat
  [  6,   6, 0.96, "rest", 0.0,   21, 126, 0.74, "open", 0.9,   1.4 ], // 9: right emphasis beat
];
const ANIMS = {
  // standing: one body; the head breathes a little and sways
  stand: { ms: 380, bodies: [{}], head: Array.from({ length: IDLE }, (_, k) => { const p = (2 * Math.PI * k) / IDLE; return [0.25 * Math.sin(p), 0.5 - 0.5 * Math.cos(p), 1.6 * Math.sin(p)]; }) },
  // waving: the arm comes up over INTRO frames, then LOOP frames of waving; the head bobs along
  wave: {
    ms: 90, loop: INTRO,
    bodies: [...Array.from({ length: INTRO }, (_, k) => ({ raise: (k + 1) / (INTRO + 1) })), ...Array.from({ length: LOOP }, (_, k) => ({ raise: 1, wave: (2 * Math.PI * k) / LOOP }))],
    head: [
      ...Array.from({ length: INTRO }, (_, k) => { const t = ease((k + 1) / (INTRO + 1)); return [0.4 * t, 1.4 * t, -4 * t]; }),
      ...Array.from({ length: LOOP }, (_, k) => { const p = (2 * Math.PI * k) / LOOP; return [0.4 - 0.7 * Math.sin(p), 1.4 + 1.6 * Math.abs(Math.sin(p)), -4 - 5 * Math.sin(p)]; }),
    ],
  },
  // talking: 10 clean conversational keyframes sequenced organically by js/person.js
  talk: {
    ms: 200,
    bodies: TALK_KEYFRAMES.map(([la, lf, ls, lm, lsh, ra, rf, rs, rm, rsh]) => ({
      talk: { la, lf, ls, lm, lsh, ra, rf, rs, rm, rsh },
    })),
    head: TALK_KEYFRAMES.map(([, , , , lsh, , , , , rsh, tilt]) => [
      tilt * 0.12,
      (lsh + rsh) * 0.18,
      tilt,
    ]),
  },
};
const names = Object.keys(ANIMS), cols = Math.max(...names.map((n) => ANIMS[n].bodies.length));
const W = cols * FW, H = names.length * FH, rgba = Buffer.alloc(W * H * 4);
const r2 = (v) => Math.round(v * 100) / 100;
const layout = {
  frame: [FW, FH], feet: [FX, FY], cm: CM,
  head: { ...HEAD, neck: [r2(FX + NECK[0] / CM), r2(FY - NECK[1] / CM)] },
  anims: {},
};
names.forEach((name, row) => {
  const A = ANIMS[name];
  // head: [dx, dy, tilt] per frame: cm right, cm up, degrees clockwise
  layout.anims[name] = { row, frames: A.head.length, ms: A.ms, ...(A.loop != null ? { loop: A.loop } : {}), ...(A.bodies.length < A.head.length ? { bodies: A.bodies.length } : {}), head: A.head.map((h) => h.map(r2)) };
  A.bodies.forEach((pose, c) => {
    const g = render(pose);
    for (let y = 0; y < FH; y++) for (let x = 0; x < FW; x++) {
      const k = g[y * FW + x]; if (!k) continue;
      const o = ((row * FH + y) * W + c * FW + x) * 4, [r, gg, b] = hex(k);
      rgba[o] = r; rgba[o + 1] = gg; rgba[o + 2] = b; rgba[o + 3] = 255;
    }
  });
});
const here = path.dirname(new URL(import.meta.url).pathname.replace(/^\/(\w:)/, "$1"));
const dir = path.join(here, "../../assets");
fs.writeFileSync(path.join(dir, "person.png"), png(W, H, rgba));
fs.writeFileSync(path.join(dir, "person.json"), JSON.stringify(layout));
console.log(`person.png ${W}x${H}, ${fs.statSync(path.join(dir, "person.png")).size} bytes`);

// ---- previews: the body and the head composited as js/person.js does ----------------------------
if (process.argv[2]) {
  const pdir = process.argv[2];
  fs.mkdirSync(pdir, { recursive: true });
  // our own PNGs only (8-bit RGBA, filter 0 on every row, as tools/png.mjs writes them)
  const readPng = (f) => {
    const b = fs.readFileSync(f); let o = 8, w, h; const id = [];
    while (o < b.length) { const n = b.readUInt32BE(o), t = b.toString("latin1", o + 4, o + 8); if (t === "IHDR") { w = b.readUInt32BE(o + 8); h = b.readUInt32BE(o + 12); } if (t === "IDAT") id.push(b.subarray(o + 8, o + 8 + n)); o += 12 + n; }
    const raw = zlib.inflateSync(Buffer.concat(id)), px = Buffer.alloc(w * h * 4);
    for (let y = 0; y < h; y++) raw.copy(px, y * w * 4, y * (w * 4 + 1) + 1, (y + 1) * (w * 4 + 1));
    return { w, h, px };
  };
  const head = readPng(path.join(dir, "person-head.png"));
  const BG = [16, 21, 28];
  // one frame at k output px per body px, 3x3 supersampled; returns RGB on the background
  const frame = (name, f, k) => {
    const A = layout.anims[name], body = f % (A.bodies ?? A.frames), [hdx, hdy, tilt] = A.head[f];
    const w = Math.round(FW * k), h = Math.round(FH * k), o = Buffer.alloc(w * h * 4);
    const nx = layout.head.neck[0] + hdx / CM, ny = layout.head.neck[1] - hdy / CM, hs = HEAD.cm / CM;     // head px → body px
    const c = Math.cos(rad(-tilt)), s = Math.sin(rad(-tilt)), SS = 3;
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      let R = 0, G = 0, B = 0;
      for (let sy = 0; sy < SS; sy++) for (let sx = 0; sx < SS; sx++) {
        const bx = (x + (sx + 0.5) / SS) / k, by = (y + (sy + 0.5) / SS) / k;        // body px
        let col = BG.slice();
        const ix = Math.floor(bx), iy = Math.floor(by), i = ((A.row * FH + iy) * W + body * FW + ix) * 4;
        if (rgba[i + 3]) col = [rgba[i], rgba[i + 1], rgba[i + 2]];
        // the head: rotate about the neck point, then to photo px
        const dx = bx - nx, dy = by - ny, ux = (dx * c - dy * s) / hs + HEAD.anchor[0], uy = (dx * s + dy * c) / hs + HEAD.anchor[1];
        if (ux >= 0 && uy >= 0 && ux < head.w - 1 && uy < head.h - 1) {
          const x0 = Math.floor(ux), y0 = Math.floor(uy), fx = ux - x0, fy = uy - y0;
          const smp = (X, Y) => { const j = (Y * head.w + X) * 4, a = head.px[j + 3] / 255; return [head.px[j] * a, head.px[j + 1] * a, head.px[j + 2] * a, a]; };
          const p = [smp(x0, y0), smp(x0 + 1, y0), smp(x0, y0 + 1), smp(x0 + 1, y0 + 1)];
          const v = [0, 1, 2, 3].map((q) => p[0][q] * (1 - fx) * (1 - fy) + p[1][q] * fx * (1 - fy) + p[2][q] * (1 - fx) * fy + p[3][q] * fx * fy);
          col = col.map((cc, q) => v[q] + cc * (1 - v[3]));
        }
        R += col[0]; G += col[1]; B += col[2];
      }
      const j = (y * w + x) * 4; o[j] = R / SS / SS; o[j + 1] = G / SS / SS; o[j + 2] = B / SS / SS; o[j + 3] = 255;
    }
    return { w, h, o };
  };
  const sheet = (file, k, list) => {
    const fr = list.map(([n, f]) => frame(n, f, k)), gap = 4, per = 12;
    const fw = fr[0].w, fh = fr[0].h, cw = Math.min(per, fr.length) * (fw + gap) + gap, chh = Math.ceil(fr.length / per) * (fh + gap) + gap;
    const o = Buffer.alloc(cw * chh * 4);
    for (let i = 0; i < cw * chh; i++) { o[i * 4] = BG[0]; o[i * 4 + 1] = BG[1]; o[i * 4 + 2] = BG[2]; o[i * 4 + 3] = 255; }
    fr.forEach((f, n) => { const X = gap + (n % per) * (fw + gap), Y = gap + Math.floor(n / per) * (fh + gap); for (let y = 0; y < fh; y++) f.o.copy(o, ((Y + y) * cw + X) * 4, y * fw * 4, (y + 1) * fw * 4); });
    fs.writeFileSync(path.join(pdir, file), png(cw, chh, o));
  };
  const all = names.flatMap((n) => Array.from({ length: layout.anims[n].frames }, (_, f) => [n, f]));
  for (const ph of [60, 120]) sheet(`frames-${ph}.png`, ph / (180 / CM), all);
  sheet("large.png", 6, [["talk", 0], ["talk", 1], ["talk", 2], ["talk", 3], ["talk", 5], ["talk", 7], ["talk", 8], ["talk", 9]]);
  console.log(`previews in ${pdir}`);
}
