// 3D work-site fences around the dig site (POLYGON): Buko-style red-and-white barrier boards on
// galvanized steel posts with angled inverse-V (ʌ) feet and RVV J16 sign posts.
//
// Drawn in a dedicated WebGL2 3D custom layer rather than MapLibre fill-extrusions, so the diagonal
// square steel tubes of each inverse-V foot render with crisp, un-stepped 3D geometry and facet
// shading. Vertex positions live in the dig site's local street-metre frame (s, o, z) and are
// uploaded once to a static VBO; each frame `camera()` from billboard.js builds the local-to-clip
// matrix in Float64 so zoom-21 precision is exact without per-vertex CPU work.

import { boards, SIGNS, SIGN, METAL } from "./dig.js";
import { camera } from "./billboard.js";

const rgb = (hex) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255);
const RED = rgb("#d62828"), WHITE = rgb("#f2f2f0"), STEEL = rgb(METAL);

const LIGHT = (() => {
  const v = [0.35, -0.45, 0.82], l = Math.hypot(...v);
  return v.map((c) => c / l);
})();

function shade(col, n) {
  const d = n[0] * LIGHT[0] + n[1] * LIGHT[1] + n[2] * LIGHT[2];
  const k = 0.68 + 0.34 * Math.max(0, d) - 0.06 * Math.max(0, -d) + 0.03 * n[2];
  return [Math.min(1, col[0] * k), Math.min(1, col[1] * k), Math.min(1, col[2] * k)];
}

// Emits up to 6 faces of an oriented box with centre C and mutually orthogonal unit axes U, V, W
// (half-extents hu, hv, hw). `mask` bits: +U=1, -U=2, +V=4, -V=8, +W=16, -W=32.
function emitBox(out, C, U, hu, V, hv, W, hw, col, mask = 63) {
  const addFace = (bit, n, s, A, ha, B, hb) => {
    if (!(mask & bit)) return;
    const c = shade(col, n);
    const fc0 = C[0] + n[0] * s, fc1 = C[1] + n[1] * s, fc2 = C[2] + n[2] * s;
    const a0 = A[0] * ha, a1 = A[1] * ha, a2 = A[2] * ha;
    const b0 = B[0] * hb, b1 = B[1] * hb, b2 = B[2] * hb;
    const q = [
      [fc0 - a0 - b0, fc1 - a1 - b1, fc2 - a2 - b2],
      [fc0 + a0 - b0, fc1 + a1 - b1, fc2 + a2 - b2],
      [fc0 + a0 + b0, fc1 + a1 + b1, fc2 + a2 + b2],
      [fc0 - a0 + b0, fc1 - a1 + b1, fc2 - a2 + b2],
    ];
    for (const i of [0, 1, 2, 0, 2, 3]) out.push(q[i][0], q[i][1], q[i][2], c[0], c[1], c[2]);
  };
  const neg = (v) => [-v[0], -v[1], -v[2]];
  addFace(1, U, hu, V, hv, W, hw);
  addFace(2, neg(U), hu, neg(V), hv, W, hw);
  addFace(4, V, hv, neg(U), hu, W, hw);
  addFace(8, neg(V), hv, U, hu, W, hw);
  addFace(16, W, hw, U, hu, V, hv);
  addFace(32, neg(W), hw, U, hu, neg(V), hv);
}

function emitSlab(out, s, o, e, hl, hw, z0, z1, col, mask = 63) {
  emitBox(out, [s, o, (z0 + z1) / 2], [e[0], e[1], 0], hl, [-e[1], e[0], 0], hw, [0, 0, 1], (z1 - z0) / 2, col, mask);
}

// Square/rectangular tube running between 3D endpoints A and B, with V orthogonal to (B - A).
function emitStrut(out, A, B, V, hv, hw, col, mask = 63) {
  const dx = B[0] - A[0], dy = B[1] - A[1], dz = B[2] - A[2], len = Math.hypot(dx, dy, dz);
  const U = [dx / len, dy / len, dz / len];
  const W = [U[1] * V[2] - U[2] * V[1], U[2] * V[0] - U[0] * V[2], U[0] * V[1] - U[1] * V[0]];
  emitBox(out, [(A[0] + B[0]) / 2, (A[1] + B[1]) / 2, (A[2] + B[2]) / 2], U, len / 2, V, hv, W, hw, col, mask);
}

function buildFenceVertices() {
  const out = [];
  for (const { side, k, e, pt, d0, len, gap } of boards()) {
    if (gap) continue;
    const nrm = [-e[1], e[0]], ve = [e[0], e[1], 0];

    // Two horizontal planks (5 red/white alternating blocks each), raised above the 0.29 m apex
    // so the open inverse-V feet read clearly at pitched street views.
    for (const [z0, z1] of [[0.42, 0.59], [0.82, 0.99]]) {
      for (let j = 0; j < 5; j++) {
        const [bs, bo] = pt(d0 + (j + 0.5) * (len / 5));
        const mask = 63 & ~(j > 0 ? 2 : 0) & ~(j < 4 ? 1 : 0);
        emitSlab(out, bs, bo, e, len / 10, 0.018, z0, z1, j % 2 ? WHITE : RED, mask);
      }
    }

    // Galvanized steel posts stopping at the 0.28 m apex, where two angled 0.040 m square legs
    // splay symmetrically outward into an inverse-V (ʌ) on matching galvanized ground footpads.
    for (const d of [d0 + 0.05, d0 + len - 0.05]) {
      const [ps, po] = pt(d);
      emitSlab(out, ps, po, e, 0.022, 0.022, 0.28, 1.05, STEEL);
      for (const dir of [-1, 1]) {
        const fs = ps + dir * nrm[0] * 0.27, fo = po + dir * nrm[1] * 0.27;
        emitStrut(out, [ps, po, 0.29], [fs, fo, 0.014], ve, 0.020, 0.020, STEEL);
        emitSlab(out, fs, fo, e, 0.024, 0.0325, 0, 0.016, STEEL, 63 & ~32);
      }
    }

    // RVV J16 warning sign post & top-plank mounting collar, in the same galvanized steel.
    const sign = SIGNS.find((g) => g.side === side && g.k === k);
    if (sign) {
      emitSlab(out, sign.s - sign.face[0] * 0.016, sign.o - sign.face[1] * 0.016, e, 0.022, 0.036, 0.95, 1.00, STEEL);
      emitSlab(out, sign.s - sign.face[0] * 0.032, sign.o - sign.face[1] * 0.032, e, 0.018, 0.018, 0.99, SIGN.base + 0.30, STEEL);
    }
  }
  return new Float32Array(out);
}

const VS = `#version 300 es
uniform mat4 u_mvp;
in vec3 a_pos;
in vec3 a_col;
out vec3 v_col;
void main() {
  gl_Position = u_mvp * vec4(a_pos, 1.0);
  v_col = a_col;
}`;

const FS = `#version 300 es
precision highp float;
uniform float u_alpha;
in vec3 v_col;
out vec4 o;
void main() {
  o = vec4(v_col * u_alpha, u_alpha);
}`;

export function createFences(map, beforeId) {
  const verts = buildFenceVertices();
  const vertCount = verts.length / 6;
  const mvp = new Float32Array(16);
  let gl = null, prog, vao, buf, uMvp, uAlpha;
  let alpha = 1, fromAlpha = 1, toAlpha = 1, animStart = 0, animDur = 0;

  function setup(g) {
    gl = g;
    const sh = (type, src) => {
      const s = gl.createShader(type);
      gl.shaderSource(s, src);
      gl.compileShader(s);
      if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s));
      return s;
    };
    prog = gl.createProgram();
    gl.attachShader(prog, sh(gl.VERTEX_SHADER, VS));
    gl.attachShader(prog, sh(gl.FRAGMENT_SHADER, FS));
    gl.linkProgram(prog);
    if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(prog));

    vao = gl.createVertexArray();
    buf = gl.createBuffer();
    gl.bindVertexArray(vao);
    gl.bindBuffer(gl.ARRAY_BUFFER, buf);
    gl.bufferData(gl.ARRAY_BUFFER, verts, gl.STATIC_DRAW);
    const attr = (name, size, off) => {
      const loc = gl.getAttribLocation(prog, name);
      gl.enableVertexAttribArray(loc);
      gl.vertexAttribPointer(loc, size, gl.FLOAT, false, 24, off * 4);
    };
    attr("a_pos", 3, 0);
    attr("a_col", 3, 3);
    gl.bindVertexArray(null);

    uMvp = gl.getUniformLocation(prog, "u_mvp");
    uAlpha = gl.getUniformLocation(prog, "u_alpha");
  }

  function render(g, opts) {
    if (gl !== g) setup(g);
    if (animDur > 0) {
      const t = Math.min(1, (performance.now() - animStart) / animDur);
      alpha = fromAlpha + (toAlpha - fromAlpha) * t;
      if (t >= 1) animDur = 0; else map.triggerRepaint();
    }
    if (alpha <= 0.001 || map.getZoom() < 14) return;

    const cam = camera(map, opts.modelViewProjectionMatrix, gl.drawingBufferWidth, gl.drawingBufferHeight);
    const c0 = cam.clip(0, 0, 0), cs = cam.clip(1, 0, 0), co = cam.clip(0, 1, 0), cz = cam.clip(0, 0, 1);
    for (let r = 0; r < 4; r++) {
      mvp[r] = cs[r] - c0[r];
      mvp[4 + r] = co[r] - c0[r];
      mvp[8 + r] = cz[r] - c0[r];
      mvp[12 + r] = c0[r];
    }

    gl.useProgram(prog);
    gl.bindVertexArray(vao);
    gl.uniformMatrix4fv(uMvp, false, mvp);
    gl.disable(gl.CULL_FACE);
    gl.enable(gl.DEPTH_TEST);
    gl.depthMask(true);

    if (alpha >= 0.999) {
      gl.depthFunc(gl.LEQUAL);
      gl.colorMask(true, true, true, true);
      gl.disable(gl.BLEND);
      gl.uniform1f(uAlpha, 1);
      gl.drawArrays(gl.TRIANGLES, 0, vertCount);
    } else {
      // Pass 1: depth-only prepass so internal faces & joints never double-blend when dimmed.
      gl.depthFunc(gl.LESS);
      gl.colorMask(false, false, false, false);
      gl.disable(gl.BLEND);
      gl.drawArrays(gl.TRIANGLES, 0, vertCount);

      // Pass 2: shade only the nearest front-most fence surface with premultiplied alpha.
      gl.depthMask(false);
      gl.depthFunc(gl.EQUAL);
      gl.colorMask(true, true, true, true);
      gl.enable(gl.BLEND);
      gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
      gl.uniform1f(uAlpha, alpha);
      gl.drawArrays(gl.TRIANGLES, 0, vertCount);
    }

    gl.depthMask(true);
    gl.depthFunc(gl.LEQUAL);
    gl.colorMask(true, true, true, true);
    gl.bindVertexArray(null);
  }

  const layer = { id: "fences", type: "custom", renderingMode: "3d", render };
  if (beforeId) map.addLayer(layer, beforeId);
  else map.addLayer(layer);

  return {
    id: "fences",
    setOpacity(next, duration = 0) {
      const target = Math.max(0, Math.min(1, next));
      if (duration > 0 && Math.abs(target - alpha) > 1e-4) {
        fromAlpha = alpha;
        toAlpha = target;
        animStart = performance.now();
        animDur = duration;
      } else {
        alpha = toAlpha = target;
        animDur = 0;
      }
      map.triggerRepaint();
    },
    repaint: () => map.triggerRepaint(),
  };
}
