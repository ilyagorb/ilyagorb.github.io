// Real BreizhCrops FRH04 (Morbihan, Brittany) agricultural parcels for the Master's thesis slide
// (Gorbunov, Gevaert & Belgiu, 2025; code & results: github.com/ilyagorb/fair_breizhcrops).
// 3-way comparison (Baseline, Best standard, Our method) using the 9-crop test scores from
// results/results.csv (Dataset 6).

export const BRITTANY_CENTER = [-2.73542, 47.91328];
const SMALL_M2 = 6170; // Threshold separating small vs. large fields (0.62 ha)

// Real 13 Brittany crop classes (indexed by official BreizhCrops class ID 0..12)
const CROPS = [
  { name: "barley",           col: "#7b7742" },
  { name: "common wheat",     col: "#998544" },
  { name: "maize",            col: "#4e7d4a" },
  { name: "fodder",           col: "#3b7549" },
  { name: "fallow",           col: "#6e6854" },
  { name: "miscellaneous",    col: "#705f4a" },
  { name: "orchards",         col: "#3c6150" },
  { name: "other cereals",    col: "#82784e" },
  { name: "permanent meadow", col: "#2d6949" },
  { name: "protein crops",    col: "#4b755b" },
  { name: "rapeseed",         col: "#968536" },
  { name: "temporary meadow", col: "#3c7a52" },
  { name: "vegetables",       col: "#6b8048" },
];

// Exact 9-crop test-set results (%) from ilyagorb/fair_breizhcrops/results/results.csv (Dataset 6)
// Fair 3-way comparison: Baseline (raw imbalanced data) vs. Best standard (RO) vs. Our method (RO-DOWCE)
const MODELS = {
  baseline: {
    small: 37.3,
    large: 58.9,
    overall: 55.6,
    gap: -21.6,
    takeaway: "Trained straight on the raw data, where common crops dominate — small parcels lag behind large ones by more than 21 points.",
  },
  standard: {
    small: 46.5,
    large: 67.6,
    overall: 64.5,
    gap: -21.0,
    takeaway: "The best existing approach we tested lifted both small and large parcels strongly, yet the gap between them barely changed.",
  },
  ours: {
    small: 48.6,
    large: 68.2,
    overall: 65.8,
    gap: -19.6,
    takeaway: "Combines rare-crop balancing with extra weight on smaller parcels — lifting both small and large parcels with no trade-off, though testing for statistical significance across varied datasets showed the gain over the best standard method wasn't statistically significant.",
  },
};

function mulberry32(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// Build GeoJSON parcels & longest-edge crop furrows (supports concave/L-shaped real polygons)
export function buildFromBreizhCrops(raw) {
  const rnd = mulberry32(20250617);
  const [lon0, lat0] = raw.center || BRITTANY_CENTER;
  const kx = 111320 * Math.cos((lat0 * Math.PI) / 180);
  const ky = 110574;
  const toM = ([lon, lat]) => [(lon - lon0) * kx, (lat - lat0) * ky];
  const toLL = (x, y) => [lon0 + x / kx, lat0 + y / ky];

  const items = raw.parcels || [];
  const parcels = [];
  const rows = [];

  items.forEach((p, id) => {
    const small = p.a <= SMALL_M2;
    const crop = CROPS[p.c] || CROPS[2];
    const diff = Math.max(0.01, Math.min(0.99, rnd()));

    parcels.push({
      type: "Feature",
      id,
      properties: {
        id,
        area: p.a,
        small,
        diff,
        crop: crop.name,
        cropCol: crop.col,
        ok: 1,
      },
      geometry: { type: "Polygon", coordinates: [p.r] },
    });

    // Longest-edge crop-row furrows with even-odd scanline pairing
    const pts = p.r.map(toM);
    const n = pts.length - 1;
    if (n < 3) return;
    let bestLen = 0, ux = 1, uy = 0;
    for (let e = 0; e < n; e++) {
      const dx = pts[e + 1][0] - pts[e][0];
      const dy = pts[e + 1][1] - pts[e][1];
      const len = Math.hypot(dx, dy);
      if (len > bestLen) { bestLen = len; ux = dx / len; uy = dy / len; }
    }
    const vx = -uy, vy = ux;
    let vMin = Infinity, vMax = -Infinity;
    for (let e = 0; e < n; e++) {
      const v = pts[e][0] * vx + pts[e][1] * vy;
      if (v < vMin) vMin = v;
      if (v > vMax) vMax = v;
    }
    const step = small ? 18 : 30;
    for (let v = vMin + step * 0.6; v < vMax - step * 0.5; v += step) {
      const hits = [];
      for (let e = 0; e < n; e++) {
        const [x1, y1] = pts[e];
        const [x2, y2] = pts[e + 1];
        const d1 = x1 * vx + y1 * vy - v;
        const d2 = x2 * vx + y2 * vy - v;
        if ((d1 <= 0 && d2 > 0) || (d2 <= 0 && d1 > 0)) {
          const t = d1 / (d1 - d2);
          const ix = x1 + t * (x2 - x1);
          const iy = y1 + t * (y2 - y1);
          hits.push(ix * ux + iy * uy);
        }
      }
      hits.sort((a, b) => a - b);
      for (let h = 0; h + 1 < hits.length; h += 2) {
        const u0 = hits[h] + 4;
        const u1 = hits[h + 1] - 4;
        if (u1 - u0 > 16) {
          rows.push({
            type: "Feature",
            properties: { small },
            geometry: {
              type: "LineString",
              coordinates: [
                toLL(u0 * ux + v * vx, u0 * uy + v * vy),
                toLL(u1 * ux + v * vx, u1 * uy + v * vy),
              ],
            },
          });
        }
      }
    }
  });

  return {
    parcels: { type: "FeatureCollection", features: parcels },
    rows: { type: "FeatureCollection", features: rows },
  };
}

export function createBrittany(api) {
  const { map } = api;
  const T = { duration: 450, delay: 0 };
  let active = false;
  let method = "baseline";
  let hoveredId = null;
  let parcels = { type: "FeatureCollection", features: [] };
  let rows = { type: "FeatureCollection", features: [] };

  map.addSource("brittany-parcels", { type: "geojson", data: parcels, promoteId: "id" });
  map.addSource("brittany-rows", { type: "geojson", data: rows });

  map.addLayer({
    id: "brittany-fill", source: "brittany-parcels", type: "fill",
    paint: {
      "fill-color": ["case", ["==", ["get", "ok"], 1], ["get", "cropCol"], "#c93b4b"],
      "fill-opacity": 0, "fill-opacity-transition": T,
    },
  }, "city-buildings");
  map.addLayer({
    id: "brittany-rows", source: "brittany-rows", type: "line",
    paint: { "line-color": "#d6e4d2", "line-width": 0.65, "line-opacity": 0, "line-opacity-transition": T },
  }, "city-buildings");
  map.addLayer({
    id: "brittany-edge", source: "brittany-parcels", type: "line",
    paint: {
      "line-color": ["case", ["==", ["get", "ok"], 1], "#7aa688", "#f87171"],
      "line-width": ["case", ["boolean", ["feature-state", "hover"], false], 2.6, ["case", ["get", "small"], 1.2, 0.8]],
      "line-opacity": 0, "line-opacity-transition": T,
    },
  }, "city-buildings");

  const root = document.querySelector("[data-brittany-demo]");
  const readout = root?.querySelector("[data-parcel-readout]");
  const takeaway = root?.querySelector("[data-takeaway]");
  const smallBar = root?.querySelector("[data-f1-small]");
  const largeBar = root?.querySelector("[data-f1-large]");
  const smallVal = root?.querySelector("[data-f1-small-v]");
  const largeVal = root?.querySelector("[data-f1-large-v]");
  const overallVal = root?.querySelector("[data-overall-score]");
  const gapVal = root?.querySelector("[data-gap-v]");

  function updateParcels() {
    const m = MODELS[method];
    for (const f of parcels.features) {
      const p = f.properties;
      const thresh = (p.small ? m.small : m.large) / 100;
      p.ok = p.diff < thresh ? 1 : 0;
    }
    const src = map.getSource("brittany-parcels");
    if (src) src.setData(parcels);
  }

  function renderHover(p) {
    if (!readout) return;
    if (!p) {
      readout.textContent = "hover a field on the map · red = missed";
      return;
    }
    const ha = (p.area / 10000).toFixed(2);
    const grp = p.small ? "small" : "large";
    const status = p.ok === 1 ? "predicted right" : "missed";
    readout.textContent = `${ha} ha (${grp}) · ${p.crop} · ${status}`;
  }

  function syncUI() {
    updateParcels();
    if (!root) return;
    root.querySelectorAll("[data-method]").forEach((btn) =>
      btn.setAttribute("aria-checked", String(btn.dataset.method === method))
    );
    const m = MODELS[method];
    if (smallBar) smallBar.style.width = `${m.small.toFixed(1)}%`;
    if (largeBar) largeBar.style.width = `${m.large.toFixed(1)}%`;
    if (smallVal) smallVal.textContent = `${m.small.toFixed(1)}%`;
    if (largeVal) largeVal.textContent = `${m.large.toFixed(1)}%`;
    if (overallVal) overallVal.textContent = `${m.overall.toFixed(1)}%`;
    if (gapVal) gapVal.textContent = `−${Math.abs(m.gap).toFixed(1)}%`;
    if (takeaway) takeaway.textContent = m.takeaway;

    if (hoveredId !== null) {
      const f = parcels.features.find((feat) => feat.properties.id === hoveredId);
      if (f) renderHover(f.properties);
    }
  }

  root?.addEventListener("click", (e) => {
    const btn = e.target.closest("[data-method]");
    if (btn && MODELS[btn.dataset.method]) {
      method = btn.dataset.method;
      syncUI();
    }
  });

  map.on("mousemove", (e) => {
    if (!active) return;
    const hit = map.queryRenderedFeatures(e.point, { layers: ["brittany-fill"] })[0];
    const id = hit ? hit.properties.id : null;
    if (hoveredId !== null && hoveredId !== id) {
      map.setFeatureState({ source: "brittany-parcels", id: hoveredId }, { hover: false });
    }
    hoveredId = id;
    if (hit) {
      map.setFeatureState({ source: "brittany-parcels", id }, { hover: true });
      renderHover(hit.properties);
    } else {
      renderHover(null);
    }
  });

  // Load real Brittany parcel slice once and hydrate MapLibre sources
  fetch("assets/brittany-frh04.json")
    .then((r) => (r.ok ? r.json() : null))
    .then((raw) => {
      if (!raw) return;
      const built = buildFromBreizhCrops(raw);
      parcels = built.parcels;
      rows = built.rows;
      const rowSrc = map.getSource("brittany-rows");
      if (rowSrc) rowSrc.setData(rows);
      syncUI();
    })
    .catch(() => {});

  syncUI();

  return {
    setActive(on) {
      if (on === active) return;
      active = on;
      map.setPaintProperty("brittany-fill", "fill-opacity", on ? 0.68 : 0);
      map.setPaintProperty("brittany-rows", "line-opacity", on ? 0.18 : 0);
      map.setPaintProperty("brittany-edge", "line-opacity", on ? 0.85 : 0);
      if (!on && hoveredId !== null) {
        map.setFeatureState({ source: "brittany-parcels", id: hoveredId }, { hover: false });
        hoveredId = null;
      }
    },
  };
}
