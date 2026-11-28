// GPRo's logo intro, from the GPRo repository (web/src/components/LogoIntro.tsx), without React:
// the cart rolls in over the ground sending short pulses; once it stops, a wavefront goes down and
// each letter lights up when the front reaches it. Click to play it again.

import { AMBER, ANTENNA, GROUND, LETTERS, WAVES, cart } from "./gpro-art.js";

const GHOST = 0.09, CART_FROM = -330, CART = [120, 1720], PING = 1780, PING_R0 = 30, PING_R1 = 430, PING_SPEED = 0.5;
const LIGHT_R = { G: 252, P: 136, R: 141, o: 306 };
const LIGHT_MS = 260, GLOW_MS = 900;
const END = PING + (Math.max(...Object.values(LIGHT_R)) - PING_R0) / PING_SPEED + GLOW_MS;
const clamp01 = (x) => Math.min(1, Math.max(0, x));
const easeOut = (x) => 1 - (1 - clamp01(x)) ** 3;
function arc(r) {
  const a0 = (10 * Math.PI) / 180, a1 = (170 * Math.PI) / 180, { x, y } = ANTENNA;
  return `M${x + r * Math.cos(a0)} ${y + r * Math.sin(a0)}A${r} ${r} 0 0 1 ${x + r * Math.cos(a1)} ${y + r * Math.sin(a1)}`;
}

export function mount(svg, reduce) {
  svg.setAttribute("viewBox", "370 238 795 485");
  svg.setAttribute("fill", AMBER);
  svg.setAttribute("overflow", "visible");
  const keys = Object.keys(LETTERS);
  svg.innerHTML = `<defs><filter id="gpro-glow" x="-30%" y="-60%" width="160%" height="220%"><feGaussianBlur stdDeviation="13"/></filter></defs>
    <path class="g-ground" d="${GROUND}"/>
    <g class="g-cart">${cart()}${WAVES.map((d) => `<path class="g-wave" d="${d}"/>`).join("")}</g>
    <path class="g-ping" d="M0 0" fill="none" stroke="${AMBER}" stroke-width="4" stroke-linecap="round" opacity="0"/>
    ${keys.map((k) => `<path class="g-glow" data-k="${k}" d="${LETTERS[k]}" fill-rule="evenodd" fill="#ffc56b" filter="url(#gpro-glow)" opacity="0"/>`).join("")}
    ${keys.map((k) => `<path class="g-letter" data-k="${k}" d="${LETTERS[k]}" fill-rule="evenodd"/>`).join("")}`;
  const ground = svg.querySelector(".g-ground"), cartG = svg.querySelector(".g-cart"), ping = svg.querySelector(".g-ping");
  const waves = [...svg.querySelectorAll(".g-wave")];
  const letters = Object.fromEntries([...svg.querySelectorAll(".g-letter")].map((e) => [e.dataset.k, e]));
  const glows = Object.fromEntries([...svg.querySelectorAll(".g-glow")].map((e) => [e.dataset.k, e]));

  const frame = (t) => {
    ground.setAttribute("transform", `translate(458 0) scale(${easeOut(t / 650)} 1) translate(-458 0)`);
    const p = clamp01((t - CART[0]) / (CART[1] - CART[0]));
    cartG.setAttribute("transform", `translate(${CART_FROM * (1 - easeOut(p))} 0)`);
    cartG.setAttribute("opacity", String(easeOut(p / 0.3)));
    waves.forEach((el, i) => {
      const phase = (t - CART[0]) / 300 - i * 0.3;
      const pulse = phase < 0 ? 0 : Math.exp(-5 * (phase - Math.floor(phase)));
      const on = easeOut((t - CART[1] - i * 120) / 220);
      el.setAttribute("opacity", String((0.12 + 0.55 * pulse) * (1 - on) + on));
    });
    const r = PING_R0 + (t - PING) * PING_SPEED;
    if (t < PING || r > PING_R1) ping.setAttribute("opacity", "0");
    else { ping.setAttribute("d", arc(r)); ping.setAttribute("opacity", String(0.8 * (1 - (r - PING_R0) / (PING_R1 - PING_R0)) ** 1.3)); }
    for (const k of keys) {
      const t0 = PING + (LIGHT_R[k] - PING_R0) / PING_SPEED;
      letters[k].setAttribute("opacity", String(GHOST + (1 - GHOST) * easeOut((t - t0) / LIGHT_MS)));
      const q = (t - t0) / GLOW_MS;
      glows[k].setAttribute("opacity", String(0.85 * (q <= 0 || q >= 1 ? 0 : q < 0.18 ? q / 0.18 : (1 - (q - 0.18) / 0.82) ** 2)));
    }
  };

  let raf = 0, playing = false;
  const play = () => {
    cancelAnimationFrame(raf);
    if (reduce) { frame(END); playing = false; return; }
    playing = true;
    frame(0);
    let start = 0;
    const tick = (now) => {
      start ||= now;
      const t = now - start;
      frame(Math.min(t, END));
      if (t < END) raf = requestAnimationFrame(tick);
      else playing = false;
    };
    raf = requestAnimationFrame(tick);
  };
  const trigger = svg.closest("[data-tool='gpr']") ?? svg;
  trigger.addEventListener("pointerenter", () => { if (!playing) play(); });
  trigger.addEventListener("focus", () => { if (!playing) play(); });
  frame(END);
}
