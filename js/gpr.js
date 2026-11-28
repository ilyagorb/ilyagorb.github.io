// The GPR cart on the dig site. It stands on a survey line across the road; dragging it scans the
// ground, and a translucent radargram plunges straight down under the line inside MapLibre's 3D
// scene (below the surface KLIC cables, polygon and fences, above the asphalt). The radargram is
// synthesised (after GPRo's scan band) from where the utilities actually are, not where KLIC draws
// them, so the amber hyperbolas sit beneath their true underground positions.

import * as maplibregl from "../vendor/maplibre/maplibre-gl.mjs";
import { AMBER, CART_VIEW, cart } from "./gpro-art.js";
import { UTILS, TRANSECT, at, crossAt, crossingAt } from "./dig.js";
import { camera } from "./billboard.js";

const DEPTH = 2.4;                     // metres shown under the street
const EXAGGERATE = 2.2;                // vertical scale of the curtain, as radargrams are usually shown
const HZ = DEPTH * EXAGGERATE;         // 3D world metres downward (z = 0 to -HZ)
const NX = 260, NT = 120;              // radargram texture: traces × samples
const NSEG = 32;                       // 3D curtain subdivisions along the transect
const RISE_MS = 160, HOLD_MS = 1600, FADE_MS = 3200, REVEAL_M = 0.35;
const P = 7, SIG = 5;                  // pulse period and envelope, in samples
const clamp = (x, lo, hi) => Math.min(hi, Math.max(lo, x));
const smooth = (x) => x * x * (3 - 2 * x);
const hexRgb = (h) => [parseInt(h.slice(1, 3), 16) / 255, parseInt(h.slice(3, 5), 16) / 255, parseInt(h.slice(5, 7), 16) / 255];
const AMBER_RGB = hexRgb(AMBER);

// GPRo's colour scale: deep subsurface slate-umbra troughs, warm soil at zero, amber-gold peaks.
const LUT = (() => {
  const stops = [[-1, [4, 5, 7]], [-0.35, [14, 13, 12]], [0, [28, 26, 23]], [0.35, [132, 90, 38]], [0.7, [238, 166, 58]], [1, [255, 220, 150]]];
  const lut = new Uint8ClampedArray(256 * 3);
  for (let i = 0; i < 256; i++) {
    const v = i / 127.5 - 1; let s = 0;
    while (s < stops.length - 2 && v > stops[s + 1][0]) s++;
    const [v0, c0] = stops[s], [v1, c1] = stops[s + 1], f = clamp((v - v0) / (v1 - v0), 0, 1);
    for (let c = 0; c < 3; c++) lut[i * 3 + c] = c0[c] + f * (c1[c] - c0[c]);
  }
  return lut;
})();

// Pixels per metre across the line of sight at a point on the ground, for sizing the upright cart.
function ppmAcross(map, lngLat) {
  const b = (map.getBearing() * Math.PI) / 180, c = maplibregl.MercatorCoordinate.fromLngLat(lngLat);
  const h = 0.5 * c.meterInMercatorCoordinateUnits(), dx = Math.cos(b) * h, dy = Math.sin(b) * h;
  const p = map.project(new maplibregl.MercatorCoordinate(c.x - dx, c.y - dy).toLngLat());
  const q = map.project(new maplibregl.MercatorCoordinate(c.x + dx, c.y + dy).toLngLat());
  return Math.hypot(q.x - p.x, q.y - p.y);
}

function hash(i, j) {
  let h = (Math.imul(i, 374761393) + Math.imul(j, 668265263)) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296 - 0.5;
}

// The radargram, depth-converted: row j is depth j/NT·DEPTH. Quiet background stays translucent so
// the street surface subtly shows through; soil horizons and utility hyperbolas rise in alpha.
function synthesise(o0, o1) {
  const img = new ImageData(NX, NT), col = new Float32Array(NT);
  const add = (z, a) => {
    const t = (z / DEPTH) * NT;
    for (let j = Math.max(0, Math.floor(t - 2.5 * SIG)); j <= Math.min(NT - 1, Math.ceil(t + 2.5 * SIG)); j++) {
      const tau = j + 0.5 - t;
      col[j] += a * Math.cos((2 * Math.PI * tau) / P) * Math.exp(-((tau / SIG) ** 2));
    }
  };
  for (let i = 0; i < NX; i++) {
    const x = o0 + ((i + 0.5) / NX) * (o1 - o0);
    col.fill(0);
    add(0.03, 1);                                                   // surface direct wave
    add(0.28 + 0.02 * Math.sin(x * 1.7), 0.35);                     // base of the asphalt
    add(1.15 + 0.12 * Math.sin(x * 0.6 + 1), 0.18);                 // sand on clay
    for (const u of UTILS) {
      // where it passes under the line; a cable crossing at a slant draws a wider hyperbola
      const hit = crossingAt(u, TRANSECT.s, "act");
      if (!hit || hit.o < o0 - 1.5 || hit.o > o1 + 1.5) continue;
      const r = Math.hypot((x - hit.o) * 1.15 * hit.slant, u.depth) - u.r;
      if (r < DEPTH + 0.2) add(r, (u.key === "riool" ? 1.1 : 0.85) * (u.depth / (r + u.r)) ** 3);
    }
    for (let j = 0; j < NT; j++) {
      const v = 0.4 * hash(i, j) + 0.2 * (hash(i, j - 1) + hash(i, j + 1)) + 0.1 * (hash(i - 1, j) + hash(i + 1, j));
      const sig = (col[j] + (0.22 + 0.45 * (j / NT)) * v) * (1 + (j / NT) * 0.8);
      const li = clamp(((sig + 1) * 127.5) | 0, 0, 255) * 3, o = (j * NX + i) * 4;
      img.data[o] = LUT[li]; img.data[o + 1] = LUT[li + 1]; img.data[o + 2] = LUT[li + 2];
      const pos = clamp(sig, 0, 1), neg = clamp(-sig, 0, 1);
      img.data[o + 3] = Math.round(clamp(0.18 + 0.70 * Math.pow(pos, 0.68) + 0.24 * Math.pow(neg, 0.9), 0, 0.92) * 255);
    }
  }
  return img;
}

const VS = `#version 300 es
in vec4 a_pos; in vec2 a_uv; in vec4 a_col; in vec2 a_meta;
out vec2 v_uv; out vec4 v_col; out vec2 v_meta;
void main() { gl_Position = a_pos; v_uv = a_uv; v_col = a_col; v_meta = a_meta; }`;

// Mode 0: translucent 3D underground radargram curtain with z=0 kerf lip, asphalt undercut shadow,
// and soft bottom fade.
// Mode 1: crisp anti-aliased 3D screen-width solid strokes (outer depth frame when fully lit).
const FS = `#version 300 es
precision highp float;
uniform sampler2D u_rad;
uniform sampler2D u_lit;
uniform float u_full;
uniform float u_scale;
in vec2 v_uv; in vec4 v_col; in vec2 v_meta;
out vec4 o;
void main() {
  if (v_meta.x < 0.5) {
    float level = max(texture(u_lit, vec2(v_uv.x, 0.5)).r, u_full);
    if (level < 0.008) discard;
    vec4 rad = texture(u_rad, v_uv);
    vec3 col = rad.rgb;
    float alpha = rad.a;

    // Dark subsurface kerf undercut right below the road surface (0 to ~0.32 m depth) so it tucks under the street
    float rim = exp(-v_uv.y / 0.055);
    col *= mix(1.0, 0.18, rim);
    alpha = max(alpha, 0.62 * rim);

    // Crisp bright amber scan-line lip right at the street surface (z = 0)
    float dv = max(fwidth(v_uv.y), 1e-4);
    float lip = 1.0 - smoothstep(dv * 0.85, dv * 2.2, v_uv.y);
    col = mix(col, vec3(0.965, 0.651, 0.208), lip);
    alpha = mix(alpha, 0.90, lip);

    // Soft fade in the bottom 12% so there is no hard rectangle edge underground
    float bot = 1.0 - smoothstep(0.88, 1.0, v_uv.y);
    alpha *= bot * level * u_scale;
    o = vec4(col * alpha, alpha);
  } else {
    float edge = 1.0 - smoothstep(0.45, 1.0, abs(v_uv.y));
    float a = v_col.a * edge;
    o = vec4(v_col.rgb * a, a);
  }
}`;
const STRIDE = 12;                     // a_pos(4) + a_uv(2) + a_col(4) + a_meta(2)

export function createGpr(api, overlay, reduce) {
  const { map } = api;
  if (overlay) overlay.getContext("2d")?.clearRect(0, 0, overlay.width, overlay.height);

  const [c0, c1] = crossAt(TRANSECT.s);
  const o0 = c0 + 0.4, o1 = c1 - 0.4;                                  // the scanned stretch
  const stopO = o0 + (o1 - o0) * 0.7;                                  // where the initial roll stops
  const rollDist = (stopO - (o0 + 0.6)) / 3;                           // short intro roll distance
  const radImg = synthesise(o0, o1);
  const heat = new Float32Array(NX), lit = new Float32Array(NX), litBytes = new Uint8Array(NX * 4);
  let cartO = Math.min(o1 - 0.35, stopO + rollDist), prevO = cartO, target = null, raf = 0, last = 0;
  let full = 0, fullGoal = 0, dim = 1, dimGoal = 1, glow = false, touched = false, visible = true, litDirty = true;
  let lastMvp = null;

  // The cart: GPRo's drawing, standing upright on the line, sized to about a metre.
  const el = document.createElement("div");
  el.className = "gpr-cart";
  el.innerHTML = `<svg viewBox="${CART_VIEW.x} 250 ${CART_VIEW.w} 231" fill="${AMBER}">${cart(true)}</svg><span class="gpr-hint mono">drag me</span>`;
  const marker = new maplibregl.Marker({ element: el, anchor: "bottom", pitchAlignment: "viewport", rotationAlignment: "viewport" }).setLngLat(at(TRANSECT.s, cartO)).addTo(map);
  const svg = el.querySelector("svg");

  const col = (o) => clamp(Math.floor(((o - o0) / (o1 - o0)) * NX), 0, NX - 1);
  const sweep = (a, b) => {
    const lo = Math.min(a, b), hi = Math.max(a, b), top = 1 + HOLD_MS / FADE_MS;
    for (let i = col(lo - 3 * REVEAL_M); i <= col(hi + 3 * REVEAL_M); i++) {
      const x = o0 + ((i + 0.5) / NX) * (o1 - o0), d = x < lo ? lo - x : x > hi ? x - hi : 0;
      heat[i] = Math.max(heat[i], top * Math.exp(-((d / REVEAL_M) ** 2)));
    }
  };

  function placeCart() {
    if (!visible) return;
    const here = at(TRANSECT.s, cartO);
    svg.style.width = `${clamp(ppmAcross(map, here) * 1.25, 12, 260)}px`;
    marker.setLngLat(here);
  }
  placeCart();

  // ---- WebGL2 custom layer inside MapLibre (inserted right below "trench" and "klic*") ---------
  let gl = null, prog, buf, vao, radTex, litTex, uRad, uLit, uFull, uScale;

  function setupGl(g) {
    gl = g;
    const sh = (type, src) => {
      const s = gl.createShader(type); gl.shaderSource(s, src); gl.compileShader(s);
      if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s));
      return s;
    };
    prog = gl.createProgram();
    gl.attachShader(prog, sh(gl.VERTEX_SHADER, VS));
    gl.attachShader(prog, sh(gl.FRAGMENT_SHADER, FS));
    gl.linkProgram(prog);

    buf = gl.createBuffer();
    vao = gl.createVertexArray();
    gl.bindVertexArray(vao);
    gl.bindBuffer(gl.ARRAY_BUFFER, buf);
    const attr = (name, size, off) => {
      const l = gl.getAttribLocation(prog, name);
      gl.enableVertexAttribArray(l);
      gl.vertexAttribPointer(l, size, gl.FLOAT, false, STRIDE * 4, off * 4);
    };
    attr("a_pos", 4, 0); attr("a_uv", 2, 4); attr("a_col", 4, 6); attr("a_meta", 2, 10);
    gl.bindVertexArray(null);

    uRad = gl.getUniformLocation(prog, "u_rad");
    uLit = gl.getUniformLocation(prog, "u_lit");
    uFull = gl.getUniformLocation(prog, "u_full");
    uScale = gl.getUniformLocation(prog, "u_scale");

    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
    radTex = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, radTex);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, radImg);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);

    litTex = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, litTex);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    litDirty = true;
  }

  // Push a crisp 3D screen-width solid stroke between two 3D street-frame points A and B.
  function pushStroke(verts, cam, W, H, A, B, halfPx, rgb, alpha) {
    const ca = cam.clip(...A), cb = cam.clip(...B);
    if (ca[3] <= 0.05 || cb[3] <= 0.05) return;
    const ax = (ca[0] / ca[3] * 0.5 + 0.5) * W, ay = (0.5 - ca[1] / ca[3] * 0.5) * H;
    const bx = (cb[0] / cb[3] * 0.5 + 0.5) * W, by = (0.5 - cb[1] / cb[3] * 0.5) * H;
    const len = Math.hypot(bx - ax, by - ay);
    if (len < 0.5) return;
    const nx = -(by - ay) / len, ny = (bx - ax) / len;
    const ox = (nx * halfPx * 2) / W, oy = -(ny * halfPx * 2) / H;
    const off = (c, sgn) => [c[0] + ox * sgn * c[3], c[1] + oy * sgn * c[3], c[2], c[3]];
    const p0 = off(ca, -1), p1 = off(ca, 1), p2 = off(cb, 1), p3 = off(cb, -1);
    const uvs = [[0, -1], [0, 1], [len, 1], [len, -1]], pts = [p0, p1, p2, p3];
    for (const idx of [0, 1, 2, 0, 2, 3]) {
      verts.push(...pts[idx], ...uvs[idx], rgb[0], rgb[1], rgb[2], alpha, 1, 0);
    }
  }

  function render(g, opts) {
    lastMvp = new Float64Array(opts.modelViewProjectionMatrix);
    if (!visible) return;
    let peak = full;
    if (peak < 0.01) { for (let i = 0; i < NX; i++) if (lit[i] > peak) peak = lit[i]; }
    if (peak < 0.008) return;

    if (!gl) setupGl(g);
    if (litDirty) {
      for (let i = 0; i < NX; i++) {
        const b = Math.round(clamp(lit[i], 0, 1) * 255);
        litBytes[i * 4] = b; litBytes[i * 4 + 1] = b; litBytes[i * 4 + 2] = b; litBytes[i * 4 + 3] = 255;
      }
      gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
      gl.bindTexture(gl.TEXTURE_2D, litTex);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, NX, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, litBytes);
      litDirty = false;
    }

    const W = gl.drawingBufferWidth, H = gl.drawingBufferHeight;
    const dpr = W / Math.max(1, map.getContainer().clientWidth);
    const cam = camera(map, opts.modelViewProjectionMatrix, W, H);
    const verts = [];

    // 1. 3D underground radargram curtain from z = 0 down to z = -DEPTH * EXAGGERATE
    for (let k = 0; k < NSEG; k++) {
      const u0 = k / NSEG, u1 = (k + 1) / NSEG;
      const xa = o0 + u0 * (o1 - o0), xb = o0 + u1 * (o1 - o0);
      const t0 = cam.clip(TRANSECT.s, xa, 0), t1 = cam.clip(TRANSECT.s, xb, 0);
      const b1 = cam.clip(TRANSECT.s, xb, -HZ), b0 = cam.clip(TRANSECT.s, xa, -HZ);
      const pts = [t0, t1, b1, b0], uvs = [[u0, 0], [u1, 0], [u1, 1], [u0, 1]];
      for (const idx of [0, 1, 2, 0, 2, 3]) {
        verts.push(...pts[idx], ...uvs[idx], 1, 1, 1, 1, 0, 0);
      }
    }

    // 2. Outer depth frame at o0 / o1 only when the full cross-section is highlighted
    if (full > 0.05) {
      for (const [edgeO, dir] of [[o0, 1], [o1, -1]]) {
        const edgeAlpha = full * 0.42 * dim;
        pushStroke(verts, cam, W, H, [TRANSECT.s, edgeO, 0], [TRANSECT.s, edgeO, -HZ * 0.88], 1.1 * dpr, AMBER_RGB, edgeAlpha);
        for (const dm of [1, 2]) {
          const z = -dm * EXAGGERATE;
          pushStroke(verts, cam, W, H, [TRANSECT.s, edgeO, z], [TRANSECT.s, edgeO + dir * 0.16, z], 1.2 * dpr, AMBER_RGB, edgeAlpha * 1.35);
        }
      }
    }

    gl.disable(gl.DEPTH_TEST);
    gl.depthMask(false);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    gl.useProgram(prog);
    gl.bindVertexArray(vao);

    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, radTex);
    gl.uniform1i(uRad, 0);
    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_2D, litTex);
    gl.uniform1i(uLit, 1);
    gl.uniform1f(uFull, full);
    gl.uniform1f(uScale, (glow ? 0.95 : 0.78) * dim);

    gl.bindBuffer(gl.ARRAY_BUFFER, buf);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(verts), gl.STREAM_DRAW);
    gl.drawArrays(gl.TRIANGLES, 0, verts.length / STRIDE);

    gl.bindVertexArray(null);
    gl.activeTexture(gl.TEXTURE0);
    gl.enable(gl.DEPTH_TEST);
    gl.depthMask(true);
  }

  map.addLayer({ id: "gpr-underground", type: "custom", renderingMode: "3d", render }, map.getLayer("trench") ? "trench" : undefined);

  function step(now) {
    raf = 0;
    const dt = last ? Math.min(50, now - last) : 16; last = now;
    if (target !== null) {
      cartO += (target - cartO) * (reduce ? 1 : 1 - Math.exp(-dt / 90));
      if (Math.abs(target - cartO) < 0.005) cartO = target;
    }
    if (cartO !== prevO) {
      sweep(prevO, cartO); prevO = cartO;
      placeCart();
    }
    const cool = dt / FADE_MS, rise = reduce ? 1 : 1 - Math.exp(-dt / RISE_MS);
    let busy = false;
    for (let i = 0; i < NX; i++) {
      if (heat[i] > 0) heat[i] = Math.max(0, heat[i] - cool);
      const goal = smooth(Math.min(1, heat[i]));
      lit[i] = goal > lit[i] && goal - lit[i] > 0.002 ? lit[i] + (goal - lit[i]) * rise : goal;
      busy ||= heat[i] > 0 || lit[i] > 0;
    }
    full += (fullGoal - full) * (reduce ? 1 : 1 - Math.exp(-dt / 180));
    if (Math.abs(fullGoal - full) < 0.01) full = fullGoal;
    dim += (dimGoal - dim) * (reduce ? 1 : 1 - Math.exp(-dt / 120));
    if (Math.abs(dimGoal - dim) < 0.008) dim = dimGoal;
    litDirty = true;
    map.triggerRepaint();
    if (busy || full !== fullGoal || dim !== dimGoal || (target !== null && cartO !== target)) raf = requestAnimationFrame(step);
    else last = 0;
  }
  const wake = () => { if (!raf) raf = requestAnimationFrame(step); };
  map.on("move", placeCart);
  map.on("resize", placeCart);
  api.onFocus?.((what) => { dimGoal = what === "klic" ? 0.18 : 1; wake(); });

  // Dragging: the pointer's position along the line, measured on screen.
  const along = (cx, cy) => {
    const r = map.getContainer().getBoundingClientRect(), a = map.project(at(TRANSECT.s, o0)), b = map.project(at(TRANSECT.s, o1));
    const vx = b.x - a.x, vy = b.y - a.y, t = ((cx - r.left - a.x) * vx + (cy - r.top - a.y) * vy) / (vx * vx + vy * vy);
    return clamp(o0 + t * (o1 - o0), o0 + 0.3, o1 - 0.3);
  };
  let dragging = false;
  el.addEventListener("pointerdown", (e) => { dragging = true; touched = true; el.classList.add("held"); el.setPointerCapture(e.pointerId); e.preventDefault(); e.stopPropagation(); });
  el.addEventListener("pointermove", (e) => { if (!dragging) return; target = along(e.clientX, e.clientY); wake(); });
  const drop = () => { dragging = false; el.classList.remove("held"); };
  el.addEventListener("pointerup", drop);
  el.addEventListener("pointercancel", drop);

  // A short initial roll forward (to the right) to show that it moves.
  if (!reduce) setTimeout(() => {
    if (touched) return;
    const from = cartO, to = stopO, t0 = performance.now();
    const roll = (now) => { if (touched) return; const k = Math.min(1, (now - t0) / 1800); target = from + (to - from) * smooth(k); wake(); if (k < 1) requestAnimationFrame(roll); };
    requestAnimationFrame(roll);
  }, 2400);

  return {
    // GPRo on the right rail: the cart glows and the whole radargram shows.
    highlight(on) { glow = on; fullGoal = on ? 1 : 0; el.classList.toggle("glow", on); wake(); map.triggerRepaint(); },
    // Off during the EngD beats: the cart leaves, the curtain clears, a running roll stops drawing.
    setVisible(on) {
      if (on === visible) return;
      visible = on;
      el.style.visibility = on ? "" : "hidden";
      if (!on) { fullGoal = 0; full = 0; lit.fill(0); heat.fill(0); litDirty = true; touched = true; }
      else placeCart();
      map.triggerRepaint();
    },
    // where the cart stands, in the street frame: [s, o] in metres
    cartAt: () => [TRANSECT.s, cartO],
    // depth under the pointer (in CSS pixels on the map container), matched to the 3D underground mesh
    depthAt(px, py) {
      if (!visible || !lastMvp) return null;
      const box = map.getContainer(), cw = box.clientWidth, ch = box.clientHeight;
      if (!cw || !ch) return null;
      const cam = camera(map, lastMvp, cw, ch);
      const sc = (c) => ({ x: (c[0] / c[3] * 0.5 + 0.5) * cw, y: (0.5 - c[1] / c[3] * 0.5) * ch, w: c[3] });
      const cross = (ax, ay, bx, by, cx, cy) => (bx - ax) * (cy - ay) - (by - ay) * (cx - ax);

      for (let k = 0; k < NSEG; k++) {
        const u0 = k / NSEG, u1 = (k + 1) / NSEG;
        const xa = o0 + u0 * (o1 - o0), xb = o0 + u1 * (o1 - o0);
        const ca0 = cam.clip(TRANSECT.s, xa, 0), cb0 = cam.clip(TRANSECT.s, xb, 0);
        const cb1 = cam.clip(TRANSECT.s, xb, -HZ), ca1 = cam.clip(TRANSECT.s, xa, -HZ);
        if (ca0[3] <= 0.05 || cb0[3] <= 0.05 || ca1[3] <= 0.05 || cb1[3] <= 0.05) continue;
        const p0 = sc(ca0), p1 = sc(cb0), p2 = sc(cb1), p3 = sc(ca1);
        if (px < Math.min(p0.x, p1.x, p2.x, p3.x) || px > Math.max(p0.x, p1.x, p2.x, p3.x)) continue;
        if (py < Math.min(p0.y, p1.y, p2.y, p3.y) || py > Math.max(p0.y, p1.y, p2.y, p3.y)) continue;

        const c01 = cross(p0.x, p0.y, p1.x, p1.y, px, py), c12 = cross(p1.x, p1.y, p2.x, p2.y, px, py);
        const c23 = cross(p2.x, p2.y, p3.x, p3.y, px, py), c30 = cross(p3.x, p3.y, p0.x, p0.y, px, py);
        const inside = (c01 >= 0 && c12 >= 0 && c23 >= 0 && c30 >= 0) || (c01 <= 0 && c12 <= 0 && c23 <= 0 && c30 <= 0);
        if (!inside) continue;

        // Horizontal fraction t across [p0..p1] / [p3..p2], vertical fraction v down [top..bottom]
        const lenL = Math.hypot(p0.x - p3.x, p0.y - p3.y) || 1, lenR = Math.hypot(p2.x - p1.x, p2.y - p1.y) || 1;
        const dLeft = Math.abs(c30) / lenL, dRight = Math.abs(c12) / lenR, t = dLeft + dRight > 1e-6 ? dLeft / (dLeft + dRight) : 0.5;
        const o = xa + t * (xb - xa), level = Math.max(lit[col(o)], full);
        if (level < 0.3) return null;
        const lenT = Math.hypot(p1.x - p0.x, p1.y - p0.y) || 1, lenB = Math.hypot(p3.x - p2.x, p3.y - p2.y) || 1;
        const dTop = Math.abs(c01) / lenT, dBot = Math.abs(c23) / lenB, v = dTop + dBot > 1e-6 ? dTop / (dTop + dBot) : 0;
        const wTop = (1 - t) * p0.w + t * p1.w, wBot = (1 - t) * p3.w + t * p2.w;
        const f = (v * wTop) / Math.max(1e-6, (1 - v) * wBot + v * wTop);
        return clamp(f * DEPTH, 0, DEPTH);
      }
      return null;
    },
  };
}
