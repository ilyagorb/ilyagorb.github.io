// The dig site on the UT campus: the junction where the paved path crosses the campus road
// south-west of the De Horst corner. A small graafpolygoon sits on the road, clear of the
// buildings, with an invented KLIC delivery inside, written the way IMKL writes it. Everything
// here is an example; no real delivery or network owner is shown.
//
// Positions are in a local street frame in metres: s along the road (towards the south-west),
// o across it (towards the south-east), from the junction. `at(s, o)` gives longitude/latitude.
// The building faces: De Horst at o ≈ -5.1 on the north-west side; grass verge from o ≈ 2.5 on
// the south-east side, where the path leaves at s ≈ 0.

export const MID = [6.8584433, 52.2379085];                 // the junction
const U = [-0.5306, -0.8476];                                  // along the road, from the OSM centreline
const N = [-U[1], U[0]];
const KX = 111320 * Math.cos((MID[1] * Math.PI) / 180), KY = 110574;
export const ROAD_BEARING = (Math.atan2(U[0], U[1]) * 180) / Math.PI + 360;   // about 212°
export const at = (s, o) => [MID[0] + (s * U[0] + o * N[0]) / KX, MID[1] + (s * U[1] + o * N[1]) / KY];
export const local = ([lng, lat]) => { const x = (lng - MID[0]) * KX, y = (lat - MID[1]) * KY; return [x * U[0] + y * U[1], x * N[0] + y * N[1]]; };

// The graafpolygoon: a clean 4-sided roadside work zone (13 × 5.4 m) occupying the south-east
// half of the road and paved verge, leaving the north-west lane (~4.1 m wide along De Horst) open
// for traffic.
export const POLYGON = [[-6.5, -0.6], [6.5, -0.6], [6.5, 4.8], [-6.5, 4.8]];

const inside = (s, o) => {
  let c = false;
  for (let i = 0, j = POLYGON.length - 1; i < POLYGON.length; j = i++) {
    const [si, oi] = POLYGON[i], [sj, oj] = POLYGON[j];
    if ((oi > o) !== (oj > o) && s < si + ((o - oi) * (sj - si)) / (oj - oi)) c = !c;
  }
  return c;
};
export const inPolygon = ([s, o]) => inside(s, o);
// Where a line at offset o runs inside the polygon: [s0, s1]; and a line at s: [o0, o1] (the outer
// crossings; the transect and the trench are placed where there is only one stretch).
function cut(v, a, b) {
  const xs = [];
  for (let i = 0; i < POLYGON.length; i++) {
    const p = POLYGON[i], q = POLYGON[(i + 1) % POLYGON.length];
    if ((p[a] - v) * (q[a] - v) <= 0 && p[a] !== q[a]) xs.push(p[b] + ((v - p[a]) * (q[b] - p[b])) / (q[a] - p[a]));
  }
  return [Math.min(...xs), Math.max(...xs)];
}
export const spanAt = (o) => cut(o, 1, 0);
export const crossAt = (s) => cut(s, 0, 1);
// A polyline (in s/o) clipped to the polygon: the stretches of it that lie inside, stitched into
// continuous polylines (a line can enter and leave the polygon more than once).
function clipSegment(a, b) {
  const d = [b[0] - a[0], b[1] - a[1]], ts = [0, 1];
  for (let i = 0; i < POLYGON.length; i++) {
    const p = POLYGON[i], q = POLYGON[(i + 1) % POLYGON.length], e = [q[0] - p[0], q[1] - p[1]];
    const den = d[0] * e[1] - d[1] * e[0];
    if (Math.abs(den) < 1e-12) continue;
    const t = ((p[0] - a[0]) * e[1] - (p[1] - a[1]) * e[0]) / den, u = ((p[0] - a[0]) * d[1] - (p[1] - a[1]) * d[0]) / den;
    if (t > 0 && t < 1 && u >= 0 && u <= 1) ts.push(t);
  }
  ts.sort((x, y) => x - y);
  const pt = (t) => [a[0] + d[0] * t, a[1] + d[1] * t], out = [];
  for (let k = 0; k < ts.length - 1; k++) {
    if (ts[k + 1] - ts[k] < 1e-9 || !inside(...pt((ts[k] + ts[k + 1]) / 2))) continue;
    const last = out[out.length - 1];
    if (last && last.t1 === ts[k]) last.t1 = ts[k + 1]; else out.push({ t0: ts[k], t1: ts[k + 1] });
  }
  return out.map(({ t0, t1 }) => [pt(t0), pt(t1)]);
}
export function clip(pts) {
  const out = [];
  for (let i = 0; i < pts.length - 1; i++) {
    for (const [p0, p1] of clipSegment(pts[i], pts[i + 1])) {
      const last = out[out.length - 1];
      if (last) {
        const end = last[last.length - 1];
        if (Math.hypot(end[0] - p0[0], end[1] - p0[1]) < 1e-6) { last.push(p1); continue; }
      }
      out.push([p0, p1]);
    }
  }
  return out;
}

const OWNER = "Netbeheerder B.V.";
const id = (s) => `nl.imkl-KL9999.${s}`;

// Authentic Dutch KLIC delivery on the UT campus junction: multi-vertex polylines with gentle
// meanders, doglegs, bundled telecom conduits, diagonal 30°–60° service branches (huisaansluitingen),
// LV/OV cables converging into the verdeelkast, and a single main combined gravity sewer with an
// angled lateral branch. Every cable keeps >= 0.85 m clearance from parallel polygon fence edges.
// `recLine` is the registered KLIC geometry and `actLine` is the actual underground position;
// `depth` is to the top of the utility (for GPR), and `tl` is the illustrative model prediction.
export const UTILS = [
  // Three longitudinal utilities exposed in the trial trench (s = -1.5) with clean 0.4 m, 1.5 m,
  // and 3.0 m lateral deviations, bending/meandering naturally outside the trench zone:
  { key: "ms", thema: "middenspanning", color: "#c80000", depth: 0.72, r: 0.055, tl: "green",
    recLine: [[-9, 1.08], [-4.5, 1.20], [-2.5, 1.25], [-0.5, 1.25], [1.4, 1.38], [3.8, 1.16], [9, 1.26]],
    actLine: [[-9, 1.48], [-4.5, 1.60], [-2.5, 1.65], [-0.5, 1.65], [1.4, 1.78], [3.8, 1.56], [9, 1.66]],
    class: "Elektriciteitskabel", attrs: { identificatie: id("ms_0077"), inNetwork: id("net_ms"), currentStatus: "functional", validFrom: "1968-09-30", verticalPosition: "underground", nominalVoltage: "10 kV" } },
  { key: "water", thema: "water", color: "#0000ff", depth: 0.92, r: 0.075, tl: "orange",
    recLine: [[-9, 2.28], [-4.6, 2.12], [-2.5, 2.05], [-0.5, 2.05], [1.6, 2.22], [4.5, 2.52], [9, 2.40]],
    actLine: [[-9, 3.72], [-4.6, 3.60], [-2.5, 3.55], [-0.5, 3.55], [1.6, 3.68], [4.5, 3.84], [9, 3.76]],
    class: "Waterleiding", attrs: { identificatie: id("wl_0356"), inNetwork: id("net_water"), currentStatus: "functional", validFrom: "1975-08-20", verticalPosition: "underground", waterType: "potable", pipeDiameter: "110 mm", material: "PVC" } },
  { key: "data", thema: "datatransport", color: "#00ff00", depth: 0.50, r: 0.04, tl: "red",
    recLine: [[-9, 3.42], [-4.8, 3.62], [-2.5, 3.65], [-0.5, 3.65], [1.8, 3.52], [4.4, 3.78], [9, 3.68]],
    actLine: [[-9, 0.58], [-4.8, 0.64], [-2.5, 0.65], [-0.5, 0.65], [1.8, 0.72], [4.4, 0.62], [9, 0.68]],
    class: "Telecommunicatiekabel", attrs: { identificatie: id("tc_2207"), inNetwork: id("net_tc"), currentStatus: "functional", validFrom: "2004-06-14", verticalPosition: "underground", telecommunicationsCableMaterialType: "fibreOptic", label: "glasvezel 24v" } },

  // One realistic main combined gravity sewer along the road corridor (outside TRENCH.o0 = 0.45,
  // >= 0.85 m from NW fence o = -0.6) plus a 45°-ish angled lateral branch (huisaansluiting):
  { key: "riool", thema: "rioolVrijverval", color: "#ba38a8", depth: 1.55, r: 0.20, tl: "green",
    recLine: [[-9, 0.34], [-3.5, 0.29], [1.8, 0.36], [9, 0.31]],
    actLine: [[-9, 0.41], [-3.5, 0.36], [1.8, 0.42], [9, 0.38]],
    class: "Rioolleiding", attrs: { identificatie: id("rl_1180"), inNetwork: id("net_riool"), currentStatus: "functional", validFrom: "1971-01-01", verticalPosition: "underground", sewerWaterType: "combined", pipeDiameter: "400 mm", material: "beton", label: "hoofdriool gemengd vrijverval" } },
  { key: "riool_huis", thema: "rioolVrijverval", color: "#ba38a8", depth: 1.15, r: 0.065, tl: "green",
    recLine: [[5.4, 5.6], [4.1, 3.65], [2.85, 1.85], [1.8, 0.36]],
    actLine: [[5.65, 5.6], [4.35, 3.65], [3.1, 1.85], [1.8, 0.42]],
    class: "Rioolleiding", attrs: { identificatie: id("rl_1192"), inNetwork: id("net_riool"), currentStatus: "functional", validFrom: "1984-06-15", verticalPosition: "underground", sewerWaterType: "combined", pipeDiameter: "125 mm", material: "PVC", label: "huisaansluiting" } },

  // Bundled telecom conduit (same network as `data` -> same predicted class):
  { key: "data_koper", thema: "datatransport", color: "#00ff00", depth: 0.46, r: 0.03, tl: "red",
    recLine: [[9, 3.84], [4.5, 3.88], [2.6, 3.65], [1.1, 2.35], [-0.15, 0.65], [-1.15, -2.0]],
    actLine: [[9, 3.88], [4.5, 3.92], [2.85, 3.68], [1.4, 2.45], [0.15, 0.75], [-0.85, -2.0]],
    class: "Telecommunicatiekabel", attrs: { identificatie: id("tc_2219"), inNetwork: id("net_tc"), currentStatus: "functional", validFrom: "1986-05-22", verticalPosition: "underground", telecommunicationsCableMaterialType: "copper", label: "koper 20x2" } },

  // Low-voltage distribution (230/400 V) & 1-phase street lighting (230 V — openbare verlichting)
  // converging realistically into the Kast (verdeelkast at s = 2.37, o = 7.12):
  { key: "ls", thema: "laagspanning", color: "#960000", depth: 0.65, r: 0.035, tl: "orange",
    recLine: [[2.37, 7.12], [2.42, 4.90], [2.72, 3.10], [3.28, 1.25], [3.62, -2.0]],
    actLine: [[2.37, 7.12], [2.48, 4.90], [2.95, 3.10], [3.65, 1.25], [4.00, -2.0]],
    class: "Elektriciteitskabel", attrs: { identificatie: id("ls_0412"), inNetwork: id("net_ls"), currentStatus: "functional", validFrom: "1979-03-02", verticalPosition: "underground", nominalVoltage: "230/400 V", label: "voedingskabel LS" } },
  { key: "ls_huis", thema: "laagspanning", color: "#960000", depth: 0.62, r: 0.03, tl: "orange",
    recLine: [[2.37, 7.12], [2.05, 4.85], [1.15, 2.85], [0.35, 0.95], [-0.25, -2.0]],
    actLine: [[2.37, 7.12], [2.10, 4.85], [1.28, 2.85], [0.48, 0.95], [-0.12, -2.0]],
    class: "Elektriciteitskabel", attrs: { identificatie: id("ls_0425"), inNetwork: id("net_ls"), currentStatus: "functional", validFrom: "1991-10-08", verticalPosition: "underground", nominalVoltage: "230/400 V", label: "huisaansluiting LS" } },
  { key: "ov", thema: "laagspanning", color: "#960000", depth: 0.58, r: 0.025, tl: "orange",
    recLine: [[2.37, 7.12], [2.12, 4.80], [1.45, 3.92], [-1.5, 3.92], [-5.2, 3.86], [-9, 3.15]],
    actLine: [[2.37, 7.12], [2.15, 4.80], [1.48, 3.94], [-1.5, 3.94], [-5.2, 3.88], [-9, 3.18]],
    class: "Elektriciteitskabel", attrs: { identificatie: id("ov_0118"), inNetwork: id("net_ls"), currentStatus: "functional", validFrom: "1988-04-12", verticalPosition: "underground", nominalVoltage: "230 V", label: "230 V — openbare verlichting" } },

  // Gas (100 mbar PE), district heating (DN 80), and older 10 kV MV feeder angling across the road:
  { key: "gas", thema: "gasLageDruk", color: "#ffd750", depth: 0.70, r: 0.06, tl: "green",
    recLine: [[3.85, -2.0], [3.55, 0.85], [3.15, 2.65], [3.48, 5.6]],
    actLine: [[4.05, -2.0], [3.75, 0.85], [3.35, 2.65], [3.68, 5.6]],
    class: "OlieGasChemicalienPijpleiding", attrs: { identificatie: id("gl_0931"), inNetwork: id("net_gas"), currentStatus: "functional", validFrom: "1993-05-11", verticalPosition: "underground", oilGasChemicalsProductType: "naturalGas", pressure: "100 mbar", pipeDiameter: "110 mm", material: "PE" } },
  { key: "warmte", thema: "warmte", color: "#008080", depth: 1.15, r: 0.09, tl: "green",
    recLine: [[4.75, -2.0], [4.50, 0.90], [4.20, 2.55], [4.95, 5.6]],
    actLine: [[4.95, -2.0], [4.70, 0.90], [4.40, 2.55], [5.15, 5.6]],
    class: "ThermischePijpleiding", attrs: { identificatie: id("wm_0104"), inNetwork: id("net_warmte"), currentStatus: "functional", validFrom: "2011-09-01", verticalPosition: "underground", pipeDiameter: "DN 80", thermalProductType: "hotWater" } },
  { key: "ms2", thema: "middenspanning", color: "#c80000", depth: 0.85, r: 0.045, tl: "green",
    recLine: [[-4.95, -2.0], [-4.55, 0.75], [-3.95, 2.85], [-4.25, 5.6]],
    actLine: [[-3.75, -2.0], [-3.35, 0.75], [-2.75, 2.85], [-3.05, 5.6]],
    class: "Elektriciteitskabel", attrs: { identificatie: id("ms_0089"), inNetwork: id("net_ms"), currentStatus: "functional", validFrom: "1972-03-18", verticalPosition: "underground", nominalVoltage: "10 kV" } },
];
for (const u of UTILS) u.attrs.beheerder = OWNER;

// The polyline a utility runs along, in local street metres (s, o).
export const lineOf = (u, which = "rec") => (which === "rec" ? u.recLine : u.actLine);
// Where a utility polyline crosses a transverse line at s: { o, slant } (or null if it does not cross).
export function crossingAt(u, s, which = "rec") {
  const pts = lineOf(u, which);
  for (let i = 0; i < pts.length - 1; i++) {
    const [s0, o0] = pts[i], [s1, o1] = pts[i + 1];
    if ((s0 - s) * (s1 - s) <= 0 && s0 !== s1) {
      const t = (s - s0) / (s1 - s0);
      const ds = s1 - s0, dO = o1 - o0;
      return { o: o0 + t * dO, slant: Math.abs(ds) / Math.hypot(ds, dO) };
    }
  }
  return null;
}
// Where a utility crosses the transverse line at s, as recorded ("rec") or found ("act").
export function offsetAt(u, s, which = "rec") {
  const hit = crossingAt(u, s, which);
  return hit ? hit.o : null;
}

// A low-voltage cabinet on the south-east verge by the path (from its position in Google Maps,
// 52.2378562, 6.8585133 = RD 255496, 473219), its doors facing north-east along the road to De
// Horst: 1 m wide across the road, 0.36 m deep.
export const KAST = { s: 2.37, o: 7.12, half: [0.18, 0.5], class: "Kast", thema: "laagspanning", color: "#960000",
  attrs: { identificatie: id("kast_031"), inNetwork: id("net_ls"), currentStatus: "functional", validFrom: "1979-03-02", nominalVoltage: "230/400 V", appurtenanceType: "distributionCabinet", beheerder: OWNER } };

// The GPR survey line across the work zone, and the compact trial trench (proefsleuf) for Beat 2.
export const TRANSECT = { s: 1.2 };
export const TRENCH = { s: -1.5, w: 0.85, o0: 0.45, o1: 3.85, depth: 0.85 };
// The objects the trial trench exposes, both as recorded and as found (inside its ends).
export function trenchHits() {
  const ok = (o) => o != null && Number.isFinite(o) && o > TRENCH.o0 + 0.05 && o < TRENCH.o1 - 0.05;
  return UTILS.filter((u) => ok(offsetAt(u, TRENCH.s, "rec")) && ok(offsetAt(u, TRENCH.s, "act")));
}
// Staggered deviation descriptors for Beat 2 ("the evidence"): each exposed utility gets its own
// clear longitudinal lane (sDim) and bright color-matched accent so recorded KLIC -> actual 3D pipe
// reads instantaneously without overlapping brackets or labels.
const DIM_LANES = {
  data:  { ds: -0.85, edge: -1, accent: "#4ade80" },  // 3.0 m, NE of trench
  ms:    { ds:  0.00, edge:  0, accent: "#ff5a5a" },  // 0.4 m, across trench middle
  water: { ds:  0.85, edge:  1, accent: "#60a5fa" },  // 1.5 m, SW of trench
};
export function trenchDims() {
  return trenchHits().map((u) => {
    const rec = offsetAt(u, TRENCH.s, "rec"), act = offsetAt(u, TRENCH.s, "act");
    const lane = DIM_LANES[u.key] ?? { ds: 0, edge: 0, accent: u.color };
    const sDim = TRENCH.s + lane.ds;
    const sEdge = TRENCH.s + lane.edge * (TRENCH.w / 2);
    return { u, rec, act, dist: Math.abs(act - rec), sDim, sEdge, accent: lane.accent };
  }).filter((d) => d.dist > 0.3);
}

// The work-site fences, after the Buko boards used on campus: two planks of red and white blocks
// on galvanized steel posts with inverse-V (ʌ) feet, 1.25 m apart along the polygon, with a few
// gaps. On the boards at the two ends of the site, where the road runs in, a warning sign (RVV
// J16, "werk in uitvoering") sits on a galvanized steel post above the top plank, facing out.
// Drawn in 3D by fences.js; `barriers()` keeps the box representation intact.
export const METAL = "#b6c0cb";
const RED = "#d62828", WHITE = "#f2f2f0";
export const SIGN = { width: 0.7, base: 1.05 };                         // the plate: side and lower edge, metres
const SIGN_SIDES = [3, 1];                                              // the two short ends across the work zone, NE and SW
function slab(c, e, hl, hw, b, h, color) {
  const n = [-e[1], e[0]], p = (x, y) => at(c[0] + e[0] * x + n[0] * y, c[1] + e[1] * x + n[1] * y);
  return { color, b, h, ring: [p(-hl, -hw), p(hl, -hw), p(hl, hw), p(-hl, hw), p(-hl, -hw)] };
}
// The boards along each side: where each starts (d0, metres along the side) and whether it is left
// out as a gap.
const STEP = 1.25, LEN = 1.15;
export function boards() {
  const out = [];
  for (let i = 0; i < POLYGON.length; i++) {
    const p = POLYGON[i], q = POLYGON[(i + 1) % POLYGON.length];
    const L = Math.hypot(q[0] - p[0], q[1] - p[1]), n = Math.max(1, Math.floor(L / STEP)), e = [(q[0] - p[0]) / L, (q[1] - p[1]) / L];
    const pt = (d) => [p[0] + e[0] * d, p[1] + e[1] * d];
    const start = (L - n * STEP) / 2;                                    // centre the run on the side
    for (let k = 0; k < n; k++) out.push({ side: i, k, n, e, pt, d0: start + k * STEP + (STEP - LEN) / 2, len: LEN, gap: (i + k) % 7 === 3 });
  }
  return out;
}
// The signs: on the board nearest the middle of each end side, facing away from the site.
export const SIGNS = SIGN_SIDES.map((side) => {
  const on = boards().filter((b) => b.side === side && !b.gap).sort((x, y) => Math.abs(x.k - (x.n - 1) / 2) - Math.abs(y.k - (y.n - 1) / 2))[0];
  const [s, o] = on.pt(on.d0 + LEN / 2), n = [-on.e[1], on.e[0]];
  const out = inPolygon([s + n[0] * 0.5, o + n[1] * 0.5]) ? [-n[0], -n[1]] : n;
  return { s, o, face: out, side, k: on.k };
});
export function barriers() {
  const out = [];
  for (const { side, k, e, pt, d0, gap } of boards()) {
    if (gap) continue;
    const nrm = [-e[1], e[0]];
    // two planks, each five blocks: red, white, red, white, red
    for (const [b, h] of [[0.42, 0.59], [0.82, 0.99]])
      for (let j = 0; j < 5; j++) out.push(slab(pt(d0 + (j + 0.5) * (LEN / 5)), e, LEN / 10, 0.018, b, h, j % 2 ? WHITE : RED));
    // the galvanized uprights and feet across the line at each
    for (const d of [d0 + 0.05, d0 + LEN - 0.05]) {
      out.push(slab(pt(d), e, 0.022, 0.022, 0.28, 1.05, METAL));
      out.push(slab(pt(d), nrm, 0.27, 0.024, 0, 0.04, METAL));
    }
    // a sign's post, from the top plank to behind the plate's middle
    const sign = SIGNS.find((g) => g.side === side && g.k === k);
    if (sign) out.push(slab([sign.s - sign.face[0] * 0.032, sign.o - sign.face[1] * 0.032], e, 0.018, 0.018, 0.99, SIGN.base + 0.3, METAL));
  }
  return out;
}

// Street lamps (from Google Maps: 52.2377637, 6.8583475 and 52.2380385, 6.8586214), on the
// south-east kerb; each lantern hangs on an arm out over the road (towards -o).
export const LAMPS = [[17.04, 2.96], [-18.62, 2.67]];
export const LAMP = { height: 5.6, arm: 0.95 };
// Where the pigeons settle: patches of road and verge around the site (centre s, o and a radius in
// metres), clear of the De Horst facade (o < -4.6) and the building to the south-west.
export const PATCHES = [[-3.0, 8.6, 1.5], [3.5, 8.3, 2], [10, 7.3, 2], [12.5, 1, 2], [10.6, -3.4, 1]];
export const GROUND_LIMIT = { o: -4.4 };

// Where the figure of Ilya stands: on the verge beside the work zone.
export const PERSON = { s: -3.2, o: 6.2 };

// The illustrative model output for the EngD's third beat.
export const TRAFFIC = { green: "#3ecf6e", orange: "#f59e0b", red: "#ef4444" };
