// What sits on top of the dig site: the IMKL card when hovering a KLIC object, the pointer's
// position in RD New, the labels that stand on the ground ("accuracy: ?", the measured
// deviations), and the right rail, whose logos light up their part of the scene.

import * as maplibregl from "../vendor/maplibre/maplibre-gl.mjs";
import { UTILS, KAST, TRAFFIC, at, offsetAt, trenchDims } from "./dig.js";
import { toRD, fromRD } from "./rd.js";

const fmt = (v) => v.toLocaleString("en-GB", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);

const PRED = {
  green: ["{< 1 m}", "within 1 m"],
  orange: ["{< 1 m, > 1 m}", "uncertain"],
  red: ["{> 1 m}", "more than 1 m"],
};

function card(obj) {
  const rows = Object.entries(obj.attrs).map(([k, v]) => `<tr><th>${k}</th><td>${esc(v)}</td></tr>`).join("");
  const pred = obj.tl && PRED[obj.tl]
    ? `<tr class="pred" style="--p:${TRAFFIC[obj.tl]}"><th>modelPrediction</th><td><em>${esc(PRED[obj.tl][0])}</em><span>${esc(PRED[obj.tl][1])}</span></td></tr>`
    : "";
  const note = obj.tl
    ? "Fictional KLIC delivery · illustrative model prediction. Scroll ↓ for the EngD."
    : "Fictional KLIC delivery example.";
  return `<header><i style="--c:${obj.color}"></i><b>${obj.class}</b><span>${obj.thema}</span></header>
    <table>${rows}${pred}</table>
    <p class="mono">${note}</p>`;
}

export function mountSiteUI(api, gpr) {
  const { map } = api;
  const box = map.getContainer();
  const tip = document.createElement("div");
  tip.className = "imkl-card";
  tip.hidden = true;
  document.body.append(tip);
  const readout = document.querySelector("[data-rd]");
  let hovered = null;

  const setHover = (key) => {
    if (key === hovered) return;
    if (hovered) map.setFeatureState({ source: hovered === "kast" ? "kast" : "klic", id: hovered }, { hover: false });
    hovered = key;
    if (key) map.setFeatureState({ source: key === "kast" ? "kast" : "klic", id: key }, { hover: true });
  };

  map.on("mousemove", (e) => {
    const [x, y] = toRD(e.lngLat.lng, e.lngLat.lat);
    const depth = gpr?.depthAt(e.point.x, e.point.y);
    readout.textContent = depth != null ? `RD  x ${fmt(x)}  y ${fmt(y)}  ·  ${depth.toFixed(2)} m below the surface` : `RD  x ${fmt(x)}  y ${fmt(y)}`;
    const hits = map.queryRenderedFeatures([[e.point.x - 6, e.point.y - 6], [e.point.x + 6, e.point.y + 6]], { layers: ["klic", "klic-grey", "klic-dash", "klic-tl", "kast"] });
    const f = hits[0];
    if (!f) { setHover(null); tip.hidden = true; box.style.cursor = ""; return; }
    const key = f.properties.key, obj = key === "kast" ? KAST : UTILS.find((u) => u.key === key);
    if (key !== hovered) tip.innerHTML = card(obj);
    setHover(key);
    tip.hidden = false;
    box.style.cursor = "help";
    const r = box.getBoundingClientRect(), w = tip.offsetWidth, h = tip.offsetHeight;
    let left = r.left + e.point.x + 18, top = r.top + e.point.y + 18;
    if (left + w > innerWidth - 12) left = r.left + e.point.x - w - 18;
    if (top + h > innerHeight - 12) top = innerHeight - h - 12;
    tip.style.transform = `translate(${Math.round(left)}px, ${Math.round(top)}px)`;
  });
  map.on("mouseout", () => { setHover(null); tip.hidden = true; });

  // Labels that stand upright on a short leader line and keep their size, pointing at a spot.
  const pin = (html, lngLat, cls) => {
    const el = document.createElement("div");
    el.className = `pin ${cls}`;
    el.innerHTML = `<div class="pin-text">${html}</div><i></i>`;
    return new maplibregl.Marker({ element: el, anchor: "bottom", pitchAlignment: "viewport", rotationAlignment: "viewport" }).setLngLat(lngLat).addTo(map);
  };
  // "accuracy: ?" on the pair of objects singled out in the first beat
  const pair = [["ms", -3.0], ["water", 0.5]].map(([k, s]) => { const u = UTILS.find((x) => x.key === k); return pin(`<span>${u.class}</span><b>accuracy: ?</b>`, at(s, offsetAt(u, s, "rec")), "ask"); });
  // the measured deviations in the trench, for the second beat; staggered in s and color-matched
  const dims = trenchDims().map((d) => {
    const m = pin(`${d.dist.toFixed(1)} m`, at(d.sDim, (d.rec + d.act) / 2), "dim");
    const el = m.getElement();
    el.style.setProperty("--c", d.accent);
    el.querySelector("i").style.height = "18px";
    return m;
  });
  // Education: where the BSc and the MSc were, on the campus.
  const edu = [[255645, 473193, "BSc Civil Engineering", "De Horst"], [255216, 473224, "MSc Spatial Engineering", "Langezijds · ITC"]]
    .map(([x, y, what, where]) => pin(`<b>${what}</b><span>${where}</span>`, fromRD(x, y), "edu"));
  const show = (ms, on) => ms.forEach((m) => m.getElement().classList.toggle("on", on));
  api.onPhase((step) => { show(pair, step === "problem"); show(dims, step === "evidence"); show(edu, step === "education"); });

  // The rail: hovering a tool fades everything that is not that tool.
  for (const el of document.querySelectorAll("[data-tool]")) {
    const on = (v) => { api.focus(v ? el.dataset.tool : null); if (el.dataset.tool === "gpr") gpr?.highlight(v); };
    el.addEventListener("pointerenter", () => on(true));
    el.addEventListener("pointerleave", () => on(false));
    el.addEventListener("focus", () => on(true));
    el.addEventListener("blur", () => on(false));
  }
}
