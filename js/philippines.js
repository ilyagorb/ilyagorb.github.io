// Interactive "Typhoons and rice" slide for Luzon, Philippines
// (510 · Netherlands Red Cross internship, with PhilRice; SSRN preprint 6797886).
// Model uses rainfall and terrain flood susceptibility only (no wind speed).

const TRACKS = {
  north: {
    label: "Northern",
    peakRain: 275,
    pts: [
      [124.2, 17.55],
      [123.1, 17.75],
      [122.15, 17.92],
      [121.35, 17.98],
      [120.55, 18.02],
      [119.35, 18.12],
    ],
  },
  central: {
    label: "Central",
    peakRain: 285,
    pts: [
      [124.1, 15.32],
      [122.95, 15.55],
      [121.85, 15.72],
      [120.95, 15.72],
      [120.15, 15.86],
      [118.95, 16.05],
    ],
  },
  south: {
    label: "Southern",
    peakRain: 280,
    pts: [
      [124.95, 13.38],
      [123.95, 13.58],
      [123.05, 13.8],
      [122.05, 14.08],
      [121.15, 14.28],
      [119.65, 14.52],
    ],
  },
};

const SIGMA_KM = 122;        // rainfall swath half-width (km)
const SWEEP_MS = 6800;       // time for storm eye to cross Luzon
const PAUSE_MS = 3200;       // calm dwell at full accumulation before looping
const CYCLE_MS = SWEEP_MS + PAUSE_MS;

function distKm(lon1, lat1, lon2, lat2) {
  const ky = 110.574;
  const kx = 111.32 * Math.cos((((lat1 + lat2) * 0.5) * Math.PI) / 180);
  return Math.hypot((lon2 - lon1) * kx, (lat2 - lat1) * ky);
}

// Interpolate a polyline at normalized parameter u in [0, 1]
function pointOnTrack(pts, u) {
  const clamped = Math.max(0, Math.min(1, u));
  const segs = pts.length - 1;
  const scaled = clamped * segs;
  const i = Math.min(segs - 1, Math.floor(scaled));
  const f = scaled - i;
  const a = pts[i];
  const b = pts[i + 1];
  return [a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f];
}

// Minimum distance (km) from (lon, lat) to the swept sub-polyline [0..u]
function minDistToSweptTrack(pts, u, lon, lat) {
  const clamped = Math.max(0, Math.min(1, u));
  const segs = pts.length - 1;
  const scaled = clamped * segs;
  const lastIdx = Math.min(segs - 1, Math.floor(scaled));
  const lastF = scaled - lastIdx;

  let best = Infinity;
  for (let i = 0; i <= lastIdx; i++) {
    const a = pts[i];
    const bFull = pts[i + 1];
    const b = i === lastIdx
      ? [a[0] + (bFull[0] - a[0]) * lastF, a[1] + (bFull[1] - a[1]) * lastF]
      : bFull;
    // Project onto segment in local km coordinates
    const ky = 110.574;
    const kx = 111.32 * Math.cos((lat * Math.PI) / 180);
    const ax = (a[0] - lon) * kx, ay = (a[1] - lat) * ky;
    const bx = (b[0] - lon) * kx, by = (b[1] - lat) * ky;
    const dx = bx - ax, dy = by - ay;
    const len2 = dx * dx + dy * dy;
    const t = len2 > 1e-6 ? Math.max(0, Math.min(1, -(ax * dx + ay * dy) / len2)) : 0;
    const d = Math.hypot(ax + t * dx, ay + t * dy);
    if (d < best) best = d;
  }
  return best;
}

// Smoothly feathered rotating CCW gradient rings (8 overlapping soft layers, zero hard spiral edges)
function makeSoftRing(centerLon, centerLat, radiusKm, phase, swirlAmp, ecc = 1.05, reverse = false) {
  const steps = 48;
  const ky = 110.574;
  const kx = 111.32 * Math.cos((centerLat * Math.PI) / 180);
  const ring = [];
  for (let i = 0; i <= steps; i++) {
    const t = reverse ? 1 - i / steps : i / steps;
    const a = t * Math.PI * 2;
    // Gentle Northern-Hemisphere CCW rotating asymmetry (+phase rotates CCW)
    const swirl = 1
      + swirlAmp * Math.sin(a * 2 - phase)
      + swirlAmp * 0.55 * Math.cos(a * 3 - phase * 1.25);
    const rot = phase * 0.35;
    const ca = Math.cos(a), sa = Math.sin(a);
    const lx = radiusKm * ecc * swirl * ca;
    const ly = (radiusKm / ecc) * swirl * sa;
    const rx = lx * Math.cos(rot) - ly * Math.sin(rot);
    const ry = lx * Math.sin(rot) + ly * Math.cos(rot);
    ring.push([centerLon + rx / kx, centerLat + ry / ky]);
  }
  return ring;
}

function buildRainSwath(lon, lat, phase) {
  const pulse = 1 + 0.02 * Math.sin(phase * 1.2);
  // 8 concentric softly-stepped gradient layers (band 0 outermost -> band 7 inner eyewall)
  const radii = [225, 192, 160, 130, 102, 76, 54, 36];
  const features = radii.map((r, band) => {
    // Phase lag increases outward so inner rings lead CCW -> subtle smooth rotating vortex feel
    const p = phase * (1.15 - band * 0.04) - (7 - band) * 0.28;
    const amp = 0.03 + (band < 6 ? 0.035 : 0.015);
    const coords = band === 7
      ? [makeSoftRing(lon, lat, r * pulse, p, amp, 1.03, false), makeSoftRing(lon, lat, 13 * pulse, p, 0.01, 1.0, true)]
      : [makeSoftRing(lon, lat, r * pulse, p, amp, 1.06 - band * 0.005, false)];
    return {
      type: "Feature",
      properties: { band },
      geometry: { type: "Polygon", coordinates: coords },
    };
  });
  return { type: "FeatureCollection", features };
}

function formatHa(ha) {
  if (ha >= 1000) return `~${Math.round(ha / 1000).toLocaleString("en-US")}k ha`;
  return `~${Math.round(ha).toLocaleString("en-US")} ha`;
}

export function createPhilippines(api) {
  const { map } = api;
  const reduced = matchMedia("(prefers-reduced-motion: reduce)").matches;
  const T = { duration: 450, delay: 0 };

  let active = false;
  let trackKey = "central";
  let threshold = 30;
  let hoveredId = null;
  let rafId = 0;
  let cycleStart = 0;
  let currentU = reduced ? 1 : 0.12;
  let lastDataPush = 0;

  let provinces = { type: "FeatureCollection", features: [] };

  const emptyFC = { type: "FeatureCollection", features: [] };
  map.addSource("ph-provinces", { type: "geojson", data: provinces, promoteId: "id" });
  map.addSource("ph-track", { type: "geojson", data: emptyFC });
  map.addSource("ph-rain", { type: "geojson", data: emptyFC });
  map.addSource("ph-eye", { type: "geojson", data: emptyFC });

  const beforeLayer = map.getLayer("regions-cities") ? "regions-cities" : "city-buildings";

  map.addLayer({
    id: "ph-fill",
    source: "ph-provinces",
    type: "fill",
    paint: {
      "fill-color": [
        "interpolate", ["linear"], ["coalesce", ["get", "loss"], 0],
        0,  "#141c26",
        10, "#193342",
        22, "#245768",
        32, "#a16228",
        44, "#c93b4b",
        58, "#dc2626",
      ],
      "fill-opacity": 0,
      "fill-opacity-transition": T,
    },
  }, beforeLayer);

  map.addLayer({
    id: "ph-edge",
    source: "ph-provinces",
    type: "line",
    paint: {
      "line-color": [
        "case",
        ["boolean", ["feature-state", "hover"], false],
        "#e6e9ee",
        "#2d3b4d",
      ],
      "line-width": [
        "case",
        ["boolean", ["feature-state", "hover"], false],
        2.2,
        0.8,
      ],
      "line-opacity": 0,
      "line-opacity-transition": T,
    },
  }, beforeLayer);

  // Glowing amber/gold outline for regions exceeding the early-aid trigger threshold
  map.addLayer({
    id: "ph-trigger-glow",
    source: "ph-provinces",
    type: "line",
    paint: {
      "line-color": "#fbbf24",
      "line-width": 6,
      "line-blur": 4.5,
      "line-opacity": 0,
      "line-opacity-transition": T,
    },
  }, beforeLayer);

  map.addLayer({
    id: "ph-trigger-edge",
    source: "ph-provinces",
    type: "line",
    paint: {
      "line-color": "#fbbf24",
      "line-width": 2.1,
      "line-opacity": 0,
      "line-opacity-transition": T,
    },
  }, beforeLayer);

  // Dashed expected storm track
  map.addLayer({
    id: "ph-track",
    source: "ph-track",
    type: "line",
    paint: {
      "line-color": "#7dd3fc",
      "line-width": 1.6,
      "line-dasharray": [3, 3],
      "line-opacity": 0,
      "line-opacity-transition": T,
    },
  }, beforeLayer);

  // Smoothly feathered rotating CCW radial rainfall gradient (8 subtle overlapping bands)
  map.addLayer({
    id: "ph-rain-bands",
    source: "ph-rain",
    type: "fill",
    paint: {
      "fill-color": [
        "interpolate", ["linear"], ["get", "band"],
        0, "#0ea5e9",
        3, "#38bdf8",
        6, "#7dd3fc",
        7, "#bae6fd",
      ],
      "fill-opacity": 0,
      "fill-opacity-transition": T,
    },
  }, beforeLayer);

  map.addLayer({
    id: "ph-eye",
    source: "ph-eye",
    type: "circle",
    paint: {
      "circle-radius": 6.5,
      "circle-color": "#0b1320",
      "circle-stroke-color": "#e0f2fe",
      "circle-stroke-width": 1.8,
      "circle-opacity": 0,
      "circle-stroke-opacity": 0,
      "circle-opacity-transition": T,
      "circle-stroke-opacity-transition": T,
    },
  }, beforeLayer);

  const root = document.querySelector("[data-philippines-demo]");
  const countEl = root?.querySelector("[data-ph-triggered]");
  const areaEl = root?.querySelector("[data-ph-area]");
  const readoutEl = root?.querySelector("[data-ph-readout]");

  function updateTrackLine() {
    const tr = TRACKS[trackKey];
    const src = map.getSource("ph-track");
    if (src) {
      src.setData({
        type: "FeatureCollection",
        features: [{
          type: "Feature",
          properties: {},
          geometry: { type: "LineString", coordinates: tr.pts },
        }],
      });
    }
  }

  function renderHover(p) {
    if (!readoutEl) return;
    if (!p) {
      readoutEl.textContent = "hover a region on the map";
      return;
    }
    const status = p.loss >= threshold ? "aid triggers" : "below trigger";
    readoutEl.textContent = `${p.name} · ${p.rain} mm rain · ${p.loss}% rice loss · ${status}`;
  }

  function evaluateProvinces(u) {
    const tr = TRACKS[trackKey];
    let triggeredCount = 0;
    let atRiskHa = 0;

    for (const f of provinces.features) {
      const p = f.properties;
      const d = minDistToSweptTrack(tr.pts, u, p.lon, p.lat);
      // Rainfall from proximity to the swept track (mm)
      const rain = Math.round(tr.peakRain * Math.exp(-(d * d) / (2 * SIGMA_KM * SIGMA_KM)));
      // Predicted rice loss (%) from rainfall and terrain flood susceptibility only
      const rainDrive = Math.max(0, (rain - 40) / 245);
      const loss = Math.round(Math.min(68, rainDrive * (0.25 + 0.75 * p.vuln) * 56));
      const triggered = loss >= threshold ? 1 : 0;

      p.rain = rain;
      p.loss = loss;
      p.triggered = triggered;

      if (triggered) {
        triggeredCount++;
        atRiskHa += (p.riceHa * loss) / 100;
      }
    }

    const src = map.getSource("ph-provinces");
    if (src) src.setData(provinces);

    if (countEl) {
      countEl.textContent = `${triggeredCount} ${triggeredCount === 1 ? "area" : "areas"} triggered`;
    }
    if (areaEl) {
      areaEl.textContent = `${formatHa(atRiskHa)} at risk`;
    }
    if (hoveredId !== null) {
      const feat = provinces.features.find((f) => f.properties.id === hoveredId);
      if (feat) renderHover(feat.properties);
    }
  }

  function updateStormPosition(u, phase) {
    const tr = TRACKS[trackKey];
    const [lon, lat] = pointOnTrack(tr.pts, u);
    const rainSrc = map.getSource("ph-rain");
    if (rainSrc) rainSrc.setData(buildRainSwath(lon, lat, phase));
    const eyeSrc = map.getSource("ph-eye");
    if (eyeSrc) {
      eyeSrc.setData({
        type: "FeatureCollection",
        features: [{ type: "Feature", properties: {}, geometry: { type: "Point", coordinates: [lon, lat] } }],
      });
    }
  }

  function syncControls() {
    if (!root) return;
    root.querySelectorAll("[data-track]").forEach((btn) =>
      btn.setAttribute("aria-checked", String(btn.dataset.track === trackKey))
    );
    root.querySelectorAll("[data-threshold]").forEach((btn) =>
      btn.setAttribute("aria-checked", String(Number(btn.dataset.threshold) === threshold))
    );
  }

  function tick(now) {
    if (!active) {
      rafId = 0;
      return;
    }
    if (!cycleStart) cycleStart = now;
    const elapsed = (now - cycleStart) % CYCLE_MS;
    const u = elapsed < SWEEP_MS ? elapsed / SWEEP_MS : 1;
    currentU = u;

    const phase = now * 0.0022;
    updateStormPosition(u, phase);

    // Throttle GeoJSON province re-evaluation to ~15 fps while sweeping
    if (now - lastDataPush > 66 || u === 1) {
      evaluateProvinces(u);
      lastDataPush = now;
    }

    rafId = requestAnimationFrame(tick);
  }

  function startAnim(initialU = 0.08) {
    if (reduced) {
      currentU = 1;
      updateStormPosition(1, 0);
      evaluateProvinces(1);
      return;
    }
    cycleStart = performance.now() - initialU * SWEEP_MS;
    lastDataPush = 0;
    if (!rafId) rafId = requestAnimationFrame(tick);
  }

  function stopAnim() {
    if (rafId) {
      cancelAnimationFrame(rafId);
      rafId = 0;
    }
  }

  root?.addEventListener("click", (e) => {
    const trackBtn = e.target.closest("[data-track]");
    if (trackBtn && TRACKS[trackBtn.dataset.track]) {
      trackKey = trackBtn.dataset.track;
      syncControls();
      updateTrackLine();
      if (reduced) {
        currentU = 1;
        updateStormPosition(1, 0);
        evaluateProvinces(1);
      } else {
        // Jump slightly into landfall so rainfall and rice loss respond immediately
        currentU = 0.14;
        cycleStart = performance.now() - currentU * SWEEP_MS;
        lastDataPush = 0;
        updateStormPosition(currentU, performance.now() * 0.0022);
        evaluateProvinces(currentU);
      }
      return;
    }
    const threshBtn = e.target.closest("[data-threshold]");
    if (threshBtn) {
      const val = Number(threshBtn.dataset.threshold);
      if (Number.isFinite(val)) {
        threshold = val;
        syncControls();
        evaluateProvinces(currentU);
      }
    }
  });

  map.on("mousemove", (e) => {
    if (!active) return;
    const hit = map.queryRenderedFeatures(e.point, { layers: ["ph-fill"] })[0];
    const id = hit ? hit.properties.id : null;
    if (hoveredId !== null && hoveredId !== id) {
      map.setFeatureState({ source: "ph-provinces", id: hoveredId }, { hover: false });
    }
    hoveredId = id;
    if (hit) {
      map.setFeatureState({ source: "ph-provinces", id }, { hover: true });
      const feat = provinces.features.find((f) => f.properties.id === id);
      renderHover(feat ? feat.properties : hit.properties);
    } else {
      renderHover(null);
    }
  });

  // Load lightweight Luzon provinces once
  fetch("assets/philippines-luzon.json")
    .then((r) => (r.ok ? r.json() : null))
    .then((gj) => {
      if (!gj || !gj.features) return;
      provinces = gj;
      updateTrackLine();
      evaluateProvinces(currentU);
      updateStormPosition(currentU, 0);
    })
    .catch(() => {});

  updateTrackLine();
  syncControls();

  return {
    setActive(on) {
      if (on === active) return;
      active = on;
      map.setPaintProperty("ph-fill", "fill-opacity", on ? 0.66 : 0);
      map.setPaintProperty("ph-edge", "line-opacity", on ? 0.8 : 0);
      map.setPaintProperty(
        "ph-trigger-glow",
        "line-opacity",
        on ? ["case", ["==", ["get", "triggered"], 1], 0.45, 0] : 0
      );
      map.setPaintProperty(
        "ph-trigger-edge",
        "line-opacity",
        on ? ["case", ["==", ["get", "triggered"], 1], 0.96, 0] : 0
      );
      map.setPaintProperty("ph-track", "line-opacity", on ? 0.48 : 0);
      map.setPaintProperty(
        "ph-rain-bands",
        "fill-opacity",
        on ? ["interpolate", ["linear"], ["get", "band"], 0, 0.045, 3, 0.06, 6, 0.09, 7, 0.16] : 0
      );
      map.setPaintProperty("ph-eye", "circle-opacity", on ? 0.9 : 0);
      map.setPaintProperty("ph-eye", "circle-stroke-opacity", on ? 0.95 : 0);

      if (on) {
        startAnim(0.14);
      } else {
        stopAnim();
        if (hoveredId !== null) {
          map.setFeatureState({ source: "ph-provinces", id: hoveredId }, { hover: false });
          hoveredId = null;
          renderHover(null);
        }
      }
    },
  };
}
