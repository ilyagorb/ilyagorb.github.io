// The map: MapLibre reading three static PMTiles files (world to zoom 5, three regions to zoom 9,
// Enschede to zoom 15) through HTTP range requests, so there is no tile server. On top of it, the
// dig site on the UT campus: the graafpolygoon, the KLIC delivery, the props, and what each beat
// of the EngD explainer shows.

import * as maplibregl from "../vendor/maplibre/maplibre-gl.mjs";
import { Protocol } from "../vendor/pmtiles/pmtiles.mjs";
import { MID, UTILS, KAST, POLYGON, TRENCH, TRANSECT, LAMPS, LAMP, TRAFFIC, at, crossAt, clip, lineOf, offsetAt, trenchHits, trenchDims } from "./dig.js";
import { createFences } from "./fences.js";
import { createTrench } from "./trench.js";

const C = {
  water: "#070a0e", earth: "#10151c", green: "#0f1714", road: "#1c2530", major: "#273342", highway: "#34445a",
  building: "#1d2632", border: "#3a4656", label: "#7d8a9b", labelDim: "#56616f", grey: "#4b5563",
};
const fc = (features) => ({ type: "FeatureCollection", features });
const feat = (type, coordinates, properties = {}) => ({ type: "Feature", properties, geometry: { type, coordinates } });

function style() {
  const glyphs = new URL("vendor/fonts/", document.baseURI).href + "{fontstack}/{range}.pbf";
  const tiles = (f) => ({ type: "vector", url: `pmtiles://${new URL(`tiles/${f}.pmtiles`, document.baseURI).href}`, attribution: "© OpenStreetMap · Protomaps" });
  const name = ["coalesce", ["get", "name:en"], ["get", "name"]];
  const layers = [{ id: "bg", type: "background", paint: { "background-color": C.water } }];
  // Each source draws its fills over the coarser one beneath (tiles slimmed by tools/tiles/slim.mjs).
  for (const [src, min] of [["world", 0], ["regions", 6], ["city", 10]]) {
    layers.push({ id: `${src}-earth`, source: src, "source-layer": "earth", type: "fill", minzoom: min, paint: { "fill-color": C.earth } });
    if (src === "city") layers.push({ id: "city-green", source: src, "source-layer": "landuse", type: "fill", paint: { "fill-color": C.green } });
    layers.push({ id: `${src}-water`, source: src, "source-layer": "water", type: "fill", minzoom: min, paint: { "fill-color": C.water } });
  }
  layers.push(
    { id: "world-borders", source: "world", "source-layer": "boundaries", type: "line", maxzoom: 6, paint: { "line-color": C.border, "line-width": 0.7, "line-dasharray": [3, 2] } },
    { id: "regions-borders", source: "regions", "source-layer": "boundaries", type: "line", minzoom: 6, paint: { "line-color": C.border, "line-width": 0.9, "line-dasharray": [3, 2] } },
    { id: "regions-roads", source: "regions", "source-layer": "roads", type: "line", minzoom: 6, maxzoom: 10.5, paint: { "line-color": C.major, "line-width": ["interpolate", ["linear"], ["zoom"], 6, 0.3, 10, 1] } },
    { id: "city-roads", source: "city", "source-layer": "roads", type: "line", minzoom: 10, layout: { "line-cap": "round", "line-join": "round" },
      paint: {
        "line-color": ["match", ["get", "kind"], "highway", C.highway, "major_road", C.major, "path", "#151c25", C.road],
        "line-width": ["interpolate", ["exponential", 2], ["zoom"], 12, ["match", ["get", "kind"], "highway", 2, "major_road", 1.2, 0.5], 21, ["match", ["get", "kind"], "highway", 240, "major_road", 160, "path", 40, 110]],
      } },
    { id: "world-countries", source: "world", "source-layer": "places", type: "symbol", maxzoom: 5,
      layout: { "text-field": name, "text-font": ["Noto Sans Medium"], "text-size": 10, "text-transform": "uppercase", "text-letter-spacing": 0.2, "text-max-width": 7 },
      paint: { "text-color": C.labelDim, "text-halo-color": C.water, "text-halo-width": 1 } },
    { id: "regions-cities", source: "regions", "source-layer": "places", type: "symbol", minzoom: 6, maxzoom: 11,
      layout: { "text-field": name, "text-font": ["Noto Sans Regular"], "text-size": 11 }, paint: { "text-color": C.label, "text-halo-color": C.earth, "text-halo-width": 1.2 } },
  );
  return {
    version: 8, glyphs, projection: { type: "globe" },
    light: { anchor: "map", color: "#d6deef", intensity: 0.28, position: [1.4, 200, 40] },
    sky: { "atmosphere-blend": ["interpolate", ["linear"], ["zoom"], 0, 0.6, 5, 0.25, 7, 0] },
    sources: { world: tiles("world"), regions: tiles("regions"), city: tiles("enschede") },
    layers,
  };
}

// ---- the dig site ----------------------------------------------------------------------------
const CABLE = 0.12;                                                         // a KLIC line's width, in metres
// pixels per metre on the ground at zoom 19, at the site's latitude (Web Mercator, 512 px tiles)
const PPM19 = (512 * 2 ** 19) / (40075016.686 * Math.cos((MID[1] * Math.PI) / 180));
function ring(pts) { const r = pts.map(([s, o]) => at(s, o)); return [[...r, r[0]]]; }
function rect(s0, s1, o0, o1) { return [[at(s0, o0), at(s1, o0), at(s1, o1), at(s0, o1), at(s0, o0)]]; }
function box(s, o, hs, ho) { return rect(s - hs, s + hs, o - ho, o + ho); }


function addSite(map) {
  const t = { duration: 600, delay: 0 }, f = { duration: 250, delay: 0 };
  const src = (id, data, extra = {}) => map.addSource(id, { type: "geojson", data, ...extra });
  // each object as recorded, clipped to the polygon (a line can enter it more than once)
  const line = (u) => {
    const segs = clip(lineOf(u, "rec")).map((seg) => seg.map(([s, o]) => at(s, o)));
    return segs.length ? feat("MultiLineString", segs, { key: u.key, color: u.color, tl: TRAFFIC[u.tl] }) : null;
  };
  src("klic", fc(UTILS.map(line).filter(Boolean)), { promoteId: "key" });
  src("kast", fc([feat("Polygon", box(KAST.s, KAST.o, ...KAST.half), { key: "kast", color: KAST.color })]), { promoteId: "key" });
  src("polygon", fc([feat("Polygon", ring(POLYGON))]));
  // The street lamps: a pole on a plinth, an arm out over the road, and the lantern at its end (a
  // dark hood over lit glass). The light pool on the street is under the lantern.
  const lantern = ([s, o]) => [s, o - LAMP.arm];
  src("lamps", fc(LAMPS.map((p) => feat("Point", at(...lantern(p))))));
  const H = LAMP.height, steel = "#2b3441";
  const lamp = ([s, o]) => {
    const [ls, lo] = lantern([s, o]);
    return [
      feat("Polygon", box(s, o, 0.13, 0.13), { b: 0, h: 0.45, c: "#232a33" }),
      feat("Polygon", box(s, o, 0.06, 0.06), { b: 0, h: H, c: steel }),
      feat("Polygon", box(s, o - LAMP.arm / 2, 0.035, LAMP.arm / 2), { b: H - 0.12, h: H - 0.04, c: steel }),
      feat("Polygon", box(ls, lo, 0.17, 0.3), { b: H - 0.36, h: H - 0.16, c: "#ffe4b0" }),
      feat("Polygon", box(ls, lo, 0.2, 0.34), { b: H - 0.16, h: H - 0.02, c: "#1f262f" }),
    ];
  };
  src("poles", fc(LAMPS.flatMap(lamp)));
  const [t0, t1] = crossAt(TRANSECT.s);
  src("transect", fc([feat("LineString", [at(TRANSECT.s, t0 + 0.3), at(TRANSECT.s, t1 - 0.3)])]));
  src("trench", fc([feat("Polygon", rect(TRENCH.s - TRENCH.w / 2, TRENCH.s + TRENCH.w / 2, TRENCH.o0, TRENCH.o1))]));
  // what the trench finds: each object that runs through it, where it really is, and a staggered,
  // color-matched bracketed connector from its recorded KLIC line to its exposed 3D pipe in the trench
  const inTrench = trenchHits();
  const s0 = TRENCH.s - TRENCH.w / 2, s1 = TRENCH.s + TRENCH.w / 2;
  src("found", fc(inTrench.map((u) => feat("LineString", [at(s0, offsetAt(u, s0, "act")), at(s1, offsetAt(u, s1, "act"))], { color: u.color }))));
  const dimSpecs = trenchDims();
  const TICK = 0.14;
  src("dims", fc(dimSpecs.map((d) => feat("LineString", [at(d.sDim, d.rec), at(d.sDim, d.act)], { color: d.accent }))));
  src("dims-solid", fc(dimSpecs.flatMap((d) => {
    const segs = [
      // end-tick on the recorded KLIC line
      feat("LineString", [at(d.sDim - TICK, d.rec), at(d.sDim + TICK, d.rec)], { color: d.accent }),
    ];
    if (Math.abs(d.sDim - d.sEdge) > 0.05) {
      // leader leg from the staggered dimension lane straight into the exposed 3D pipe edge in the trench
      segs.push(feat("LineString", [at(d.sDim, d.act), at(d.sEdge, d.act)], { color: d.accent }));
      segs.push(feat("LineString", [at(d.sEdge, d.act - 0.12), at(d.sEdge, d.act + 0.12)], { color: d.accent }));
    } else {
      // end-tick directly on the exposed 3D pipe inside the trench
      segs.push(feat("LineString", [at(d.sDim - TICK, d.act), at(d.sDim + TICK, d.act)], { color: d.accent }));
    }
    return segs;
  })));
  src("dims-dots", fc(dimSpecs.flatMap((d) => [
    feat("Point", at(d.sDim, d.rec), { color: d.accent, kind: "rec" }),
    feat("Point", at(d.sEdge, d.act), { color: d.accent, kind: "act" }),
  ])));
  // a veil right above the basemap roads for the rail's highlights: dims the ground without
  // covering either the underground GPR or the KLIC delivery
  src("veil", fc([feat("Polygon", [[[-179, -84], [179, -84], [179, 84], [-179, 84], [-179, -84]]])]));

  const L = (layer) => map.addLayer(layer);
  // The cables are lines of a fixed width in metres, lying on the street like the polygon and the
  // barriers. MapLibre lays a line's stroke on the ground plane, so it is foreshortened like any
  // geometry there at every bearing, pitch and pan; only its width is given in pixels, at the
  // scale of the map's centre, which doubles with each zoom level. A width that doubles with each
  // zoom level is therefore a fixed width on the ground, and stays so as the story zooms between
  // its stops. From zoom 19 in (the dig site is never seen from further) the widths are metric;
  // further out they taper off. `k` scales a width.
  // The widths depend on the zoom only, never on a feature or its state: MapLibre evaluates such a
  // "composite" width per tile at the tile's own zoom, so in a pitched view the farther tiles,
  // loaded at a lower zoom, would draw the same cable thinner, in steps that move as the map turns.
  const metres = (m, k = 1) => ["interpolate", ["exponential", 2], ["zoom"], 16, m * k * PPM19 / 2, 19, m * k * PPM19, 24, m * k * PPM19 * 32];
  const width = (k = 1) => metres(CABLE, k);
  const butt = { "line-cap": "butt", "line-join": "round" };

  // 1. Basemap ground veil & subtle surface pools
  L({ id: "veil", source: "veil", type: "fill", paint: { "fill-color": "#04060a", "fill-opacity": 0, "fill-opacity-transition": f } });
  L({ id: "lamp-glow", source: "lamps", type: "circle", paint: { "circle-color": "#ffcf8a", "circle-blur": 1, "circle-pitch-alignment": "map", "circle-opacity": 0.24,
    "circle-radius": ["interpolate", ["exponential", 2], ["zoom"], 16, 6, 22, 520] } });
  L({ id: "polygon-fill", source: "polygon", type: "fill", paint: { "fill-color": "#ff00ff", "fill-opacity": 0.05 } });

  // 2. Surface 2D site layers (gpr.js inserts "gpr-underground" right before "trench")
  L({ id: "trench", source: "trench", type: "fill", paint: { "fill-color": "#2a2117", "fill-opacity": 0 } });
  const trench = createTrench(map);
  L({ id: "klic-glow", source: "klic", type: "line", layout: butt, paint: { "line-color": ["get", "color"], "line-width": width(4), "line-blur": metres(0.14), "line-opacity": 0, "line-opacity-transition": f } });
  L({ id: "klic-grey", source: "klic", type: "line", layout: butt, paint: { "line-color": C.grey, "line-width": width(), "line-opacity": 0, "line-opacity-transition": t } });
  L({ id: "klic", source: "klic", type: "line", layout: butt, paint: { "line-color": ["get", "color"], "line-width": width(), "line-opacity": 1, "line-opacity-transition": t } });
  // the hovered object, wider, over the delivery (its state sets the opacity, not the width; see above)
  L({ id: "klic-hover", source: "klic", type: "line", layout: butt, paint: { "line-color": ["get", "color"], "line-width": width(1.8), "line-opacity": hoverOpacity(1), "line-opacity-transition": t } });
  L({ id: "klic-dash", source: "klic", type: "line", layout: butt, paint: { "line-color": ["get", "color"], "line-width": width(), "line-dasharray": [2, 2], "line-opacity": 0, "line-opacity-transition": t } });
  L({ id: "klic-tl", source: "klic", type: "line", layout: butt, paint: { "line-color": ["get", "tl"], "line-width": width(1.4), "line-opacity": 0, "line-opacity-transition": t } });
  L({ id: "found", source: "found", type: "line", layout: butt, paint: { "line-color": ["get", "color"], "line-width": width(1.6), "line-opacity": 0, "line-opacity-transition": t } });
  L({ id: "dims", source: "dims", type: "line", layout: { "line-cap": "butt" }, paint: { "line-color": ["get", "color"], "line-width": metres(0.055), "line-dasharray": [2.2, 1.4], "line-opacity": 0, "line-opacity-transition": t } });
  L({ id: "dims-solid", source: "dims-solid", type: "line", layout: { "line-cap": "round" }, paint: { "line-color": ["get", "color"], "line-width": metres(0.048), "line-opacity": 0, "line-opacity-transition": t } });
  L({ id: "dims-dots", source: "dims-dots", type: "circle", paint: {
    "circle-color": ["case", ["==", ["get", "kind"], "rec"], "#0a0e13", ["get", "color"]],
    "circle-stroke-color": ["get", "color"],
    "circle-stroke-width": 2,
    "circle-radius": 4.2,
    "circle-pitch-alignment": "map",
    "circle-opacity": 0, "circle-stroke-opacity": 0,
    "circle-opacity-transition": t, "circle-stroke-opacity-transition": t,
  } });
  L({ id: "polygon", source: "polygon", type: "line", paint: { "line-color": "#ff00ff", "line-width": metres(0.04), "line-opacity": 0.9, "line-opacity-transition": f } });
  L({ id: "transect", source: "transect", type: "line", paint: { "line-color": "#f6a635", "line-width": metres(0.025), "line-dasharray": [2, 3], "line-opacity": 0.75, "line-opacity-transition": f } });

  // 3. Above-ground 3D extrusions, painted over all surface lines so cables never sit on top of fences or buildings
  L({ id: "city-buildings", source: "city", "source-layer": "buildings", type: "fill-extrusion", minzoom: 13.5,
    paint: { "fill-extrusion-color": C.building, "fill-extrusion-height": ["coalesce", ["get", "height"], 9], "fill-extrusion-base": ["coalesce", ["get", "min_height"], 0],
      "fill-extrusion-opacity": 1, "fill-extrusion-opacity-transition": f, "fill-extrusion-vertical-gradient": true } });
  L({ id: "kast", source: "kast", type: "fill-extrusion", paint: { "fill-extrusion-color": "#5a1a1a", "fill-extrusion-height": 1.2, "fill-extrusion-opacity": 1, "fill-extrusion-opacity-transition": f } });
  const fences = createFences(map);
  L({ id: "poles", source: "poles", type: "fill-extrusion", paint: { "fill-extrusion-color": ["get", "c"], "fill-extrusion-height": ["get", "h"], "fill-extrusion-base": ["get", "b"], "fill-extrusion-opacity": 1, "fill-extrusion-opacity-transition": f } });
  return { fences, trench };
}

// What each step of the story shows. Steps not listed show the delivery as it is.
const PHASES = {
  dig: { klic: 1 },
  problem: { grey: 1, klic: "pair" },
  evidence: { dash: "matched", trench: 1, found: 0, dims: 1 },
  model: { tl: 1, trench: 0.35, found: 0 },
};
const PAIR = ["ms", "water"];
const MATCHED = ["ms", "water", "data"];
// the hovered object shows over the delivery, as far as the delivery shows
const hoverOpacity = (o) => ["case", ["boolean", ["feature-state", "hover"], false], o, 0];

// ---- the map ---------------------------------------------------------------------------------
export async function createMap(container, cam) {
  // MapLibre's stylesheet (markers, attribution), loaded with the map rather than up front.
  await new Promise((ok) => { const l = document.createElement("link"); l.rel = "stylesheet"; l.href = "vendor/maplibre/maplibre-gl.css"; l.onload = l.onerror = ok; document.head.append(l); });
  maplibregl.addProtocol("pmtiles", new Protocol().tile);
  const map = new maplibregl.Map({
    container, style: style(), ...cam, padding: padding(),
    attributionControl: { compact: true }, renderWorldCopies: false,
    pixelRatio: Math.min(devicePixelRatio, 2), fadeDuration: 150, maxPitch: 75, maxZoom: 22.5,
    // The scene can be moved (left button) and turned (right button), never zoomed: the page
    // scroll belongs to the story. On touch screens a drag scrolls the page instead.
    scrollZoom: false, boxZoom: false, doubleClickZoom: false, keyboard: false, touchZoomRotate: false, touchPitch: false,
    dragPan: matchMedia("(pointer: fine)").matches, dragRotate: matchMedia("(pointer: fine)").matches,
  });
  await new Promise((r) => map.once("load", r));
  const { fences, trench } = addSite(map);
  container.classList.add("ready");

  const phaseListeners = new Set(), focusListeners = new Set();
  const PHASE_T = { duration: 600, delay: 0 }, FOCUS_T = { duration: 250, delay: 0 };
  let phase = null, focused = null;

  function paintPhase(dur) {
    const p = PHASES[phase ?? "dig"] ?? {};
    const k = focused === "gpr" ? 0.22 : 1;
    const klic = p.klic === "pair" ? ["case", ["in", ["get", "key"], ["literal", PAIR]], k, 0] : (p.klic ?? 0) * k;
    const dash = p.dash === "matched" ? ["case", ["in", ["get", "key"], ["literal", MATCHED]], k, 0.16 * k] : (p.dash ?? 0) * k;
    for (const id of ["klic", "klic-hover", "klic-grey", "klic-dash", "klic-tl", "found", "dims", "dims-solid", "transect"]) {
      map.setPaintProperty(id, "line-opacity-transition", dur);
    }
    map.setPaintProperty("dims-dots", "circle-opacity-transition", dur);
    map.setPaintProperty("dims-dots", "circle-stroke-opacity-transition", dur);
    map.setPaintProperty("trench", "fill-opacity-transition", dur);
    map.setPaintProperty("klic", "line-opacity", klic);
    map.setPaintProperty("klic-hover", "line-opacity", hoverOpacity(klic));
    map.setPaintProperty("klic-grey", "line-opacity", (p.grey ?? 0) * k);
    map.setPaintProperty("klic-dash", "line-opacity", dash);
    map.setPaintProperty("klic-tl", "line-opacity", (p.tl ?? 0) * k);
    for (const key of ["found", "dims"]) map.setPaintProperty(key, "line-opacity", (p[key] ?? 0) * k);
    map.setPaintProperty("dims-solid", "line-opacity", (p.dims ?? 0) * k);
    map.setPaintProperty("dims-dots", "circle-opacity", (p.dims ?? 0) * k);
    map.setPaintProperty("dims-dots", "circle-stroke-opacity", (p.dims ?? 0) * k);
    map.setPaintProperty("trench", "fill-opacity", 0);
    trench.setOpacity((p.trench ?? 0) * k, dur.duration);
    map.setPaintProperty("polygon", "line-opacity", focused === "gpr" ? 0.22 : 0.9);
    const showTransect = !phase || phase === "dig";
    map.setPaintProperty("transect", "line-opacity", showTransect ? (focused ? 0.75 * 0.22 : 0.75) : 0);
  }

  function applyPhase(step) {
    if (step === phase) return;
    phase = step;
    paintPhase(PHASE_T);
    for (const fn of phaseListeners) fn(step);
  }

  // Adaptive zoom across all desktop/laptop/mobile screen sizes (scales smoothly by both width & height
  // relative to a 1440×900 reference so 1280×720 laptops, 1440×900, 1920×1080, and 2560×1440 stay framed).
  const fit = () => {
    const scale = Math.min(innerWidth / 1440, innerHeight / 900);
    return Math.max(-1.3, Math.min(0.45, Math.log2(scale)));
  };
  let pad = padding(), adj = fit(), lastCam = cam;
  const place = (c) => ({ ...c, zoom: c.zoom + adj, padding: pad });
  addEventListener("resize", () => {
    pad = padding(); adj = fit();
    if (lastCam) map.jumpTo(place(lastCam));
  });

  return {
    map,
    jump(c, step) { lastCam = c; map.jumpTo(place(c)); applyPhase(step); },
    ease(c, step, duration = 700) { lastCam = c; map.easeTo({ ...place(c), duration }); if (step) applyPhase(step); },
    onPhase: (fn) => phaseListeners.add(fn),
    onFocus: (fn) => focusListeners.add(fn),
    // The rail: OpenKLIC dims the basemap and above-ground clutter while keeping KLIC + Kast bright;
    // GPRo dims the basemap, surface KLIC lines and 3D structures so the underground scan shines through.
    focus(what) {
      focused = what || null;
      map.setPaintProperty("veil", "fill-opacity", focused ? 0.78 : 0);
      map.setPaintProperty("klic-glow", "line-opacity", focused === "klic" ? 0.5 : 0);
      for (const id of ["city-buildings", "poles"]) {
        if (map.getLayer(id)) map.setPaintProperty(id, "fill-extrusion-opacity", focused ? 0.22 : 1);
      }
      fences.setOpacity(focused ? 0.22 : 1, 250);
      if (map.getLayer("kast")) map.setPaintProperty("kast", "fill-extrusion-opacity", focused === "gpr" ? 0.22 : 1);
      paintPhase(FOCUS_T);
      document.body.dataset.focus = focused || "";
      for (const fn of focusListeners) fn(focused);
    },
  };
}

// Keep the subject clear of the overlays: the intro top-left, the tools and the trail.
function padding() {
  if (innerWidth >= 1340) return { left: Math.min(200, innerWidth * 0.12), top: Math.min(innerHeight * 0.28, 250), right: Math.min(240, innerWidth * 0.16), bottom: 0 };
  if (innerWidth >= 1000) return { left: Math.min(170, innerWidth * 0.11), top: Math.min(innerHeight * 0.28, 220), right: Math.min(220, innerWidth * 0.18), bottom: 0 };
  if (innerWidth > 760) return { left: 0, top: innerHeight * 0.34, right: Math.min(220, innerWidth * 0.24), bottom: Math.min(innerHeight * 0.12, 95) };
  return { left: 0, top: innerHeight * 0.28, right: 0, bottom: innerHeight * 0.38 };
}
