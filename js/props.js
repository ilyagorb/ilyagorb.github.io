// Work-site props drawn in the map's 3D scene (billboard.js), next to the 3D fences and lamp posts:
// the plates of the warning signs at both ends of the site, and the glow of the street lamps.
//
// The sign is RVV J16, "werk in uitvoering": a red-rimmed triangle with a worker digging into a
// heap of earth, painted once onto a canvas. It sits on a fence board at each end of the site
// (its galvanized post is part of the fences in fences.js), facing up or down the road; seen from
// behind it shows its steel back and galvanized mounting bracket.

import { SIGNS, SIGN, LAMPS, LAMP, METAL } from "./dig.js";

const PW = 256, PH = 224;                                         // one face of the plate, in texels
const RATIO = PH / PW;

function plate() {
  const c = document.createElement("canvas");
  c.width = PW * 2; c.height = PH;
  const g = c.getContext("2d");
  const tri = (x0, inset) => {
    // an upward triangle filling the face, shrunk towards its centre by `inset` texels
    const v = [[x0 + PW / 2, 8], [x0 + PW - 6, PH - 6], [x0 + 6, PH - 6]];
    const cx = (v[0][0] + v[1][0] + v[2][0]) / 3, cy = (v[0][1] + v[1][1] + v[2][1]) / 3;
    const r = (PW - 12) / (2 * Math.sqrt(3)), k = (r - inset) / r;
    g.beginPath();
    v.forEach(([x, y], i) => g[i ? "lineTo" : "moveTo"](cx + (x - cx) * k, cy + (y - cy) * k));
    g.closePath();
  };
  g.lineJoin = "round";
  // the front: a white rim, the red border, the white field
  g.fillStyle = g.strokeStyle = "#f4f4f2"; g.lineWidth = 12; tri(0, 0); g.fill(); g.stroke();
  g.fillStyle = g.strokeStyle = "#d4202a"; g.lineWidth = 8; tri(0, 5); g.fill(); g.stroke();
  g.fillStyle = g.strokeStyle = "#f7f7f5"; g.lineWidth = 6; tri(0, 30); g.fill(); g.stroke();
  // the worker, leaning on his spade, and the heap he digs into
  g.fillStyle = g.strokeStyle = "#111"; g.lineCap = "round";
  g.beginPath(); g.arc(112, 104, 10, 0, 2 * Math.PI); g.fill();
  const stroke = (w, ...pts) => { g.lineWidth = w; g.beginPath(); pts.forEach(([x, y], i) => g[i ? "lineTo" : "moveTo"](x, y)); g.stroke(); };
  stroke(15, [110, 120], [98, 152]);                              // body
  stroke(9, [98, 152], [86, 186]);                                // back leg
  stroke(9, [98, 152], [112, 168], [114, 186]);                   // front leg, bent
  stroke(7, [108, 126], [128, 138], [140, 150]);                  // arms to the handle
  stroke(5, [124, 116], [156, 176]);                              // the spade's handle
  g.beginPath(); g.moveTo(150, 172); g.lineTo(164, 166); g.lineTo(172, 184); g.lineTo(158, 190); g.closePath(); g.fill();
  g.beginPath(); g.moveTo(140, 192); g.quadraticCurveTo(170, 150, 204, 192); g.closePath(); g.fill();   // the heap
  // the back: a brushed steel plate with its galvanized mounting bracket
  g.fillStyle = g.strokeStyle = "#96a1ae"; g.lineWidth = 12; tri(PW, 0); g.fill(); g.stroke();
  g.fillStyle = METAL; g.fillRect(PW + PW / 2 - 7, 60, 14, PH - 72); g.fillRect(PW + 70, 150, PW - 140, 12);
  return c;
}

export function createProps(bb) {
  const src = { img: plate(), version: 0 };
  const items = [
    ...SIGNS.map(({ s, o, face }) => ({
      kind: "board", src, smooth: true, p: [s, o, SIGN.base], face, w: SIGN.width, h: SIGN.width * RATIO,
      front: [0, 0, PW, PH], back: [PW, 0, PW, PH],
    })),
    // a warm haze round each lantern, a little below it where the light comes out
    ...LAMPS.map(([s, o]) => ({ kind: "glow", p: [s, o - LAMP.arm, LAMP.height - 0.3], size: 2.4, color: [1, 0.84, 0.58], alpha: 0.75 })),
  ];
  bb.add({ collect: () => items });
}
