// 3D dug-out trial trench (proefsleuf) for EngD Beat 2 ("the evidence"): a recessed rectangular
// pit in the street with layered cut-asphalt, bedding-sand, and damp-earth walls, an earthy floor,
// and exposed 3D pipes/cables spanning across the pit at their actual underground depths.
//
// Rendered in WebGL2 using a stencil mask of the z = 0 street opening so the pit interior and
// exposed underground pipes clip cleanly beneath the cut asphalt rim from every pitch and bearing.

import { TRENCH, offsetAt, trenchHits } from "./dig.js";
import { camera } from "./billboard.js";

const rgb = (hex) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255);
const LIGHT = (() => {
  const v = [0.35, -0.42, 0.84], l = Math.hypot(...v);
  return v.map((c) => c / l);
})();

function shade(col, n, base = 0.62, diff = 0.42) {
  const d = n[0] * LIGHT[0] + n[1] * LIGHT[1] + n[2] * LIGHT[2];
  const k = base + diff * Math.max(0, d) - 0.08 * Math.max(0, -d);
  return [Math.min(1, col[0] * k), Math.min(1, col[1] * k), Math.min(1, col[2] * k)];
}

function pushQuad(out, a, b, c, d, col) {
  for (const p of [a, b, c, a, c, d]) out.push(p[0], p[1], p[2], col[0], col[1], col[2]);
}

// 3D pipe spanning across the trench from (s0, o0) to (s1, o1) at depth -z.
function pushPipe(out, s0, o0, s1, o1, depth, r, col, segs = 14) {
  const zc = -depth;
  const ds = s1 - s0, dO = o1 - o0, L = Math.hypot(ds, dO) || 1;
  const ns = -dO / L, no = ds / L;
  for (let i = 0; i < segs; i++) {
    const a0 = (2 * Math.PI * i) / segs, a1 = (2 * Math.PI * (i + 1)) / segs, am = (a0 + a1) / 2;
    const cm = Math.cos(am), sm = Math.sin(am);
    const c = shade(col, [ns * cm, no * cm, sm], 0.62, 0.46);
    const c0 = Math.cos(a0) * r, z0 = zc + Math.sin(a0) * r;
    const c1 = Math.cos(a1) * r, z1 = zc + Math.sin(a1) * r;
    const p0 = [s0 + ns * c0, o0 + no * c0, z0];
    const p1 = [s1 + ns * c0, o1 + no * c0, z0];
    const p2 = [s1 + ns * c1, o1 + no * c1, z1];
    const p3 = [s0 + ns * c1, o0 + no * c1, z1];
    pushQuad(out, p0, p1, p2, p3, c);
  }
}

function buildGeometry() {
  const s0 = TRENCH.s - TRENCH.w / 2, s1 = TRENCH.s + TRENCH.w / 2;
  const o0 = TRENCH.o0, o1 = TRENCH.o1, D = TRENCH.depth;

  // 1. Stencil opening quad at z = 0
  const mask = [];
  pushQuad(mask, [s0, o0, 0], [s1, o0, 0], [s1, o1, 0], [s0, o1, 0], [1, 1, 1]);

  // 2. Recessed interior: floor + 4 layered soil walls (asphalt crust, bedding sand, damp clay)
  const floor = [];
  pushQuad(floor, [s0, o0, -D], [s1, o0, -D], [s1, o1, -D], [s0, o1, -D], shade(rgb("#30251a"), [0, 0, 1], 0.72, 0.28));

  // Subtle floor shadow under each exposed pipe
  const hits = trenchHits();
  for (const u of hits) {
    const act = offsetAt(u, TRENCH.s, "act"), hw = Math.max(0.08, u.r * 1.45);
    pushQuad(floor, [s0, act - hw, -D + 0.005], [s1, act - hw, -D + 0.005], [s1, act + hw, -D + 0.005], [s0, act + hw, -D + 0.005], rgb("#1c150e"));
  }

  // Soil strata on the 4 vertical walls: [topZ, botZ, hexColor]
  const strata = [
    [0, -0.12, "#313842"],        // cut asphalt / paving crust
    [-0.12, -0.38, "#9a8058"],    // yellow-ochre bedding sand
    [-0.38, -0.62, "#6c553b"],    // compacted sub-sand / loam
    [-0.62, -D, "#463525"],       // damp deeper earth
  ];
  const wallDefs = [
    { n: [1, 0, 0], seg: (z0, z1) => [[s0, o0, z0], [s0, o1, z0], [s0, o1, z1], [s0, o0, z1]] },     // NE wall (faces +s)
    { n: [-1, 0, 0], seg: (z0, z1) => [[s1, o1, z0], [s1, o0, z0], [s1, o0, z1], [s1, o1, z1]] },    // SW wall (faces -s)
    { n: [0, 1, 0], seg: (z0, z1) => [[s1, o0, z0], [s0, o0, z0], [s0, o0, z1], [s1, o0, z1]] },     // NW end wall (faces +o)
    { n: [0, -1, 0], seg: (z0, z1) => [[s0, o1, z0], [s1, o1, z0], [s1, o1, z1], [s0, o1, z1]] },    // SE end wall (faces -o)
  ];
  const walls = wallDefs.map((w) => {
    const verts = [];
    for (const [z0, z1, hex] of strata) {
      const c = shade(rgb(hex), w.n, 0.62, 0.44);
      const [a, b, d, e] = w.seg(z0, z1);
      pushQuad(verts, a, b, d, e, c);
    }
    return { n: w.n, verts: new Float32Array(verts) };
  });

  // 3. Exposed 3D pipes spanning across the pit at clear, staggered underground depths
  const pipes = [];
  for (const u of hits) {
    const p0 = offsetAt(u, s0 - 0.03, "act") ?? offsetAt(u, TRENCH.s, "act");
    const p1 = offsetAt(u, s1 + 0.03, "act") ?? offsetAt(u, TRENCH.s, "act");
    const visR = Math.max(0.06, u.r * 1.2);
    const visDepth = Math.min(D - visR - 0.14, Math.max(0.24, 0.24 + (u.depth - 0.5) * 0.42));
    pushPipe(pipes, s0 - 0.03, p0, s1 + 0.03, p1, visDepth, visR, rgb(u.color));
  }

  // 4. Crisp cut-asphalt rim border around the z = 0 opening (drawn outside stencil)
  const rim = [], rw = 0.055, rimCol = rgb("#a9967a");
  pushQuad(rim, [s0 - rw, o0 - rw, 0.004], [s1 + rw, o0 - rw, 0.004], [s1 + rw, o0, 0.004], [s0 - rw, o0, 0.004], rimCol);
  pushQuad(rim, [s0 - rw, o1, 0.004], [s1 + rw, o1, 0.004], [s1 + rw, o1 + rw, 0.004], [s0 - rw, o1 + rw, 0.004], rimCol);
  pushQuad(rim, [s0 - rw, o0, 0.004], [s0, o0, 0.004], [s0, o1, 0.004], [s0 - rw, o1, 0.004], rimCol);
  pushQuad(rim, [s1, o0, 0.004], [s1 + rw, o0, 0.004], [s1 + rw, o1, 0.004], [s1, o1, 0.004], rimCol);

  return {
    mask: new Float32Array(mask),
    floor: new Float32Array(floor),
    walls,
    pipes: new Float32Array(pipes),
    rim: new Float32Array(rim),
  };
}

const VS = `#version 300 es
uniform mat4 u_mvp;
uniform float u_far;
in vec3 a_pos;
in vec3 a_col;
out vec3 v_col;
void main() {
  vec4 p = u_mvp * vec4(a_pos, 1.0);
  if (u_far > 0.5) p.z = p.w * 0.99999;
  gl_Position = p;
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

export function createTrench(map, beforeId) {
  const geom = buildGeometry();
  const mvp = new Float32Array(16);
  let gl = null, prog, vao, buf, uMvp, uAlpha, uFar;
  let alpha = 0, fromAlpha = 0, toAlpha = 0, animStart = 0, animDur = 0;

  function setup(g) {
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
    vao = gl.createVertexArray();
    buf = gl.createBuffer();
    gl.bindVertexArray(vao);
    gl.bindBuffer(gl.ARRAY_BUFFER, buf);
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
    uFar = gl.getUniformLocation(prog, "u_far");
  }

  function drawBuf(arr, a) {
    if (!arr.length) return;
    gl.uniform1f(uAlpha, a);
    gl.bufferData(gl.ARRAY_BUFFER, arr, gl.STREAM_DRAW);
    gl.drawArrays(gl.TRIANGLES, 0, arr.length / 6);
  }

  function render(g, opts) {
    if (gl !== g) setup(g);
    if (animDur > 0) {
      const t = Math.min(1, (performance.now() - animStart) / animDur);
      alpha = fromAlpha + (toAlpha - fromAlpha) * t;
      if (t >= 1) animDur = 0; else map.triggerRepaint();
    }
    if (alpha <= 0.005 || map.getZoom() < 15) return;

    const cam = camera(map, opts.modelViewProjectionMatrix, gl.drawingBufferWidth, gl.drawingBufferHeight);
    const c0 = cam.clip(0, 0, 0), cs = cam.clip(1, 0, 0), co = cam.clip(0, 1, 0), cz = cam.clip(0, 0, 1);
    for (let r = 0; r < 4; r++) {
      mvp[r] = cs[r] - c0[r];
      mvp[4 + r] = co[r] - c0[r];
      mvp[8 + r] = cz[r] - c0[r];
      mvp[12 + r] = c0[r];
    }

    const opaque = alpha >= 0.999;

    gl.useProgram(prog);
    gl.bindVertexArray(vao);
    gl.bindBuffer(gl.ARRAY_BUFFER, buf);
    gl.uniformMatrix4fv(uMvp, false, mvp);
    gl.disable(gl.CULL_FACE);

    // 1. Write the exact z = 0 street opening into the stencil buffer and push depth to the far
    // plane ONLY inside the opening, so recessed pit geometry and 3D pipes depth-test cleanly
    // without colliding with MapLibre's z = 0 ground depth.
    gl.enable(gl.STENCIL_TEST);
    gl.clearStencil(0);
    gl.stencilMask(0xff);
    gl.clear(gl.STENCIL_BUFFER_BIT);
    gl.stencilFunc(gl.ALWAYS, 1, 0xff);
    gl.stencilOp(gl.KEEP, gl.KEEP, gl.REPLACE);
    gl.colorMask(false, false, false, false);
    gl.enable(gl.DEPTH_TEST);
    gl.depthFunc(gl.ALWAYS);
    gl.depthMask(true);
    gl.disable(gl.BLEND);
    gl.uniform1f(uFar, 1);
    drawBuf(geom.mask, 1);

    // 2. Draw pit floor and far interior walls (facing the camera) inside the opening.
    gl.uniform1f(uFar, 0);
    gl.colorMask(true, true, true, true);
    gl.stencilFunc(gl.EQUAL, 1, 0xff);
    gl.stencilOp(gl.KEEP, gl.KEEP, gl.KEEP);
    gl.stencilMask(0x00);
    gl.depthFunc(gl.LEQUAL);
    gl.depthMask(true);
    if (opaque) {
      gl.disable(gl.BLEND);
    } else {
      gl.enable(gl.BLEND);
      gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    }

    const a = opaque ? 1 : alpha;
    drawBuf(geom.floor, a);
    for (const w of geom.walls) {
      // Interior wall is visible when its inward normal points back toward the camera (-cam.ahead)
      if (w.n[0] * cam.ahead[0] + w.n[1] * cam.ahead[1] < 0) drawBuf(w.verts, a);
    }

    // 3. Draw exposed 3D utility pipes: 100% solid & opaque with full depth testing when active,
    // and depth-prepassed when fading so back faces never bleed through front faces.
    if (opaque) {
      gl.disable(gl.BLEND);
      gl.depthFunc(gl.LEQUAL);
      gl.depthMask(true);
      gl.colorMask(true, true, true, true);
      drawBuf(geom.pipes, 1);
    } else {
      gl.disable(gl.BLEND);
      gl.depthFunc(gl.LESS);
      gl.depthMask(true);
      gl.colorMask(false, false, false, false);
      drawBuf(geom.pipes, 1);

      gl.enable(gl.BLEND);
      gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
      gl.depthFunc(gl.EQUAL);
      gl.depthMask(false);
      gl.colorMask(true, true, true, true);
      drawBuf(geom.pipes, alpha);
    }

    // 4. Draw the crisp cut-asphalt rim around the top opening outside the stencil.
    gl.disable(gl.STENCIL_TEST);
    gl.stencilMask(0xff);
    gl.disable(gl.DEPTH_TEST);
    gl.depthMask(false);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    drawBuf(geom.rim, a * 0.9);

    gl.bindVertexArray(null);
    gl.enable(gl.DEPTH_TEST);
    gl.depthFunc(gl.LEQUAL);
    gl.depthMask(true);
    gl.colorMask(true, true, true, true);
  }

  const layer = { id: "trench-3d", type: "custom", renderingMode: "3d", render };
  if (beforeId) map.addLayer(layer, beforeId);
  else map.addLayer(layer);

  return {
    id: "trench-3d",
    setOpacity(next, duration = 0) {
      const target = Math.max(0, Math.min(1, next));
      if (duration > 0 && Math.abs(target - alpha) > 1e-4) {
        fromAlpha = alpha; toAlpha = target; animStart = performance.now(); animDur = duration;
      } else {
        alpha = toAlpha = target; animDur = 0;
      }
      map.triggerRepaint();
    },
  };
}
