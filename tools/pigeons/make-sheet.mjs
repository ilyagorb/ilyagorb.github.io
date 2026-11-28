// Draws the pigeon sprite sheet (assets/pigeon.png) and its layout (assets/pigeon.json) from a
// small pose rig: each frame is a set of pose numbers (head position, beak angle, body tilt, tail,
// legs, wings), rasterised into palette keys and then outlined.
//
//   node tools/pigeons/make-sheet.mjs [outDir] [--preview file.png]
//
// outDir defaults to assets/. --preview also writes a 6x enlargement with a frame grid and the
// feet anchor marked (not used by the site).
//
// The PNG uses the "wild" (blue bar) colours. The page recolours it for the other plumages by
// swapping these exact colours, so draw every plumage part with them. If the PNG is ever edited by
// hand, stop running this script on it (or port the edit into the rig): it overwrites the sheet.
//
// Rig coordinates: the bird faces right, the hips pivot at (14, 15) and the feet stand at (15, 23),
// about 26 px from tail tip to beak. The sheet frame is that area plus a margin (OX, OY) on each
// side for spread wings, so the feet anchor is (15 + OX, 23 + OY) in every frame. Air frames keep
// the body at the standing height (give or take a pixel of bob), so the anchor stays fixed to it.

import fs from "node:fs";
import path from "node:path";
import { png, hex } from "../png.mjs";

const OX = 9, OY = 14;                          // margin around the old 32 x 24 rig area
const FW = 32 + OX + 9, FH = 24 + OY + 6;       // 50 x 44; feet at (24, 37)
export const FEET = [15 + OX, 23 + OY];
export const KEYS = {
  o: "#1d1f24", h: "#8f96a3", b: "#a1a8b4", s: "#7c8391", w: "#b4bbc6", x: "#23262c", p: "#5b616c",
  t: "#7f8693", y: "#26292f", g: "#4f9b80", v: "#8b62a8", e: "#f08a2c", c: "#eceae4", k: "#2d2a2c", l: "#d5616f",
};

// ---- the rig -------------------------------------------------------------------------------
const D = Math.PI / 180;
const BASE = { hx: 21.5, hy: 7.5, beak: 8, tilt: 0, tail: 0, puff: 0, fan: 0, lift: 0, loaf: 0, blink: false, legs: "stand", wing: "fold" };
// Layers, back to front. A layer listed in FRONT draws a dark contour onto the layers behind it
// where they touch, so a wing in front of the body (or the body in front of the far wing) reads.
// The near wing goes in front of the body but behind the neck and head, so a wing raised forward
// never hides the head.
const L = { far: 1, leg: 2, tail: 3, body: 4, fold: 5, near: 6, neck: 7, head: 8 };
const FRONT = { [L.near]: [L.far, L.leg, L.tail, L.body], [L.body]: [L.far], [L.tail]: [L.far], [L.neck]: [L.far, L.near], [L.head]: [L.far, L.near] };

// Wings are drawn in 3D and projected: the bird faces +x, y is up, z points at the viewer, and the
// camera looks from a little above (CAM), so a wing held out flat shows as a thin sliver.
// A wing pose is [armUp, armFwd, handUp, handFwd] in degrees: the elevation of the arm (shoulder to
// wrist) and of the hand (wrist to tip) above the horizontal, and how far each sweeps forward
// (+) or back (-) from pointing straight out sideways. handFwd -90 lays the hand back along the body.
const CAM = 12 * D, ARM = 6.5, SPAN = 18;       // wing length about 0.7 of the bird
const chordAt = (s) => s <= ARM ? 7 - 0.12 * s : 6.2 * Math.max(0.1, 1 - ((s - ARM) / (SPAN - ARM)) ** 2.2);
const unit = (up, fwd) => [Math.cos(up * D) * Math.sin(fwd * D), Math.sin(up * D), Math.cos(up * D) * Math.cos(fwd * D)];
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const norm = (a) => { const n = Math.hypot(...a); return a.map((c) => c / n); };

function draw(pose) {
  const P = { ...BASE, ...pose };
  const g = Array.from({ length: FH }, () => Array(FW).fill("."));
  const layer = Array.from({ length: FH }, () => Array(FW).fill(0));
  let cur = 0;                                   // the layer being drawn
  const set = (x, y, k) => {
    x = Math.round(x) + OX; y = Math.round(y) + OY;
    if (x >= 0 && y >= 0 && x < FW && y < FH) { g[y][x] = k; layer[y][x] = cur; }
  };
  const yo = -P.lift;                            // whole bird raised (+) or lowered (-)
  // body frame: pivot at the hips, rotated by tilt (positive: front down, tail up)
  const pivot = [14, 15 + yo], ct = Math.cos(P.tilt * D), st = Math.sin(P.tilt * D);
  const toBody = (x, y) => { const dx = x - pivot[0], dy = y - pivot[1]; return [dx * ct + dy * st, -dx * st + dy * ct]; };
  const fromBody = (u, v) => [pivot[0] + u * ct - v * st, pivot[1] + u * st + v * ct];
  // every pixel of the rig area (plus margin), with its centre in rig and body coordinates
  const each = (fn) => { for (let y = -OY; y < FH - OY; y++) for (let x = -OX; x < FW - OX; x++) fn(x, y, ...toBody(x + 0.5, y + 0.5)); };
  const inEll = (u, v, cx, cy, rx, ry, a = 0) => { const c = Math.cos(a * D), s = Math.sin(a * D), du = u - cx, dv = v - cy; const p = du * c + dv * s, q = -du * s + dv * c; return (p / rx) ** 2 + (q / ry) ** 2 <= 1; };
  const wingLocal = (u, v, cx, cy, a) => { const c = Math.cos(a * D), s = Math.sin(a * D), du = u - cx, dv = v - cy; return [du * c + dv * s, -du * s + dv * c]; };

  // A spread wing: sample its surface densely and splat each sample to a pixel.
  const shoulder = (far) => { const [x, y] = fromBody(far ? 2.6 : 2.2, -3.4); return [x + 0.5 + (far ? 0.6 : 0), y - (far ? 2.4 * Math.sin(CAM) : 0)]; };
  function wing(spec, far) {
    if (!spec) return;
    const [aUp, aFwd, hUp, hFwd] = spec, flip = (v) => far ? [v[0], v[1], -v[2]] : v;
    const d1 = flip(unit(aUp, aFwd)), d2 = flip(unit(hUp, hFwd)), [sx, sy] = shoulder(far);
    // the chord runs backwards from the leading edge, square to the span
    const chord = (d) => { const b = [-1, 0, 0], k = b[0] * d[0] + b[1] * d[1] + b[2] * d[2]; return norm([b[0] - k * d[0], b[1] - k * d[1], b[2] - k * d[2]]); };
    const view = [0, Math.sin(CAM), Math.cos(CAM)];
    const top = (d, c) => { const n = cross(c, d), s = far ? -1 : 1; return s * (n[0] * view[0] + n[1] * view[1] + n[2] * view[2]) > 0; };
    const c1 = chord(d1), c2 = chord(d2), top1 = top(d1, c1), top2 = top(d2, c2);
    const proj = (p) => [sx + p[0], sy - p[1] * Math.cos(CAM) + p[2] * Math.sin(CAM)];
    const best = new Map();
    for (let s = 0; s <= SPAN; s += 0.2) {
      const hand = s > ARM, d = hand ? d2 : d1, c = hand ? c2 : c1, w = chordAt(s);
      const base = hand ? d1.map((v, i) => v * ARM + d2[i] * (s - ARM)) : d1.map((v) => v * s);
      // pigeons have a pointed hand: the leading edge sweeps back towards the tip
      const t = hand ? (s - ARM) / (SPAN - ARM) : 0, le = hand ? 1.6 * t * t : 0;
      for (let q = le; q <= le + w; q += 0.2) {
        const p = base.map((v, i) => v + c[i] * q), [X, Y] = proj(p);
        const r = (q - le) / w, side = hand ? top2 : top1;
        let k;
        if (far) k = hand && t > 0.82 ? "x" : "p";
        else if (!hand) k = side ? (r < 0.34 ? "w" : r < 0.5 ? "x" : r < 0.6 ? "w" : r < 0.75 ? "x" : "p") : (r < 0.75 ? "w" : "b");
        else k = t > 0.84 ? "x" : r < (side ? 0.36 : 0.6) - 0.4 * t ? "w" : "p";
        const px = Math.floor(X), py = Math.floor(Y), key = px + "," + py, z = p[2];
        // where the wing overlaps itself the part nearer the eye wins; otherwise the sample
        // nearest the pixel centre gives the colour
        const e = Math.hypot(X - px - 0.5, Y - py - 0.5), prev = best.get(key);
        if (!prev || z > prev.z + 0.6 || (Math.abs(z - prev.z) <= 0.6 && e < prev.e)) best.set(key, { x: px, y: py, k, z, e });
      }
    }
    for (const { x, y, k } of best.values()) set(x, y, k);
  }

  // far wing, behind everything
  cur = L.far; if (Array.isArray(P.wing)) wing(P.wing, true);
  // legs: each foot is [x, y, toes, top]; toes "flat" (on a perch), "hang" (dangling) or "lift"
  // (mid-step, toes curled under); top is where the leg leaves the belly, along the body (default:
  // back leg -1, front leg 2). Drawn as a 1 px line, one pixel per step.
  cur = L.leg;
  const legs = P.legs === "tuck" ? [] : P.legs === "stand" ? [[13, 23, "flat"], [16, 23, "flat"]] : P.legs;
  legs.forEach(([fx, fy, toes, top], i) => {
    const [tx, ty] = fromBody(top ?? (i ? 2 : -1), 4.2).map(Math.round), ex = Math.round(fx), ey = Math.round(fy);
    const n = Math.max(1, Math.abs(ex - tx), Math.abs(ey - ty));
    for (let j = 0; j <= n; j++) set(tx + ((ex - tx) * j) / n, ty + ((ey - ty) * j) / n, "l");
    if (toes === "flat") set(ex + 1, ey, "l");
    else if (toes === "lift") set(ex - 1, ey, "l");
    else if (toes === "hang") set(ex + 1, ey + 1, "l");
  });
  // tail: a wedge behind the hips, lifted by `tail` and widened towards the tip by `fan`
  cur = L.tail;
  each((x, y, u, v) => {
    if (P.loaf && y > 22) return;
    if (P.tail < -2 && y > 23) return;
    const lift = P.tail, len = (P.loaf ? 7.4 : 8.5) + P.fan * 0.4, half = 1.6 + P.fan * (u < -6 ? (-6 - u) * 0.25 : 0);
    if (u < -5 && u > -5 - len && Math.abs(v - (-0.5 - lift * ((-5 - u) / 8.5))) < half + 0.2 * (-5 - u) / 8.5 * 2) set(x, y, u < -3.6 - len ? "y" : "t");
  });
  // body: an egg, a little fuller at the breast, lighter above, shaded belly; flattened on bottom when loafing
  cur = L.body;
  each((x, y, u, v) => {
    if (P.loaf) {
      if (y > 22) return;
      if (inEll(u, v, 0.8, 0.2, 8.8, u > 0 ? 5.7 : 5.1)) set(x, y, v > 1.4 || y === 22 ? "s" : "b");
    } else if (inEll(u, v, 0, 0, 8.2, u > 0 ? 5 : 4.7)) {
      set(x, y, v > 1.6 ? "s" : "b");
    }
  });
  // folded wing over the back, with two black bars and dark primaries running onto the tail
  cur = L.fold;
  if (P.wing === "fold") each((x, y, u, v) => {
    if (P.loaf && y > 21) return;
    if (!inEll(u, v, -1.6, -1.2, 7.2, P.loaf ? 3.4 : 3.1, 6)) return;
    const [p, q] = wingLocal(u, v, -1.6, -1.2, 6);
    const bar = p - 0.9 * q;                      // the bars slope back and down across the wing
    set(x, y, p < -4.4 ? "p" : (Math.abs(bar - 1.2) < 0.6 || Math.abs(bar + 1.4) < 0.6) && q > -0.8 ? "x" : "w");
  });
  // the near wing, in front of the body
  cur = L.near; if (Array.isArray(P.wing)) wing(P.wing, false);
  // neck: a thick stroke from the shoulders to the head, iridescent, wider at the throat/chest when puffed
  cur = L.neck;
  const [nx, ny] = fromBody(5.6, -2.6);
  const hx = P.hx, hy = P.hy + yo;
  each((x, y) => {
    const px = x + 0.5, py = y + 0.5, vx = hx - nx, vy = hy - ny, Ln = vx * vx + vy * vy;
    const t = Math.max(0, Math.min(1, ((px - nx) * vx + (py - ny) * vy) / Ln));
    const d = Math.hypot(px - (nx + vx * t), py - (ny + vy * t));
    const r = 2.7 + P.puff * 0.85 * Math.max(0, 1 - t * 0.85);
    // green high on the neck, violet at its base, a dithered seam between
    const k = t > 0.42 ? "g" : t < 0.26 ? "v" : (x + y) % 2 ? "g" : "v";
    if (d < r + 0.15 * (1 - t) * 3 && t > 0.05) set(x, y, k);
  });
  // head, eye, cere and beak
  cur = L.head;
  each((x, y) => { if (Math.hypot(x + 0.5 - hx, y + 0.5 - hy) < 2.75) set(x, y, "h"); });
  const bx = Math.cos(P.beak * D), by = Math.sin(P.beak * D);
  set(hx + 0.6 - by * 1.1 + bx * 0.4, hy - 0.9 + bx * 0.2 + by * 0.6, P.blink ? "p" : "e");
  set(hx + bx * 2.6, hy + by * 2.6 - 0.4, "c");
  set(hx + bx * 3.6, hy + by * 3.6 - 0.2, "k");
  set(hx + bx * 4.5, hy + by * 4.5, "k");

  // contours: a layer in front darkens the pixels of the layers behind it where they touch, except
  // right at the near wing's root, where the wing grows out of the body
  const out = g.map((row) => row.slice());
  const [rx, ry] = shoulder(false).map((c, i) => c + (i ? OY : OX));
  const N4 = [[1, 0], [-1, 0], [0, 1], [0, -1]];
  for (let y = 0; y < FH; y++) for (let x = 0; x < FW; x++) {
    const me = layer[y][x];
    if (g[y][x] === "." || g[y][x] === "l" && me !== L.leg) continue;
    const hit = N4.some(([dx, dy]) => { const f = layer[y + dy]?.[x + dx]; return f && f !== me && FRONT[f]?.includes(me); });
    if (!hit) continue;
    const nearRoot = Math.hypot(x + 0.5 - rx, y + 0.5 - ry) < 2.6;
    const fromNear = N4.some(([dx, dy]) => layer[y + dy]?.[x + dx] === L.near);
    if (me === L.leg) continue;                   // legs stay pink
    if (!(fromNear && nearRoot)) out[y][x] = "o";
  }
  // outline: every empty pixel touching the bird (not the legs or beak) becomes outline
  for (let y = 0; y < FH; y++) for (let x = 0; x < FW; x++) {
    if (g[y][x] !== ".") continue;
    const n = N4.some(([dx, dy]) => { const c = g[y + dy]?.[x + dx]; return c && c !== "." && c !== "l" && c !== "k"; });
    if (n) out[y][x] = "o";
  }
  return out;
}

// ---- the animations ------------------------------------------------------------------------
// Wing poses for flight (see `unit` above): [armUp, armFwd, handUp, handFwd].
const W = {
  half: [36, -52, 24, -84],                      // lifted off the back, still mostly folded
  open: [62, -40, 55, -75],                      // opening upwards
  top: [82, -10, 85, -26],                       // top of the upstroke, the wings nearly clap
  down1: [44, 10, 40, 14],                       // early downstroke
  down2: [-8, 18, -14, 24],                      // wings out flat: seen nearly edge-on
  down3: [-34, 34, -42, 52],                     // late downstroke, swept down and forward
  bottom: [-52, 36, -58, 62],                    // bottom of the stroke
  flex: [-22, -8, -30, -96],                     // recovery: wrist flexed, hand folded back
  up1: [28, -24, 8, -102],                       // upstroke, hand still trailing
  up2: [70, -18, 60, -56],                       // late upstroke, hand unfolding
  glide1: [40, -24, 32, -36],                    // shallow V
  glide2: [36, -24, 26, -34],
  flare1: [52, 26, 44, 40],                      // landing: raised, spread forward
  flare2: [-30, 48, -42, 66],                    // braking stroke, forward and down
  settle: [66, -14, 60, -46],                    // raised over the back after touchdown
};
const AIR = { legs: "tuck", tilt: -4, hx: 23.6, hy: 9.6, beak: 6, fan: 0.6 };
const fly = (wing, lift) => ({ ...AIR, wing, lift });

// Pigeons walk with the head thrust forward, then held still in space while the body catches up
// (so, relative to the body, it slides back). The planted foot slides back 1.5 px a frame as the
// body moves; the other swings forward, lifted. Both legs leave the belly near the hips, leaning
// towards their foot, so they scissor rather than cross.
const foot = (x, up) => [x, up ? 22 : 23, up ? "lift" : "flat", 0.5 + (x - 14.5) * 0.4];
const step = (hx, a, aUp, b, bUp) => ({ hx, legs: [foot(a, aUp), foot(b, bUp)] });
export const ANIMS = {
  stand: { ms: 400, frames: [{}, { hy: 7.2, hx: 21.3 }] },
  look: { ms: 260, frames: [{ beak: -12, hy: 7 }, { beak: -12, hy: 7 }, { beak: 20 }, {}] },
  walk: { ms: 90, frames: [
    step(21.2, 15.5, 0, 13.5, 1), step(24.2, 14, 0, 16.5, 1), step(22.7, 12.5, 0, 17, 0),
    step(21.2, 13.5, 1, 15.5, 0), step(24.2, 16.5, 1, 14, 0), step(22.7, 17, 0, 12.5, 0),
  ] },
  peck: { ms: 90, frames: [{ tilt: 8, hx: 23, hy: 11, beak: 40 }, { tilt: 18, hx: 24.5, hy: 16, beak: 75 }, { tilt: 24, hx: 25, hy: 19.5, beak: 88 }, { tilt: 18, hx: 24.5, hy: 16, beak: 75 }] },
  // preening: head tucked back into the shoulder/wing feathers with small nibbling motions
  preen: { ms: 135, frames: [
    { puff: 0.7, tilt: 4, hx: 19.2, hy: 8.6, beak: 48 },
    { puff: 1.0, tilt: 7, hx: 16.4, hy: 10.6, beak: 136 },
    { puff: 1.1, tilt: 8, hx: 15.6, hy: 11.4, beak: 148 },
    { puff: 1.0, tilt: 7, hx: 16.8, hy: 10.4, beak: 132 },
    { puff: 1.1, tilt: 8, hx: 15.8, hy: 11.2, beak: 145 },
    { puff: 0.7, tilt: 3, hx: 19.4, hy: 8.4, beak: 40 },
  ] },
  // dominance bow: assertive upright posture, puffed iridescent neck/chest, crisp head bob, tail level/slightly raised
  bow: { ms: 125, frames: [
    { puff: 1.8, lift: 1.2, tilt: -5, hx: 20.8, hy: 5.8, beak: -4, tail: 0.6, fan: 0.6, legs: [[13, 23, "flat"], [16, 23, "flat"]] },
    { puff: 2.4, lift: 0.8, tilt: 1, hx: 22.2, hy: 8.8, beak: 28, tail: 0.9, fan: 0.8, legs: [[13, 23, "flat"], [16, 23, "flat"]] },
    { puff: 2.6, lift: 0.4, tilt: 4, hx: 22.8, hy: 10.6, beak: 44, tail: 1.1, fan: 0.9, legs: [[13, 23, "flat"], [16, 23, "flat"]] },
    { puff: 2.5, lift: 0.6, tilt: 3, hx: 22.6, hy: 9.8, beak: 36, tail: 1.0, fan: 0.8, legs: [[13, 23, "flat"], [16, 23, "flat"]] },
    { puff: 2.2, lift: 1.3, tilt: -6, hx: 20.6, hy: 5.6, beak: -6, tail: 0.5, fan: 0.7, legs: [[13, 23, "flat"], [16, 23, "flat"]] },
    { puff: 1.4, lift: 0.6, tilt: -2, hx: 21.1, hy: 6.6, beak: 2, tail: 0.3, fan: 0.4, legs: [[13, 23, "flat"], [16, 23, "flat"]] },
  ] },
  // classic courting & boss strut: puffed iridescent throat, head dipped low/nodding, tail fanned and dragged low on the ground
  strut: { ms: 108, frames: [
    { puff: 1.9, lift: -0.2, tilt: -3, hx: 22.4, hy: 10.6, beak: 42, tail: -3.6, fan: 2.5, legs: [foot(15.5, 0), foot(13.5, 1)] },
    { puff: 2.1, lift: -0.4, tilt: -2, hx: 23.6, hy: 12.0, beak: 56, tail: -4.0, fan: 2.7, legs: [foot(14.2, 0), foot(16.2, 1)] },
    { puff: 2.1, lift: -0.3, tilt: -1, hx: 23.2, hy: 12.2, beak: 60, tail: -4.2, fan: 2.8, legs: [foot(13.0, 0), foot(16.8, 0)] },
    { puff: 1.9, lift: -0.1, tilt: -4, hx: 22.2, hy: 10.4, beak: 40, tail: -3.6, fan: 2.5, legs: [foot(13.5, 1), foot(15.5, 0)] },
    { puff: 2.1, lift: -0.4, tilt: -2, hx: 23.6, hy: 11.8, beak: 54, tail: -4.0, fan: 2.7, legs: [foot(16.2, 1), foot(14.2, 0)] },
    { puff: 2.0, lift: -0.3, tilt: -2, hx: 22.9, hy: 11.2, beak: 48, tail: -3.8, fan: 2.6, legs: [foot(16.8, 0), foot(13.0, 0)] },
  ] },
  // a quick horizontal peck at a neighbour: draw back tense, lunge forward with a wing flick, recoil
  jab: { ms: 70, frames: [
    { puff: 0.8, tilt: 4, hx: 20.5, hy: 8.2, beak: 10, tail: 0.4, legs: [[13, 23, "flat"], [16, 23, "flat"]] },
    { puff: 0.5, tilt: 11, hx: 25.2, hy: 9.5, beak: 15, tail: 1.1, fan: 0.7, wing: W.half, legs: [[12.5, 23, "flat"], [17.5, 22, "lift", 2.2]] },
    { puff: 0.3, tilt: 12, hx: 26.2, hy: 9.8, beak: 16, tail: 1.4, fan: 0.9, wing: W.half, legs: [[12.5, 23, "flat"], [18, 23, "flat", 2.2]] },
    { puff: 0.7, tilt: 3, hx: 22.2, hy: 8.0, beak: 10, tail: 0.3, legs: [[13, 23, "flat"], [16.5, 23, "flat"]] },
  ] },
  takeoff: { ms: 60, frames: [
    { lift: -2, tilt: 6, hx: 22.6, hy: 9.6, beak: 14, wing: W.half, legs: [[13, 23, "flat"], [16, 23, "flat"]] },
    { lift: 1, tilt: -12, hx: 22.4, hy: 7.4, wing: W.open, fan: 0.5, legs: [[12.5, 23, "flat"], [15, 23, "flat"]] },
    { lift: 1, tilt: -10, hx: 23, hy: 8.2, wing: W.top, fan: 0.8, legs: [[11, 22.5, "hang"], [13.5, 23, "hang"]] },
    { lift: 0, tilt: -6, hx: 23.4, hy: 9.2, wing: W.down3, fan: 0.8, legs: [[10, 21.5, "hang"], [12, 22, "hang"]] },
    { ...AIR, lift: 1, wing: W.bottom, legs: [[10.5, 20.5, "hang"], [12, 20.5, "hang"]] },
  ] },
  fly: { ms: 40, frames: [
    fly(W.flex, 0), fly(W.up1, 0), fly(W.up2, 0), fly(W.top, 0), fly(W.down1, 0), fly(W.down2, 1), fly(W.down3, 1), fly(W.bottom, 1),
  ] },
  glide: { ms: 180, frames: [{ ...AIR, tilt: 2, hy: 10.2, fan: 1, wing: W.glide1 }, { ...AIR, tilt: 2, hy: 10.2, fan: 1, wing: W.glide2 }] },
  land: { ms: 65, frames: [
    { tilt: -18, lift: 1, hx: 22.6, hy: 8.2, beak: 14, wing: W.flare1, tail: -2.5, fan: 2, legs: [[17.5, 21.5, "hang"], [19.5, 21.5, "hang"]] },
    { tilt: -24, lift: 1, hx: 22, hy: 7.4, beak: 16, wing: W.flare2, tail: -3, fan: 2.2, legs: [[16.5, 22.5, "flat"], [18.5, 22.5, "flat"]] },
    { tilt: -8, lift: -1, hx: 22.2, hy: 8.4, beak: 12, wing: W.settle, tail: -1.5, fan: 1.5, legs: [[13.5, 23, "flat"], [16.5, 23, "flat"]] },
    { tilt: -3, lift: -1, hx: 21.8, hy: 8, beak: 10, wing: W.half, tail: -0.5, fan: 0.8 },
    { tilt: -1, hx: 21.6, hy: 7.6, fan: 0.3 },
    {},
  ] },
  // loafing: settled flat on the belly with legs tucked away, puffed rounder, head nestled low
  loaf: { ms: 340, frames: [
    { loaf: 1, legs: "tuck", lift: -3.3, tilt: 2, puff: 0.35, hx: 20.9, hy: 9.0, beak: 10, tail: -0.6 },
    { loaf: 1, legs: "tuck", lift: -3.5, tilt: 3, puff: 0.4,  hx: 20.7, hy: 9.3, beak: 12, tail: -0.7 },
    { loaf: 1, legs: "tuck", lift: -3.6, tilt: 3, puff: 0.4,  hx: 20.5, hy: 9.5, beak: 14, tail: -0.7, blink: true },
    { loaf: 1, legs: "tuck", lift: -3.6, tilt: 3, puff: 0.4,  hx: 20.5, hy: 9.5, beak: 14, tail: -0.7, blink: true },
    { loaf: 1, legs: "tuck", lift: -3.4, tilt: 2, puff: 0.35, hx: 20.8, hy: 9.2, beak: 11, tail: -0.6 },
    { loaf: 1, legs: "tuck", lift: -3.3, tilt: 2, puff: 0.35, hx: 20.9, hy: 9.0, beak: 10, tail: -0.6 },
  ] },
};

// ---- write ---------------------------------------------------------------------------------
const args = process.argv.slice(2), pv = args.indexOf("--preview");
const preview = pv >= 0 ? args.splice(pv, 2)[1] : null;
const here = path.dirname(new URL(import.meta.url).pathname.replace(/^\/(\w:)/, "$1"));
const dir = args[0] ?? path.join(here, "../../assets");
const names = Object.keys(ANIMS);
const cols = Math.max(...names.map((n) => ANIMS[n].frames.length));
const SW = cols * FW, SH = names.length * FH;
const rgba = Buffer.alloc(SW * SH * 4);
const layout = { frame: [FW, FH], feet: FEET, keys: KEYS, anims: {} };
names.forEach((name, row) => {
  const a = ANIMS[name];
  layout.anims[name] = { row, frames: a.frames.length, ms: a.ms };
  a.frames.forEach((pose, col) => {
    const g = draw(pose);
    for (let y = 0; y < FH; y++) for (let x = 0; x < FW; x++) {
      const k = g[y][x]; if (k === ".") continue;
      const o = ((row * FH + y) * SW + col * FW + x) * 4; const [r, gg, b] = hex(KEYS[k]);
      rgba[o] = r; rgba[o + 1] = gg; rgba[o + 2] = b; rgba[o + 3] = 255;
    }
  });
});
fs.mkdirSync(dir, { recursive: true });
fs.writeFileSync(path.join(dir, "pigeon.png"), png(SW, SH, rgba));
fs.writeFileSync(path.join(dir, "pigeon.json"), JSON.stringify(layout, null, 1));
if (preview) {
  const s = 6, big = Buffer.alloc(SW * s * SH * s * 4);
  for (let y = 0; y < SH * s; y++) for (let x = 0; x < SW * s; x++) {
    const px = x / s | 0, py = y / s | 0, i = (py * SW + px) * 4, o = (y * SW * s + x) * 4;
    const fx = px % FW, fy = py % FH;
    let bg = fx === 0 || fy === 0 ? [70, 70, 84] : [160, 178, 196];   // light, so the dark outline shows
    if (fx === FEET[0] && fy === FEET[1] + 1) bg = [200, 60, 60];       // a mark just under the anchor
    if (rgba[i + 3]) rgba.copy(big, o, i, i + 4); else { big[o] = bg[0]; big[o + 1] = bg[1]; big[o + 2] = bg[2]; big[o + 3] = 255; }
  }
  fs.writeFileSync(preview, png(SW * s, SH * s, big));
}
console.log(`pigeon.png ${SW}x${SH}, frame ${FW}x${FH}, feet ${FEET}, ${names.length} animations`);
