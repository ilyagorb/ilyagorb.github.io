// The figure of Ilya, standing on the verge beside the dig site: a pixel-art body in jeans and a
// casual jacket with a photo cut-out head on it, South Park style. The head bobs while he stands;
// hover and he raises a hand and waves, the head bouncing along; click and a short introduction opens.
//
// He is drawn in the map's 3D scene (billboard.js), at his real size, so he scales with distance
// like the barriers and the pigeons and is hidden by what stands in front of him. Each frame is
// composed once into a texture: the body (assets/person.png) in crisp pixels, the head
// (assets/person-head.png) smooth on top at the neck. An invisible button over where he is drawn
// takes the hover, the click and the keyboard focus.

import * as maplibregl from "../vendor/maplibre/maplibre-gl.mjs";
import { personSheet } from "./sprites.js";
import { at, PERSON } from "./dig.js";

const UP = 6;                                                   // texture pixels per body pixel
const SCALE = 1.42;                                             // prominent caricature scale on the verge

const loadImage = (src) => new Promise((ok, fail) => { const i = new Image(); i.onload = () => ok(i); i.onerror = fail; i.src = src; });

export async function createPerson(api, bb) {
  const { map } = api;
  const { img, frame: [FW, FH], feet: [FX, FY], cm: CM, head: HD, anims: A } = await personSheet();
  const headImg = await loadImage(HD.src);

  // the texture he is drawn from, one frame at a time
  const cv = document.createElement("canvas"), ctx = cv.getContext("2d");
  cv.width = FW * UP; cv.height = FH * UP;
  const tex = { img: cv, version: 0 };

  // the hit area
  const el = document.createElement("button");
  el.type = "button";
  el.className = "person";
  el.setAttribute("aria-label", "Ilya: who I am");
  el.innerHTML = `<span class="person-hit"></span><span class="person-tip mono">that's me · click</span>`;
  const hitbox = el.querySelector(".person-hit");
  el.querySelector(".person-tip").style.left = `${(FX / FW) * 100}%`;   // over his head, not the frame's middle
  const marker = new maplibregl.Marker({ element: el, anchor: "bottom", pitchAlignment: "viewport", rotationAlignment: "viewport" }).setLngLat(at(PERSON.s, PERSON.o)).addTo(map);
  // follow where he was drawn: the frame's size on screen, with his feet on the spot
  const rootStyle = document.documentElement.style;
  let lastBox = "", lastPos = "";
  function follow(box, dpr) {
    const x = (box[0] + box[2]) / 2 / dpr;
    const y = (box[1] + (box[3] - box[1]) * 0.24) / dpr;
    const right = box[2] / dpr;
    const posKey = `${x.toFixed(1)}:${y.toFixed(1)}:${right.toFixed(1)}`;
    if (posKey !== lastPos) {
      lastPos = posKey;
      rootStyle.setProperty("--ilya-x", `${x.toFixed(1)}px`);
      rootStyle.setProperty("--ilya-y", `${y.toFixed(1)}px`);
      rootStyle.setProperty("--ilya-right", `${right.toFixed(1)}px`);
    }
    const w = (box[2] - box[0]) / dpr, h = (box[3] - box[1]) / dpr, key = `${w.toFixed(1)}:${h.toFixed(1)}`;
    if (key === lastBox) return;
    lastBox = key;
    hitbox.style.width = `${w}px`; hitbox.style.height = `${h}px`;
    marker.setOffset([(FW / 2 - FX) * (w / FW), (FH - FY) * (h / FH)]);
  }

  // What to show: "stand" (the head bobs on the body), "talk" (gesturing hands + South Park
  // Canadian head-flap), "wave" (the arm comes up over `loop` frames, then waves on a loop),
  // and "lower" (the raise played backwards before returning to talk or stand).
  const still = matchMedia("(prefers-reduced-motion: reduce)");
  const W = A.wave, intro = W.loop ?? 0;
  const mouthY = HD.mouthY ?? 146;
  let anim = "stand", talking = false, aboutOpen = false, t0 = performance.now(), shown = "", raf = 0, visible = true;
  const shouldTalk = () => talking || aboutOpen;

  // Snappy South Park Canadian speech cadence (0..1): ~1.4s bursts of varied syllables + ~0.3s breath pause
  const flapAt = (t) => {
    if (anim !== "talk" || still.matches) return 0;
    const s = Math.floor(t / 42) * 0.042;                         // ~24fps cartoon snap
    const ph = s % 1.75;
    if (ph > 1.44) return 0;
    const env = ph < 0.07 ? ph / 0.07 : ph > 1.36 ? (1.44 - ph) / 0.08 : 1;
    const osc = 0.52 * Math.sin(s * 29.5) + 0.34 * Math.sin(s * 46.2 + 1.1) + 0.24 * Math.sin(s * 18.8 + 2.3) + 0.26;
    const v = env * Math.max(0, Math.min(1, osc * 1.15));
    return Math.round(v * 16) / 16;
  };

  // Varied conversational gesture phrases using the 10 mirrored keyframes in assets/person.png:
  // Each step is [frameIndex, holdMs]. Transitions pass smoothly through mid-lift frames (1, 4, 6)
  // and hold naturally on explanatory poses so he never looks like he is dancing on a loop.
  const PHRASES = [
    [[1, 110], [2, 620], [9, 260], [2, 480], [3, 880], [1, 120], [0, 560]],
    [[4, 110], [5, 760], [4, 120], [0, 420], [1, 110], [3, 920], [1, 120], [0, 580]],
    [[1, 110], [3, 860], [2, 540], [1, 120], [0, 640]],
    [[4, 110], [5, 680], [4, 110], [0, 480], [1, 110], [2, 620], [9, 240], [1, 120], [0, 560]],
    [[6, 120], [7, 740], [8, 320], [7, 460], [6, 120], [0, 660]],
  ];
  let phraseIdx = 0, stepIdx = 0, stepUntil = 0, talkFrame = 0;
  function talkFrameAt(t) {
    if (still.matches || !A.talk) return 0;
    if (stepUntil === 0) {
      phraseIdx = Math.floor(Math.random() * PHRASES.length);
      stepIdx = 0;
      talkFrame = PHRASES[phraseIdx][0][0];
      stepUntil = t + PHRASES[phraseIdx][0][1];
      return talkFrame;
    }
    if (t >= stepUntil) {
      stepIdx++;
      if (stepIdx >= PHRASES[phraseIdx].length) {
        // Pick a different phrase so gestures feel varied and unscripted
        phraseIdx = (phraseIdx + 1 + Math.floor(Math.random() * (PHRASES.length - 1))) % PHRASES.length;
        stepIdx = 0;
      }
      const [f, ms] = PHRASES[phraseIdx][stepIdx];
      talkFrame = Math.min(f, A.talk.frames - 1);
      // Slight natural timing jitter on holds (keep short transition frames crisp)
      const jitter = ms > 200 ? 0.85 + Math.random() * 0.3 : 1;
      stepUntil = t + ms * jitter;
    }
    return talkFrame;
  }

  const frameAt = (t) => {
    t = Math.max(t, t0);                                        // a frame's timestamp can precede the last set()
    if (anim === "wave") {
      const i = Math.floor((t - t0) / W.ms);
      return ["wave", i < intro ? i : intro + ((i - intro) % (W.frames - intro)), 0];
    }
    if (anim === "lower") {
      const i = intro - 1 - Math.floor((t - t0) / W.ms);
      if (i >= 0) return ["wave", i, 0];
      anim = shouldTalk() && A.talk ? "talk" : "stand"; t0 = t; stepUntil = 0;
    }
    if (anim === "talk" && A.talk) {
      return ["talk", talkFrameAt(t), flapAt(t)];
    }
    return ["stand", still.matches ? 0 : Math.floor((t - t0) / A.stand.ms) % A.stand.frames, 0];
  };
  let cur = ["stand", 0, 0];
  function paint() {
    const [name, f, flap] = cur, key = `${name}:${f}:${flap}`;
    if (key === shown) return;
    shown = key;
    const a = A[name], body = f % (a.bodies ?? a.frames), [hx, hy, tilt] = a.head[f];
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, cv.width, cv.height);
    ctx.imageSmoothingEnabled = false;                          // the body: whole pixels
    ctx.drawImage(img, body * FW, a.row * FH, FW, FH, 0, 0, cv.width, cv.height);
    // the head, smooth, its chin on the neck, offset (cm) and tilted (degrees clockwise) per frame
    const s = (HD.cm / CM) * UP;
    const dx0 = -HD.anchor[0] * s, dy0 = -HD.anchor[1] * s, dw = headImg.width * s, dh = headImg.height * s;
    ctx.imageSmoothingEnabled = true; ctx.imageSmoothingQuality = "high";
    if (flap > 0.05) {
      // South Park Canadian split: lower jaw anchored on neck, dark mouth cavity, upper head lifts & tilts back
      const lowerH = headImg.height - mouthY;
      const lift = flap * 16;                                   // photo-pixels straight up
      ctx.save();
      ctx.translate((HD.neck[0] + (hx * 0.15) / CM) * UP, (HD.neck[1] - (hy * 0.15) / CM) * UP);
      ctx.rotate(((tilt * 0.25) * Math.PI) / 180);
      // 1. lower half (lower lip + beard)
      ctx.drawImage(headImg, 0, mouthY, headImg.width, lowerH, dx0, dy0 + mouthY * s, dw, lowerH * s);
      // 2. dark open-mouth interior behind the gap, inset inside the cheeks
      const mInset = 18, mW = headImg.width - mInset * 2;
      ctx.fillStyle = "#160e12";
      ctx.fillRect(dx0 + mInset * s, dy0 + (mouthY - lift - 2) * s, mW * s, (lift + 4) * s);
      // 3. upper half (eyes, nose, upper lip/teeth) lifted up and tilted back
      ctx.translate(0, dy0 + (mouthY - lift) * s);
      ctx.rotate(((tilt * 0.75 - flap * 6) * Math.PI) / 180);
      ctx.drawImage(headImg, 0, 0, headImg.width, mouthY, dx0, -mouthY * s, dw, mouthY * s);
      ctx.restore();
    } else {
      ctx.translate((HD.neck[0] + hx / CM) * UP, (HD.neck[1] - hy / CM) * UP);
      ctx.rotate((tilt * Math.PI) / 180);
      ctx.drawImage(headImg, dx0, dy0, dw, dh);
    }
    tex.version++;
    bb.repaint();
  }
  const loop = (t) => { cur = frameAt(t); paint(); raf = visible ? requestAnimationFrame(loop) : 0; };
  const run = () => { if (!raf && visible) raf = requestAnimationFrame(loop); };
  const set = (a) => {
    const t = performance.now();
    if (a === "wave") {
      if (anim === "wave") return;
      // from part-way down, carry on up from the same frame
      const from = anim === "lower" && cur[0] === "wave" ? cur[1] : 0;
      anim = "wave"; t0 = t - from * W.ms;
    } else if (anim === "wave") {
      const i = Math.max(0, Math.floor((t - t0) / W.ms));
      anim = "lower"; t0 = t - (intro - 1 - Math.min(i, intro - 1)) * W.ms;   // lower from the frame he has reached
    }
    run();
  };
  paint();

  // in the scene: his shadow, and him, 1 texture pixel = CM/UP centimetres
  bb.add({
    collect() {
      if (!visible) return [];
      const dim = document.body.dataset.focus === "klic" || document.body.dataset.focus === "gpr" ? 0.18 : 1, p = [PERSON.s, PERSON.o, 0];
      return [
        { kind: "shadow", p, rx: 0.3 * SCALE, ry: 0.12 * SCALE, alpha: 0.4 * dim },
        { kind: "sprite", src: tex, smooth: true, p, rect: [0, 0, cv.width, cv.height], anchor: [FX * UP, FY * UP], mpt: (CM / 100 / UP) * SCALE, flip: false, alpha: dim },
      ];
    },
    after(cam, items) { const s = items?.find((it) => it.kind === "sprite"); if (s?.box) follow(s.box, cam.W / map.getCanvas().clientWidth); },
  });

  let hovered = false;
  const syncHover = () => {
    if (shouldTalk()) return;
    set(hovered || el.matches(":focus-visible") ? "wave" : "stand");
  };
  el.addEventListener("pointerenter", () => { hovered = true; syncHover(); });
  el.addEventListener("pointerleave", () => { hovered = false; syncHover(); });
  el.addEventListener("pointercancel", () => { hovered = false; syncHover(); });
  el.addEventListener("focus", syncHover);
  el.addEventListener("blur", syncHover);
  addEventListener("blur", () => { hovered = false; syncHover(); });
  for (const ev of ["mousedown", "touchstart", "pointerdown"]) el.addEventListener(ev, (e) => { if (!talking) e.stopPropagation(); });
  run();

  // the introduction (only on the first screen, not while explaining the EngD)
  const card = document.getElementById("about");
  const open = (on) => {
    aboutOpen = Boolean(on);
    card.hidden = !aboutOpen;
    el.setAttribute("aria-expanded", String(aboutOpen));
    if (aboutOpen) {
      card.querySelector("button").focus({ preventScroll: true });
      if (A.talk) { anim = "talk"; t0 = performance.now(); stepUntil = 0; }
    } else if (!talking && anim === "talk") {
      anim = "stand"; t0 = performance.now();
      syncHover();
    }
    run();
  };
  el.addEventListener("click", (e) => { if (talking) return; e.stopPropagation(); open(card.hidden); });
  card.querySelector("button").addEventListener("click", () => { open(false); });
  // Clicking outside the "Hi, I'm Ilya" dialog closes it cleanly without letting the click throw seeds on the map.
  let suppressNextClick = false;
  addEventListener("pointerdown", (e) => {
    if (!aboutOpen || e.target.closest("#about") || e.target.closest(".person")) return;
    suppressNextClick = true;
    open(false);
    e.stopPropagation();
  }, { capture: true });
  for (const ev of ["mouseup", "click"]) {
    addEventListener(ev, (e) => {
      if (!suppressNextClick) return;
      if (ev === "click") suppressNextClick = false;
      e.stopPropagation();
      e.preventDefault();
    }, { capture: true });
  }
  addEventListener("keydown", (e) => { if (e.key === "Escape" && !card.hidden) { open(false); if (!talking) el.focus({ preventScroll: true }); } });
  return {
    setVisible(v) {
      el.style.visibility = v ? "" : "hidden";
      visible = v;
      bb.repaint();
      if (v) run();
      if (!v) open(false);
    },
    setTalking(on) {
      talking = Boolean(on);
      el.disabled = talking;
      el.tabIndex = talking ? -1 : 0;
      el.style.pointerEvents = talking ? "none" : "";
      if (talking) {
        if (!card.hidden) open(false);
        if (document.activeElement === el) el.blur();
        if (A.talk && anim !== "talk") { anim = "talk"; t0 = performance.now(); stepUntil = 0; }
      } else if (!aboutOpen && anim === "talk") {
        anim = "stand"; t0 = performance.now();
      }
      run();
    },
  };
}
