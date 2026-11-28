// Sprites that live in the map's 3D scene: the pigeons, their shadows and seed, the figure of
// Ilya, the warning signs' plates and the glow of the street lamps. Each sprite stands at a spot on
// the street (metres in the dig site's frame, see dig.js), has a size in metres, and is projected
// with the map's own camera, so it grows, shrinks and recedes exactly like the barriers and the
// lamp posts around it, and they hide it.
//
// A sprite faces the camera (so pixel art is not squashed when the map is pitched), but its depth
// is that of an upright board at its spot, which is what decides what is in front of it. A "board"
// instead keeps its own facing (a sign plate): its front shows from in front, its back from behind.
// A "glow" is a soft light, added over the scene without hiding anything behind it.
// Pixel art is sampled "sharp bilinear": crisp texels at any size, with one smoothed screen pixel
// at each texel edge, so a sprite can scale continuously without shimmering.
//
// Usage: const bb = createBillboards(map); bb.add(source), where source.collect(cam, t) returns
// the items to draw this frame and source.after?.(cam, items) runs once they are drawn.

import { at, MID } from "./dig.js";

const merc = ([lng, lat]) => [(lng + 180) / 360, (180 - (180 / Math.PI) * Math.log(Math.tan(Math.PI / 4 + (lat * Math.PI) / 360))) / 360];

// Street metres to clip space for this frame, in double precision: at zoom 21 the single-precision
// matrices MapLibre gives shaders are too coarse for a sprite a few centimetres across.
export function camera(map, m, W, H) {
  const ws = 512 * 2 ** map.getZoom(), [mx, my] = merc(MID);
  const e = merc(at(1, 0)), n = merc(at(0, 1));
  const ds = [e[0] - mx, e[1] - my], dn = [n[0] - mx, n[1] - my];            // a metre along s and o
  const clip = (s, o, z) => {
    const x = (mx + ds[0] * s + dn[0] * o) * ws, y = (my + ds[1] * s + dn[1] * o) * ws;
    return [0, 1, 2, 3].map((r) => m[r] * x + m[4 + r] * y + m[8 + r] * z + m[12 + r]);
  };
  const screen = (c) => ({ x: (c[0] / c[3] * 0.5 + 0.5) * W, y: (0.5 - c[1] / c[3] * 0.5) * H, z: c[2] / c[3], w: c[3] });
  // the street axes as east/north unit vectors, to turn screen directions into s/o
  const len = (v) => Math.hypot(v[0], v[1]), U = [ds[0] / len(ds), -ds[1] / len(ds)], N = [dn[0] / len(dn), -dn[1] / len(dn)];
  const toSO = (east, north) => [east * U[0] + north * U[1], east * N[0] + north * N[1]];
  const b = (map.getBearing() * Math.PI) / 180, p = (map.getPitch() * Math.PI) / 180;
  const right = toSO(Math.cos(b), -Math.sin(b));                              // screen-right, on the ground
  const ahead = toSO(Math.sin(b), Math.cos(b));                               // away from the viewer, on the ground
  // the camera's up: straight up when looking level, "ahead" when looking straight down
  const up = [ahead[0] * Math.cos(p), ahead[1] * Math.cos(p), Math.sin(p)];
  return {
    W, H, clip, right, ahead, up,
    at: (s, o, z = 0) => screen(clip(s, o, z)),
    // pixels per metre across the view at a spot: depends only on the distance to the camera
    ppm: (s, o, z = 0) => { const a = screen(clip(s, o, z)), c = screen(clip(s + right[0], o + right[1], z)); return Math.hypot(c.x - a.x, c.y - a.y); },
  };
}

const VS = `#version 300 es
in vec4 a_pos; in vec2 a_uv; in vec4 a_col; in float a_mode; in vec4 a_rect;
out vec2 v_uv; out vec4 v_col; flat out int v_mode; flat out vec4 v_rect;
void main() { gl_Position = a_pos; v_uv = a_uv; v_col = a_col; v_mode = int(a_mode + 0.5); v_rect = a_rect; }`;
const FS = `#version 300 es
precision highp float;
uniform sampler2D u_tex; uniform vec2 u_size;
in vec2 v_uv; in vec4 v_col; flat in int v_mode; flat in vec4 v_rect;
out vec4 o;
void main() {
  if (v_mode == 0) {                       // pixel art, sharp bilinear; v_uv in texels
    vec2 t = v_uv, seam = floor(t + 0.5), d = max(fwidth(t), vec2(1e-4));
    t = seam + clamp((t - seam) / d, -0.5, 0.5);
    t = clamp(t, v_rect.xy + 0.5, v_rect.zw - 0.5);
    vec4 c = texture(u_tex, t / u_size);
    if (c.a < 0.35) discard;
    o = c * v_col.a;
  } else if (v_mode == 1) {                // smooth (the figure), mipmapped; v_uv in texels
    vec4 c = texture(u_tex, v_uv / u_size);
    if (c.a < 0.04) discard;
    o = c * v_col.a;
  } else if (v_mode == 2) {                // a solid dot
    o = vec4(v_col.rgb * v_col.a, v_col.a);
  } else if (v_mode == 4) {                // a glow, added to what is there
    vec2 d = v_uv * 2.0 - 1.0; float r = dot(d, d);
    if (r > 1.0) discard;
    float a = v_col.a * exp(-r * 5.0) * (1.0 - r);
    o = vec4(v_col.rgb * a, 0.0);
  } else {                                 // a soft shadow, lying on the ground
    vec2 d = v_uv * 2.0 - 1.0; float r = dot(d, d);
    if (r > 1.0) discard;
    float a = v_col.a * (1.0 - smoothstep(0.3, 1.0, r));
    o = vec4(0.0, 0.0, 0.0, a);
  }
}`;
const STRIDE = 15;                         // floats per vertex: pos 4, uv 2, col 4, mode 1, rect 4

export function createBillboards(map, id = "billboards") {
  const sources = new Set(), textures = new Map();
  let gl = null, prog, buf, vao, uSize, uTex;

  function setup(g) {
    gl = g;
    const sh = (type, src) => { const s = gl.createShader(type); gl.shaderSource(s, src); gl.compileShader(s); if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s)); return s; };
    prog = gl.createProgram();
    gl.attachShader(prog, sh(gl.VERTEX_SHADER, VS)); gl.attachShader(prog, sh(gl.FRAGMENT_SHADER, FS)); gl.linkProgram(prog);
    buf = gl.createBuffer(); vao = gl.createVertexArray();
    gl.bindVertexArray(vao); gl.bindBuffer(gl.ARRAY_BUFFER, buf);
    const attr = (name, size, off) => { const l = gl.getAttribLocation(prog, name); gl.enableVertexAttribArray(l); gl.vertexAttribPointer(l, size, gl.FLOAT, false, STRIDE * 4, off * 4); };
    attr("a_pos", 4, 0); attr("a_uv", 2, 4); attr("a_col", 4, 6); attr("a_mode", 1, 10); attr("a_rect", 4, 11);
    gl.bindVertexArray(null);
    uSize = gl.getUniformLocation(prog, "u_size"); uTex = gl.getUniformLocation(prog, "u_tex");
  }
  // A canvas or image as a texture; re-uploaded when its `version` changes.
  function texture(src, smooth) {
    let t = textures.get(src.img);
    if (!t) { t = { tex: gl.createTexture(), version: -1 }; textures.set(src.img, t); }
    if (t.version !== src.version) {
      gl.bindTexture(gl.TEXTURE_2D, t.tex);
      gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, src.img);
      gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
      if (smooth) gl.generateMipmap(gl.TEXTURE_2D);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, smooth ? gl.LINEAR_MIPMAP_LINEAR : gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
      t.version = src.version; t.w = src.img.width; t.h = src.img.height;
    }
    return t;
  }

  // One quad: four corners in street metres, each as [facing corner, upright corner] (the first
  // places it on screen, the second gives its depth).
  function quad(out, cam, corners, uvs, col, mode, rect) {
    const v = corners.map(([f, u]) => { const c = cam.clip(...f), d = cam.clip(...u); return [c[0], c[1], (d[2] / d[3]) * c[3], c[3]]; });
    for (const i of [0, 1, 2, 0, 2, 3]) out.push(...v[i], ...uvs[i], ...col, mode, ...rect);
    return v;
  }
  // Corners of a sprite standing at p: `w` and `h` metres, its anchor (feet) at fx, fy of that.
  function standing(cam, p, w, h, fx, fy, flip) {
    const { right: r, up: u } = cam, UP = [0, 0, 1];
    const pt = (x, hgt, axis) => [p[0] + r[0] * x + axis[0] * hgt, p[1] + r[1] * x + axis[1] * hgt, p[2] + axis[2] * hgt];
    // the texture's corners (top-left, top-right, bottom-right, bottom-left): across from the
    // anchor (mirrored when flipped), and height above the feet
    return [[0, 0], [w, 0], [w, h], [0, h]].map(([tx, ty]) => { const x = (tx - fx) * flip, hgt = fy - ty; return [pt(x, hgt, u), pt(x, hgt, UP)]; });
  }

  function render(g, opts) {
    if (!gl) setup(g);
    const W = gl.drawingBufferWidth, H = gl.drawingBufferHeight;
    const cam = camera(map, opts.modelViewProjectionMatrix, W, H), t = performance.now();
    const all = [];
    for (const src of sources) { const items = src.collect(cam, t) || []; for (const it of items) all.push(it); src.items = items; }
    if (!all.length) { for (const src of sources) src.after?.(cam, src.items); return; }

    // shadows first (no depth written), then everything else back to front
    const flat = all.filter((it) => it.kind === "shadow"), glows = all.filter((it) => it.kind === "glow");
    const rest = all.filter((it) => it.kind !== "shadow" && it.kind !== "glow");
    for (const it of rest) it.depth = cam.clip(...it.p)[3];
    rest.sort((a, b) => b.depth - a.depth);

    gl.useProgram(prog); gl.bindVertexArray(vao); gl.bindBuffer(gl.ARRAY_BUFFER, buf);
    gl.uniform1i(uTex, 0); gl.activeTexture(gl.TEXTURE0);
    gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    const draw = (verts, tex) => {
      if (!verts.length) return;
      if (tex) { gl.bindTexture(gl.TEXTURE_2D, tex.tex); gl.uniform2f(uSize, tex.w, tex.h); }
      gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(verts), gl.STREAM_DRAW);
      gl.drawArrays(gl.TRIANGLES, 0, verts.length / STRIDE);
    };

    gl.depthMask(false);
    const sv = [];
    for (const it of flat) {
      const [s, o, z] = it.p, { right: r, ahead: a } = cam, rx = it.rx, ry = it.ry;
      const c = (x, y) => { const q = [s + r[0] * x + a[0] * y, o + r[1] * x + a[1] * y, z]; return [q, q]; };
      quad(sv, cam, [c(-rx, ry), c(rx, ry), c(rx, -ry), c(-rx, -ry)], [[0, 0], [1, 0], [1, 1], [0, 1]], [0, 0, 0, it.alpha], 3, [0, 0, 0, 0]);
    }
    draw(sv);

    gl.depthMask(true);
    let batch = [], bound = null;
    for (const it of rest) {
      let tex = null;
      if (it.kind === "sprite" || it.kind === "board") tex = texture(it.src, it.smooth);
      if (tex !== bound && batch.length) { draw(batch, bound); batch = []; }
      bound = tex ?? bound;
      if (it.kind === "board") {
        // seen from in front when the view looks against the way it faces; its right is then the
        // viewer's right, which turns round when it is seen from behind
        const front = it.face[0] * cam.ahead[0] + it.face[1] * cam.ahead[1] < 0, k = front ? 1 : -1;
        const R = [-it.face[1] * k, it.face[0] * k], [s, o, z] = it.p, hw = it.w / 2;
        const P = (x, y) => { const q = [s + R[0] * x, o + R[1] * x, z + y]; return [q, q]; };
        const [sx, sy, sw, sh] = front ? it.front : it.back;
        quad(batch, cam, [P(-hw, it.h), P(hw, it.h), P(hw, 0), P(-hw, 0)], [[sx, sy], [sx + sw, sy], [sx + sw, sy + sh], [sx, sy + sh]], [1, 1, 1, it.alpha ?? 1], 1, [sx, sy, sx + sw, sy + sh]);
      } else if (it.kind === "dot") {
        const h = it.size / 2, corners = standing(cam, it.p, it.size, it.size, h, it.size, 1);
        quad(batch, cam, corners, [[0, 0], [1, 0], [1, 1], [0, 1]], [...it.color, it.alpha], 2, [0, 0, 0, 0]);
      } else {
        const [sx, sy, sw, sh] = it.rect, k = it.mpt;                               // metres per texel
        const corners = standing(cam, it.p, sw * k, sh * k, it.anchor[0] * k, it.anchor[1] * k, it.flip ? -1 : 1);
        const uv = [[sx, sy], [sx + sw, sy], [sx + sw, sy + sh], [sx, sy + sh]];
        const v = quad(batch, cam, corners, uv, [1, 1, 1, it.alpha], it.smooth ? 1 : 0, [sx, sy, sx + sw, sy + sh]);
        // where it landed on screen, in device pixels, for whoever needs it (hit areas, overlays)
        const xs = v.map((c) => (c[0] / c[3] * 0.5 + 0.5) * W), ys = v.map((c) => (0.5 - c[1] / c[3] * 0.5) * H);
        it.box = [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)];
      }
    }
    draw(batch, bound);

    // the glows last, added on top: depth-tested (a building in front hides them) but not written
    if (glows.length) {
      const gv = [];
      for (const it of glows) quad(gv, cam, standing(cam, it.p, it.size, it.size, it.size / 2, it.size / 2, 1), [[0, 0], [1, 0], [1, 1], [0, 1]], [...it.color, it.alpha], 4, [0, 0, 0, 0]);
      gl.depthMask(false); gl.blendFunc(gl.ONE, gl.ONE);
      draw(gv);
      gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA); gl.depthMask(true);
    }
    gl.bindVertexArray(null);
    for (const src of sources) src.after?.(cam, src.items);
  }

  map.addLayer({ id, type: "custom", renderingMode: "3d", render });
  return {
    add(src) { sources.add(src); map.triggerRepaint(); return () => sources.delete(src); },
    repaint: () => map.triggerRepaint(),
  };
}
