// The story. The first screen is the dig site on the UT campus, a live 3D map; scrolling plays the
// EngD in three beats in the same scene, then shows where I studied, then travels on. The camera
// follows the scroll position. The map can also be moved (left button) and turned (right button)
// at any time; a button and an arrow lead back. The map loads straight away; the rest when needed.

import { interpolate } from "./camera.js";
import { at, ROAD_BEARING, TRENCH } from "./dig.js";
import { fromRD } from "./rd.js";

const SITE = { center: at(0.2, 1.9), zoom: 21.35, pitch: 58, bearing: ROAD_BEARING + 10 };
const CAMERAS = {
  dig: SITE,
  problem: { ...SITE, zoom: 21.2 },
  evidence: { center: at(TRENCH.s, 2.2), zoom: 22.0, pitch: 48, bearing: ROAD_BEARING },
  model: { center: at(-0.4, 2.1), zoom: 21.85, pitch: 48, bearing: ROAD_BEARING },
  education: { center: fromRD(255280, 473214), zoom: 16.3, pitch: 50, bearing: 8 },
  brittany: { center: [-2.7354, 47.9133], zoom: 12.65, pitch: 40, bearing: -12 },
  philippines: { center: [121.35, 15.85], zoom: 6.35, pitch: 26, bearing: -6 },
  globe: { center: [40, 22], zoom: 1.25, pitch: 0, bearing: 0 },
};
// What the cue at the bottom says is coming after each step.
const NEXT = {
  dig: "my EngD, in three steps", problem: "the evidence", evidence: "the model", model: "where I studied",
  education: "my MSc thesis", brittany: "typhoons and rice", philippines: "the CV", globe: "the CV",
};
// Top-centre section titles for each part of the page.
const TITLES = {
  problem: ["My EngD · University of Twente · 2026–present", "How accurate is KLIC?"],
  evidence: ["My EngD · University of Twente · 2026–present", "How accurate is KLIC?"],
  model: ["My EngD · University of Twente · 2026–present", "How accurate is KLIC?"],
  education: ["Education · University of Twente", "Where I studied"],
  brittany: ["Master's thesis · Brittany · 2024", "Fairness for small fields"],
  philippines: ["510 · Netherlands Red Cross · 2024", "Typhoons and rice"],
};
const SITE_STEPS = 4;                 // dig + the three EngD beats

const steps = [...document.querySelectorAll(".step")].map((el) => ({ el, name: el.dataset.step, cam: CAMERAS[el.dataset.step] }));
const reduced = matchMedia("(prefers-reduced-motion: reduce)").matches;
const nextCue = document.querySelector("[data-next]");
const backBtn = document.querySelector("[data-back]");
const arrow = document.querySelector("[data-arrow]");

let anchors = [], vh = innerHeight;
function measure() {
  vh = innerHeight;
  anchors = steps.map(({ el }) => el.offsetTop + el.offsetHeight / 2 - vh / 2);
}
// Continuous position along the steps: 2.5 is halfway from step 2 to step 3. The camera rests
// for the outer 20% on either side of each anchor.
function position() {
  const y = scrollY;
  if (y <= anchors[0]) return 0;
  for (let i = 0; i < anchors.length - 1; i++) {
    if (y < anchors[i + 1]) {
      const f = (y - anchors[i]) / (anchors[i + 1] - anchors[i]);
      const g = Math.min(1, Math.max(0, (f - 0.2) / 0.6));
      return i + g * g * (3 - 2 * g);
    }
  }
  return anchors.length - 1;
}
function cameraAt(pos) {
  const i = Math.min(Math.floor(pos), steps.length - 1), t = pos - i;
  if (t === 0 || i === steps.length - 1) return { ...steps[i].cam };
  return interpolate(steps[i].cam, steps[i + 1].cam, t);
}

const listeners = new Set();
const state = { pos: 0, step: steps[0].name, cam: steps[0].cam };
const onStory = (fn) => { listeners.add(fn); fn(state); };

// The trail beside the scrollbar: one entry per part of the page (the EngD's three beats share
// one), a line that fills up to where you are, and the cue for what comes next at its foot.
const trail = document.querySelector("[data-trail]");
const items = [...trail.querySelectorAll("ol > li")];
const ITEM = { dig: 0, problem: 1, evidence: 1, model: 1, education: 2, brittany: 3, philippines: 4, globe: 4.5, cv: 5 };
const secTitle = document.querySelector("[data-section-title]");
const secKicker = secTitle?.querySelector(".kicker"), secH2 = secTitle?.querySelector("h2");
const cv = document.getElementById("cv");
function trailAt() {
  const p = position(), i = Math.min(Math.floor(p), steps.length - 1), f = p - i;
  const a = ITEM[steps[i].name], b = i + 1 < steps.length ? ITEM[steps[i + 1].name] : a;
  let at = a + (b - a) * f;
  // past the last step, on into the CV: arrived when its top reaches the middle of the window
  const last = anchors[anchors.length - 1], cvAt = cv.offsetTop - vh * 0.5;
  if (scrollY > last) at = Math.max(at, ITEM.globe + (ITEM.cv - ITEM.globe) * Math.min(1, (scrollY - last) / Math.max(1, cvAt - last)));
  return at;
}
function drawTrail() {
  const at = trailAt(), here = Math.round(at), step = steps[Math.round(position())].name;
  const ol = trail.querySelector("ol"), dot = (li) => li.offsetTop + 13;
  items.forEach((li, k) => { li.classList.toggle("on", k === here); li.classList.toggle("past", k < here); });
  const k0 = Math.floor(at), k1 = Math.min(items.length - 1, k0 + 1), y0 = dot(items[0]);
  const y = dot(items[k0]) + (dot(items[k1]) - dot(items[k0])) * (at - k0);
  ol.style.setProperty("--y0", `${y0}px`);
  ol.style.setProperty("--y1", `${dot(items[items.length - 1])}px`);
  ol.style.setProperty("--fill", `${Math.max(0, y - y0)}px`);
  const beats = ["problem", "evidence", "model"], b = here === ITEM.problem ? beats.indexOf(step) : here > ITEM.problem ? 3 : -1;
  trail.querySelectorAll("[data-beat]").forEach((el, k) => { el.classList.toggle("on", k === b); el.classList.toggle("past", k < b); });
  document.body.classList.toggle("in-cv", here === ITEM.cv);
  nextCue.hidden = here === ITEM.cv;
}
// Clicking an entry (or a beat) scrolls there; a wandered-off map simply follows.
let release = () => {};
function go(name) {
  release();
  const behavior = reduced ? "auto" : "smooth";
  if (name === "cv") cv.scrollIntoView({ behavior });
  else scrollTo({ top: anchors[steps.findIndex((s) => s.name === name)], behavior });
}
trail.addEventListener("click", (e) => {
  const beat = e.target.closest("[data-beat]"), link = e.target.closest("li[data-to] > a");
  if (beat) go(beat.dataset.beat);
  else if (link) { e.preventDefault(); go(link.parentElement.dataset.to); }
});

let raf = 0;
function frame() {
  raf = 0;
  drawTrail();
  const pos = position(), step = steps[Math.round(pos)].name;
  if (pos === state.pos && step === state.step) return;
  state.pos = pos; state.step = step; state.cam = cameraAt(pos);
  const b = document.body.classList;
  const inEngd = pos > 0.5 && pos < SITE_STEPS - 0.82;
  b.toggle("past-dig", pos > 0.5);
  b.toggle("in-engd", inEngd);
  b.toggle("past-site", pos > SITE_STEPS - 0.5);
  for (const s of steps) if (s.el.classList.contains("engd-beat")) s.el.classList.toggle("on", inEngd && s.name === step);
  const titleKey = step === "dig" || b.contains("in-cv") || (step === "model" && !inEngd) ? null : step;
  const engdRise = pos > 0.12 && pos < 0.92;
  const tSpec = engdRise ? TITLES.problem : (titleKey ? TITLES[titleKey] : null);
  if (secTitle) {
    if (tSpec) { secKicker.textContent = tSpec[0]; secH2.textContent = tSpec[1]; }
    if (engdRise) {
      const p = Math.min(1, Math.max(0, (pos - 0.16) / 0.68));
      const ease = 1 - (1 - p) ** 2;
      secTitle.classList.add("rising");
      secTitle.classList.remove("on");
      secTitle.style.setProperty("--title-rise", `${((1 - ease) * 72).toFixed(2)}vh`);
      secTitle.style.setProperty("--title-alpha", `${Math.min(1, p * 1.6).toFixed(3)}`);
    } else {
      secTitle.classList.remove("rising");
      secTitle.style.removeProperty("--title-rise");
      secTitle.style.removeProperty("--title-alpha");
      secTitle.classList.toggle("on", Boolean(tSpec));
    }
  }
  nextCue.querySelector("b").textContent = NEXT[step] ?? "";
  for (const fn of listeners) fn(state);
}
const schedule = () => { if (!raf) raf = requestAnimationFrame(frame); };
addEventListener("scroll", schedule, { passive: true });
addEventListener("resize", () => { measure(); state.pos = -1; schedule(); });
measure(); frame();
addEventListener("load", () => { measure(); state.pos = -1; schedule(); });

// The cue at the bottom scrolls to the next step (skipping the world zoom-out straight into the CV).
nextCue.addEventListener("click", () => {
  const i = Math.round(state.pos) + 1;
  if (i >= anchors.length || steps[i]?.name === "globe") document.getElementById("cv").scrollIntoView({ behavior: reduced ? "auto" : "smooth" });
  else scrollTo({ top: anchors[i], behavior: reduced ? "auto" : "smooth" });
});

// The curtain overlay follows the window at device resolution.
const overlay = document.getElementById("gpr-overlay");
const sizeOverlay = () => { const d = Math.min(devicePixelRatio, 2); overlay.width = overlay.clientWidth * d; overlay.height = overlay.clientHeight * d; };
sizeOverlay();
addEventListener("resize", sizeOverlay);

(async () => {
  if (!webglOk()) { document.body.classList.add("no-map"); return; }
  const { createMap } = await import("./map.js");
  const api = await createMap(document.getElementById("map"), state.cam);
  const { map } = api;
  if (new URLSearchParams(location.search).has("debug")) window.__map = map;

  // Someone moved or turned the map: the story stops steering it. Their next scroll does not
  // scroll; it brings the camera smoothly back to where the story is, and scrolling carries on
  // from there. The button and the arrow do the same.
  let moved = false, returning = false;
  map.on("movestart", (e) => { if (e.originalEvent && !returning) { moved = true; backBtn.hidden = false; } });
  const goBack = () => {
    if (!moved || returning) return;
    moved = false; returning = true;
    backBtn.hidden = true; arrow.hidden = true;
    api.ease(state.cam, state.step, reduced ? 0 : 900);
    map.once("moveend", () => { returning = false; state.pos = -1; schedule(); });
  };
  backBtn.addEventListener("click", goBack);
  // a jump from the trail: drop the wandering, the scroll brings the camera along
  release = () => { if (moved || returning) { moved = false; returning = false; backBtn.hidden = true; arrow.hidden = true; state.pos = -1; } };
  // The scroll gestures that would move the page: used up by the return instead.
  const hold = (e) => { if (moved || returning) { e.preventDefault(); goBack(); } };
  addEventListener("wheel", hold, { passive: false });
  addEventListener("touchmove", hold, { passive: false });
  addEventListener("keydown", (e) => { if (["ArrowDown", "ArrowUp", "PageDown", "PageUp", " ", "Home", "End"].includes(e.key) && !e.target.closest("input, textarea")) hold(e); });
  onStory((s) => {
    if (returning) return;
    if (moved) { goBack(); return; }                 // scrolled some other way (scrollbar, link)
    api.jump(s.cam, s.step);
  });
  // An arrow at the edge of the window points to the story's subject when it is out of sight.
  map.on("move", () => {
    if (!moved) return;
    const c = map.project(state.cam.center), m = 40;
    const out = c.x < -m || c.y < -m || c.x > innerWidth + m || c.y > innerHeight + m;
    arrow.hidden = !out;
    if (!out) return;
    const cx = innerWidth / 2, cy = innerHeight / 2, ang = Math.atan2(c.y - cy, c.x - cx);
    const k = Math.min((innerWidth / 2 - 70) / Math.abs(Math.cos(ang) || 1e-6), (innerHeight / 2 - 70) / Math.abs(Math.sin(ang) || 1e-6));
    arrow.style.transform = `translate(${cx + Math.cos(ang) * k}px, ${cy + Math.sin(ang) * k}px)`;
    arrow.querySelector("i").style.transform = `rotate(${ang}rad)`;
  });
  arrow.addEventListener("click", goBack);
  nextCue.addEventListener("click", (e) => { if (moved || returning) { e.stopImmediatePropagation(); goBack(); } }, { capture: true });

  const [{ createGpr }, { mountSiteUI }, { createFlock }, { createPerson }] = await Promise.all([
    import("./gpr.js"), import("./site-ui.js"), import("./flock.js"), import("./person.js")]);
  const gpr = createGpr(api, overlay, reduced);
  mountSiteUI(api, gpr);
  onStory((s) => gpr.setVisible(s.pos < 0.5));
  // the pigeons, the figure and the site's props share one layer of sprites in the map's 3D scene
  const { createBillboards } = await import("./billboard.js");
  const bb = createBillboards(map);
  import("./props.js").then((m) => m.createProps(bb));
  createFlock(api, document.getElementById("flock"), reduced, gpr, bb).then((flock) => {
    onStory((s) => {
      flock.setActive(s.pos < 4.55);
      flock.setPhase?.(s.pos, s.step);
    });
    // Right-click menu on the top screen to spawn a pigeon (preserves right-click drag-rotate)
    const ctxMenu = document.getElementById("ctx-menu");
    const spawnBtn = ctxMenu?.querySelector("[data-spawn-pigeon]");
    if (ctxMenu && spawnBtn) {
      let rx = 0, ry = 0, spawnLngLat = null;
      const hideMenu = () => { ctxMenu.hidden = true; spawnLngLat = null; };
      const mapEl = map.getContainer();
      mapEl.addEventListener("mousedown", (e) => { if (e.button === 2) { rx = e.clientX; ry = e.clientY; } });
      mapEl.addEventListener("contextmenu", (e) => {
        if (document.body.classList.contains("past-dig")) return;
        if (Math.hypot(e.clientX - rx, e.clientY - ry) > 6) return;
        e.preventDefault();
        const r = mapEl.getBoundingClientRect();
        spawnLngLat = map.unproject([e.clientX - r.left, e.clientY - r.top]);
        ctxMenu.hidden = false;
        const mw = ctxMenu.offsetWidth || 150, mh = ctxMenu.offsetHeight || 40;
        ctxMenu.style.left = `${Math.min(e.clientX, innerWidth - mw - 8)}px`;
        ctxMenu.style.top = `${Math.min(e.clientY, innerHeight - mh - 8)}px`;
      });
      spawnBtn.addEventListener("click", () => { if (spawnLngLat) flock.spawnAt(spawnLngLat); hideMenu(); });
      addEventListener("pointerdown", (e) => { if (!ctxMenu.hidden && !e.target.closest("#ctx-menu")) hideMenu(); });
      addEventListener("scroll", hideMenu, { passive: true });
      addEventListener("keydown", (e) => { if (e.key === "Escape") hideMenu(); });
    }
  });
  createPerson(api, bb).then((person) => onStory((s) => {
    person.setVisible(s.pos < SITE_STEPS - 0.55);
    person.setTalking(s.pos > 0.5 && s.pos < SITE_STEPS - 0.82);
  }));
  import("./brittany.js").then(({ createBrittany }) => {
    const brittany = createBrittany(api);
    onStory((s) => brittany.setActive(s.step === "brittany"));
  });
  import("./philippines.js").then(({ createPhilippines }) => {
    const philippines = createPhilippines(api);
    onStory((s) => philippines.setActive(s.step === "philippines"));
  });
})();
function webglOk() { try { return !!document.createElement("canvas").getContext("webgl2"); } catch { return false; } }

// The GPRo logo on the rail plays its intro once.
import("./gpro-logo.js").then((m) => m.mount(document.querySelector("[data-gpro-logo]"), reduced));

addEventListener("load", () => {
  import("./pigeons.js").then((m) => m.start(document.getElementById("pigeons"), reduced));
});
