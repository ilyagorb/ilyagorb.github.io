// The pigeons in the CV section. They live on the bottom edge and on side perches along the left
// and right margins of the CV, scrolling with the page. The first time the CV comes into view they
// fly in — some to the bottom edge, others onto open side perches — and they stay in the CV rather
// than flying off-screen. Every perch holds at most one pigeon (a bird never flies to a perch that
// already has a pigeon on it or heading for it).
//
// On the ground edge they stroll, trot, run, bow to each other, trade quick jabs (with the loser
// sprinting away or flying up to an open perch), and flutter up to empty perches. Click anywhere in
// the CV to drop seed: it falls to the bottom edge and both ground and perched birds swoop down.
// Come close with the pointer (on the ground or on a perch) and they bow at you.

import { pigeonSheets, plumage } from "./sprites.js";

const S = 2;                       // CSS pixels per sprite pixel
const N = 7;                       // pigeons shared between the bottom edge and left perches
const ROOM = 50;                   // room a ground bird likes around it, in CSS pixels (not around food)
const WALK = 0.9, TROT = 1.45, HURRY = 1.9, RUN = 2.65; // CSS pixels per step (30 steps a second)
const FLY_OVER = 140;              // seed further than this on the ground: fly
const rand = (a, b) => a + Math.random() * (b - a);
const clamp = (x, a, b) => Math.min(b, Math.max(a, x));

export async function start(canvas) {
  const sheet = await pigeonSheets(), sheets = sheet.sheets;
  const [FW, FH] = sheet.frame, [FX, FY] = sheet.feet, A = sheet.anims;
  const anim = (name) => A[name] ?? A[{ takeoff: "fly", glide: "fly", land: "stand" }[name]] ?? A.stand;
  const host = document.getElementById("cv");
  const inner = host.querySelector(".cv-inner");
  host.append(canvas);
  const ctx = canvas.getContext("2d");
  let W = 0, H = 0, perches = [];

  const groundY = () => H * S - 2;
  const x0 = () => 24, x1 = () => host.clientWidth - 24;
  const birdY = (b) => (b.flight ? b.y : b.perch ? b.perch.y : groundY());

  // Build side perches along the left margin beside .cv-inner.
  function buildPerches() {
    const prev = new Map(perches.map((p) => [p.id, p]));
    const h = host.offsetHeight;
    const hr = host.getBoundingClientRect(), ir = inner ? inner.getBoundingClientRect() : hr;
    const leftSpace = ir.left - hr.left;
    const next = [];
    const heads = [...host.querySelectorAll("[data-perch]")];
    const ys = heads.length
      ? heads.map((el) => Math.round(el.getBoundingClientRect().top - hr.top + 18))
      : [Math.round(h * 0.18), Math.round(h * 0.36), Math.round(h * 0.54), Math.round(h * 0.72), Math.round(h * 0.86)];
    if (leftSpace >= 68) {
      const pwL = clamp(leftSpace - 44, 38, 46);                 // compact single-bird perch (no walking room)
      ys.forEach((baseY, idx) => {
        const yL = clamp(baseY + (idx % 2 ? 14 : -6), 72, h - 78);
        const idL = `L${idx}`, pL = prev.get(idL) ?? { id: idL, side: -1 };
        pL.x0 = 0; pL.x1 = Math.round(pwL); pL.y = yL;
        next.push(pL);
      });
    }
    perches = next;
    // Keep any perched bird centered on its perch if the viewport resized
    const valid = new Set(perches);
    for (const b of birds) {
      if (b.perch && !valid.has(b.perch)) {
        b.perch = null;
        if (!b.away && !b.flight) { b.x = clamp(b.x, x0(), x1()); b.y = groundY(); }
      } else if (b.perch) {
        b.x = (b.perch.x0 + b.perch.x1) / 2;
        b.y = b.perch.y;
      }
      if (b.flight?.toPerch && !valid.has(b.flight.toPerch)) {
        b.flight.toPerch = null;
        b.flight.toY = groundY();
      }
    }
  }

  const resize = () => {
    const w = host.clientWidth, h = host.offsetHeight;
    if (Math.floor(w / S) !== W || Math.floor(h / S) !== H) {
      W = canvas.width = Math.floor(w / S); H = canvas.height = Math.floor(h / S);
      canvas.style.width = `${W * S}px`; canvas.style.height = `${H * S}px`;
      ctx.imageSmoothingEnabled = false;
    }
    buildPerches();
    wake();
  };

  // Live while any of the CV is on screen; pause only once out of sight entirely.
  const inView = () => { const r = host.getBoundingClientRect(); return r.top < innerHeight && r.bottom > 0; };

  const now = () => performance.now();
  const play = (b, name, loops = Infinity, rate = 1) => { b.anim = name; b.t0 = now(); b.loops = loops; b.rate = rate; };
  const done = (b) => (now() - b.t0) * b.rate >= anim(b.anim).ms * anim(b.anim).frames * b.loops;

  const birds = [], seeds = [];
  const onGround = (o) => !o.away && !o.flight && !o.perch;
  const perchTaken = (p, self) => birds.some((o) => o !== self && !o.away && (o.perch === p || o.flight?.toPerch === p));
  const openPerch = (self, avoid = null) => {
    if (self.perch) return null; // never fly straight up/down along the same left wall
    const freeList = perches.filter((p) => {
      if (p === avoid || perchTaken(p, self)) return false;
      if (!self.away) return Math.abs(perchSpotX(p) - self.x) >= 130;
      return true;
    });
    return freeList.length ? freeList[Math.floor(Math.random() * freeList.length)] : null;
  };
  const perchSpotX = (p) => (p.x0 + p.x1) / 2;

  const roomOf = (b, t = now()) => {
    if (b.act === "eat" || b.seed) return 14;
    if (b.crumbX != null && t < b.crumbUntil) {
      const u = clamp(1 - (b.crumbUntil - t) / (b.crumbDur || 4500), 0, 1);
      return 14 + (ROOM - 14) * u * u * (3 - 2 * u);
    }
    return ROOM;
  };
  const freeGround = (x, self, room = ROOM) => birds.every((o) => {
    if (o === self || o.away) return true;
    if (o.flight) return o.flight.toPerch != null || Math.abs(o.flight.toX - x) >= room;
    return o.perch != null || Math.abs(o.x - x) >= room;
  });
  const crowded = (b, t = now()) => birds.find((o) => o !== b && o !== b.partner && onGround(o) && Math.abs(o.x - b.x) < (roomOf(b, t) + roomOf(o, t)) * 0.5);
  const aheadBird = (b, dir, range = ROOM * 1.25) => {
    if (!dir) return null;
    let best = null, bd = Infinity;
    for (const o of birds) {
      if (o === b || o === b.partner || !onGround(o)) continue;
      const d = (o.x - b.x) * dir;
      if (d > -4 && d < range && d < bd) { bd = d; best = o; }
    }
    return best;
  };
  function freeNear(x, self, room = ROOM) {
    for (let k = 0; k < 80; k++) {
      const c = clamp(x + (k % 2 ? 1 : -1) * Math.ceil(k / 2) * 6, x0(), x1());
      if (freeGround(c, self, room)) return c;
    }
    return null;
  }
  function rememberCrumb(b, x, t, fresh = false, dur = null) {
    if (b.crumbX == null || fresh) b.crumbDur = dur ?? rand(3000, 5800);
    b.crumbX = x; b.crumbUntil = t + b.crumbDur;
  }
  function clearSocial(b) {
    if (b.partner) {
      const p = b.partner; b.partner = null;
      if (p.partner === b) {
        p.partner = null;
        if (p.act === "court" || p.act === "spar" || (p.act === "courted" && p.soc?.phase !== "evade")) {
          p.soc = null; p.act = "idle"; p.goal = null; play(p, "stand");
        }
      }
    }
    b.soc = null;
  }
  const availGround = (b) => onGround(b) && !b.seed && ["idle", "walk", "peck", "look", "preen"].includes(b.act);
  function startPreen(b, t, long = false) {
    if (t < b.calmAfter) return;
    clearSocial(b); b.goal = null;
    b.preenUntil = long ? t + rand(8500, 15500) : t + rand(1100, 2200);
    b.preenPause = 0; b.preenJoin = Infinity;
    b.act = "preen";
    play(b, "preen", long ? (Math.random() < 0.5 ? 1 : 2) : 1, rand(0.92, 1.08));
    if (long) {
      // Contagious flock preening: nearby calm birds catch on with a natural stagger
      for (const o of birds) {
        if (o === b || o.away || o.flight || o.seed || o.preenUntil > t || t < o.calmAfter) continue;
        if (!["idle", "walk", "look", "peck"].includes(o.act)) continue;
        if (Math.hypot(o.x - b.x, birdY(o) - birdY(b)) < 360 && Math.random() < 0.78) {
          o.preenJoin = Math.min(o.preenJoin, t + rand(700, 2800));
        }
      }
    }
  }
  function stepPreen(b, t) {
    if (b.preenUntil <= 0) return false;
    if (t >= b.preenUntil && (b.anim !== "preen" || done(b))) {
      b.preenUntil = 0; b.preenPause = 0; b.act = "idle"; b.next = t + rand(500, 1800); play(b, "stand");
      return false;
    }
    if (b.anim === "preen") {
      if (done(b)) {
        // Natural pause between preening bouts: stand or glance round, never compulsive
        b.preenPause = t + rand(900, 2300);
        play(b, Math.random() < 0.45 ? "look" : "stand", 1);
      }
      return true;
    }
    if (t >= b.preenPause) {
      if (Math.random() < 0.25) b.dir = -b.dir;
      play(b, "preen", Math.random() < 0.6 ? 1 : 2, rand(0.92, 1.08));
    } else if (b.anim === "look" && done(b)) {
      play(b, "stand");
    }
    return true;
  }

  function startLoaf(b, t) {
    if (t < b.calmAfter) return;
    clearSocial(b); b.goal = null; b.preenUntil = 0; b.preenJoin = Infinity;
    b.act = "loaf"; b.loafUntil = t + (b.perch ? rand(8e3, 18e3) : rand(8e3, 16e3));
    play(b, "loaf");
  }

  // They start off-screen and fly in the first time the CV comes into view, then never leave.
  const sexes = Array.from({ length: N }, (_, i) => (i < N / 2 ? "M" : "F"));
  for (let i = N - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [sexes[i], sexes[j]] = [sexes[j], sexes[i]]; }
  const maleIdxs = sexes.map((s, i) => (s === "M" ? i : -1)).filter((i) => i >= 0);
  const bossCount = Math.random() < 0.5 ? 2 : 3;
  const bossSet = new Set(maleIdxs.slice(0, bossCount));
  for (let i = 0; i < N; i++) {
    const b = { idx: i, sex: sexes[i], aggro: bossSet.has(i), x: -60, y: 0, dir: 1, sheet: plumage(), act: "away", away: true, back: Infinity,
      perch: null, goal: null, seed: null, flight: null, notice: Infinity, alerted: false,
      appetite: rand(0.15, 0.95), wantsFood: false,
      next: 0, calm: 0, calmAfter: 0, hop: now() + rand(15e3, 34e3), pace: rand(0.85, 1.18), speed: WALK,
      crumbX: null, crumbUntil: 0, crumbDur: 4500, crumbStep: false, ateRound: false,
      preenUntil: 0, preenPause: 0, preenJoin: Infinity, loafUntil: 0, loafReadyAt: 0,
      partner: null, soc: null, fleeEnd: 0 };
    birds.push(b); play(b, "fly");
  }
  let seen = false, nextSocial = now() + rand(6e3, 12e3), postFeedSocial = false;
  let wasHungry = false, lastFeedX = null, lastFeedAt = -Infinity;

  // ---- flights (2D arcs between any ground point and/or side perch) --------------------------
  function flyTo(b, toX, toY, toPerch = null, why = "hop") {
    const fromX = b.x, fromY = birdY(b);
    const D = Math.hypot(toX - fromX, toY - fromY);
    const descending = toY > fromY + 28;
    const arcH = descending ? clamp(6 + D * 0.03, 6, 20) : clamp(18 + D * 0.16, 18, 95);
    const T = clamp(480 + D * 2.4, 560, 2400);
    clearSocial(b);
    b.loafUntil = 0;
    b.perch = null;
    b.y = fromY;
    b.flight = { kind: "hop", why, descending, fromX, fromY, toX, toY, toPerch, T, H: arcH, t0: now() + (!descending && A.takeoff ? 90 : 0) };
    b.act = "fly"; b.goal = null; b.dir = Math.sign(toX - fromX) || b.dir;
    play(b, descending && A.glide ? "glide" : "takeoff", descending && A.glide ? Infinity : 1);
  }
  function flyToPerch(b, p, why = "hop") {
    if (!p || perchTaken(p, b)) return false;
    flyTo(b, perchSpotX(p), p.y, p, why);
    return true;
  }
  function flyIn(b, preferPerch) {
    const p = preferPerch ? openPerch(b) : null;
    const toX = p ? perchSpotX(p) : (freeNear(rand(x0() + 40, x1() - 40), b) ?? rand(x0(), x1()));
    const toY = p ? p.y : groundY();
    const fromLeft = p ? p.side < 0 : Math.random() < 0.5;
    const fromX = fromLeft ? -50 : host.clientWidth + 50;
    const fromY = Math.max(24, toY - rand(90, 200));
    const D = Math.hypot(toX - fromX, toY - fromY);
    b.away = false; b.back = Infinity; b.perch = null; b.x = fromX; b.y = fromY;
    b.flight = { kind: "in", why: "in", descending: true, fromX, fromY, toX, toY, toPerch: p, T: clamp(D * 2.2, 1100, 3200), H: 0, t0: now() };
    b.act = "fly"; b.dir = fromLeft ? 1 : -1; b.goal = null; b.seed = null;
    play(b, A.glide ? "glide" : "fly");
  }
  function airStep(b, t) {
    const f = b.flight;
    const u = clamp((t - f.t0) / f.T, 0, 1), e = u * u * (3 - 2 * u);
    const x = f.kind === "in" ? f.fromX + (f.toX - f.fromX) * (1 - (1 - u) ** 2) : f.fromX + (f.toX - f.fromX) * e;
    const baseY = f.fromY + (f.toY - f.fromY) * e;
    const y = f.kind === "in" ? baseY : baseY - f.H * Math.sin(Math.PI * u ** 0.8) ** 1.15;
    const dy = y - b.y;                                          // positive = descending
    b.x = x; b.y = y;
    const landMs = anim("land").ms * anim("land").frames, left = f.t0 + f.T - t;
    if (b.anim === "takeoff" && done(b)) play(b, "fly");
    if (f.descending) {
      if (b.anim !== "land") {
        if (left < landMs * 0.72 && A.land) play(b, "land", 1);
        else if (b.anim !== "glide") play(b, A.glide ? "glide" : "fly");
      }
    } else if (b.anim !== "land" && b.anim !== "takeoff") {
      if (left < landMs * 0.65 && A.land) play(b, "land", 1);
      else if ((b.anim === "glide" || (dy > 0.2 && u > 0.42)) && A.glide) { if (b.anim !== "glide") play(b, "glide"); }
      else if (b.anim !== "fly") play(b, "fly");
    }
    if (u >= 1) {
      b.x = f.toX; b.y = f.toY; b.perch = f.toPerch; b.flight = null;
      b.act = b.anim === "land" ? "land" : "idle";
      b.next = t + rand(900, 2400);
      b.hop = t + (b.perch ? rand(15e3, 34e3) : rand(18e3, 38e3));
      if (b.perch) b.dir = b.perch.side < 0 ? 1 : -1;            // face inward toward the CV text
      if (b.anim !== "land") play(b, "stand");
      if (!b.perch && f.why === "food" && !b.ateRound && lastFeedX != null && t - lastFeedAt < 20000) {
        b.crumbDur = rand(6000, 9500);
        b.crumbX = lastFeedX;
        b.crumbUntil = t + b.crumbDur;
        b.next = t + rand(250, 700);
      }
    }
  }

  // Seed drops gently from right around the click position down to the bottom edge.
  function throwSeed(px, py) {
    const t = now(), gy = groundY();
    lastFeedX = clamp(px, x0(), x1());
    lastFeedAt = t;
    if (!wasHungry) for (const b of birds) b.ateRound = false;
    for (let i = 0; i < 8 && seeds.length < 70; i++) {
      seeds.push({ x: px + rand(-14, 14), y: Math.max(8, py - rand(25, 55)), vx: rand(-0.45, 0.45), vy: rand(-0.8, 0.2), down: false, by: null, gone: false });
    }
    postFeedSocial = true;
    // Calm, not-so-hungry CV flock: loafing birds strongly prefer to stay cozy; mostly 1–3 awake birds go eat.
    const active = birds.filter((b) => !b.away);
    const scored = active.map((b) => {
      const dist = Math.hypot(b.x - px, gy - birdY(b));
      const groundBonus = b.perch ? 0 : 0.35;
      const loafPenalty = b.act === "loaf" ? -0.65 : 0;
      return { b, dist, score: b.appetite + groundBonus + loafPenalty + rand(-0.22, 0.22) - dist * 0.00035 };
    }).sort((a, c) => c.score - a.score);
    const eaters = Math.min(scored.length, Math.floor(rand(1.5, 3.8)));
    const interested = scored.slice(0, eaters).filter(({ b, score }) => b.act !== "loaf" || score > 0.12).sort((a, c) => a.dist - c.dist);
    interested.forEach(({ b }, idx) => {
      b.wantsFood = true;
      const delay = idx === 0 ? rand(550, 1100) : rand(2400, 4800);
      b.notice = Math.min(b.notice, t + delay);
      if (b.notice > t) b.alerted = false;
    });
    // A couple of uninterested awake birds may glance briefly without flying down
    for (let i = eaters; i < scored.length; i++) {
      const { b } = scored[i];
      if (!b.wantsFood && !b.flight && b.act === "idle" && Math.random() < 0.35) {
        b.dir = px > b.x ? 1 : -1;
        b.act = "look"; play(b, "look", 1);
      }
    }
    dispatchEvent(new Event("seed"));
    wake();
  }
  addEventListener("click", (e) => {
    if (getSelection().toString()) return;
    if (!e.target.closest(".cv") || e.target.closest("a, button, input, label, canvas, svg")) return;
    const r = host.getBoundingClientRect();
    throwSeed(e.clientX - r.left, e.clientY - r.top);
  });

  // Too close with the pointer (on the ground or on a perch): turn and bow.
  function nudge(cx, cy) {
    const t = now(), r = host.getBoundingClientRect();
    const px = cx - r.left, py = cy - r.top;
    for (const b of birds) {
      if (b.away || b.flight || b.seed || t < b.calm || !["idle", "walk", "peck", "look", "preen", "loaf", "court", "courted", "spar", "flee", "victory"].includes(b.act)) continue;
      const by = birdY(b);
      if (Math.abs(b.x - px) < 46 && Math.abs(by - 16 - py) < 40) {
        clearSocial(b); b.preenUntil = 0; b.preenJoin = Infinity; b.loafUntil = 0;
        b.dir = px > b.x ? 1 : -1; b.act = "bow"; b.goal = null; b.calm = t + rand(3000, 6000);
        play(b, "bow", 2); wake();
      }
    }
  }
  addEventListener("pointermove", (e) => nudge(e.clientX, e.clientY), { passive: true });

  // Nearest seed, unless a closer bird is already going for it.
  function choose(b) {
    let best = null, bd = Infinity, any = null, ad = Infinity;
    for (const s of seeds) {
      if (s.gone) continue;
      const d = Math.hypot(s.x - b.x, groundY() - birdY(b));
      if (d < ad) { ad = d; any = s; }
      if (s.by && s.by !== b && s.by.seed === s && Math.abs((s.by.flight ? s.by.flight.toX : s.by.x) - s.x) + 4 < Math.abs(s.x - b.x)) continue;
      if (d < bd) { bd = d; best = s; }
    }
    const s = best ?? any;
    if (s) s.by = b;
    return s;
  }

  // Simulation, 30 steps a second.
  function step() {
    const t = now(), gy = groundY();
    for (const b of birds) b.prevX = b.x;
    // First time the CV comes into view: fly in, some to side perches and some to the bottom edge.
    if (!seen && inView()) {
      seen = true;
      birds.forEach((b, i) => { b.back = t + i * rand(180, 520) + rand(0, 200); });
    }
    for (let i = 0; i < birds.length; i++) {
      const b = birds[i];
      if (b.away && t >= b.back) flyIn(b, i < Math.min(perches.length, 6));
    }
    for (const s of seeds) {
      if (s.down) continue;
      s.vy = Math.min(9, s.vy + 0.35); s.vx *= 0.97; s.x += s.vx; s.y += s.vy;
      if (s.y >= gy) { s.y = gy; s.down = true; s.x = clamp(s.x, x0(), x1()); }
    }
    const hungry = seeds.some((s) => !s.gone);
    if (!hungry) {
      if (wasHungry && lastFeedX != null) {
        for (const b of birds) {
          if (!onGround(b)) continue;
          const interested = Boolean(b.wantsFood || b.ateRound || Math.abs(b.x - lastFeedX) < 140);
          if (!interested) continue;
          if (!b.ateRound) {
            b.crumbDur = rand(6500, 10500);
            b.crumbUntil = t + b.crumbDur;
            b.crumbX = lastFeedX;
            if (!["eat", "land", "court", "courted", "spar", "flee", "victory"].includes(b.act)) {
              b.goal = clamp(lastFeedX + rand(-30, 30), x0(), x1());
              b.speed = WALK * rand(1.05, 1.45) * b.pace;
              b.act = "walk"; b.crumbStep = true; b.next = t + rand(400, 1100);
            }
          } else {
            const minDur = rand(3500, 6200);
            if (b.crumbX == null) b.crumbX = lastFeedX;
            b.crumbDur = Math.max(b.crumbDur || 0, minDur);
            b.crumbUntil = Math.max(b.crumbUntil, t + minDur);
          }
        }
      }
      for (const b of birds) { b.notice = Infinity; b.alerted = false; b.wantsFood = false; }
    } else {
      // Gentle visual chain reaction among the few birds that are actually interested in eating.
      for (const a of birds) {
        if (a.away || !a.wantsFood) continue;
        const movingFood = (a.flight && a.flight.why === "food") || (a.seed && t >= a.notice);
        if (!movingFood) continue;
        for (const o of birds) {
          if (o === a || o.away || o.flight || !o.wantsFood || o.alerted || o.notice <= t + 900) continue;
          const d = Math.hypot(o.x - a.x, birdY(o) - birdY(a));
          o.notice = Math.min(o.notice, t + rand(450, 1050) + d * 0.75);
          o.alerted = true;
        }
      }
    }
    wasHungry = hungry;
    const groundBirds = birds.filter(onGround);
    const crumbing = groundBirds.some((b) => b.crumbX != null && t < b.crumbUntil);

    // Lively ground social life: bowing displays and pecking squabbles with synced running/flying away.
    const socialBusy = groundBirds.some((b) => ["court", "courted", "spar", "flee", "victory"].includes(b.act));
    if (!hungry && postFeedSocial && crumbing) {
      if (groundBirds.some((a, i) => groundBirds.slice(i + 1).some((c) => Math.abs(a.x - c.x) < 46))) {
        nextSocial = Math.min(nextSocial, t + rand(1200, 3000)); postFeedSocial = false;
      }
    }
    if (!hungry && !socialBusy && t > nextSocial) {
      nextSocial = t + rand(6500, 12500);
      const pool = groundBirds.filter(availGround);
      if (pool.length >= 2) {
        const bossPairs = [], courtPairs = [], closePairs = [];
        for (let i = 0; i < pool.length; i++) for (let j = 0; j < pool.length; j++) {
          if (i === j) continue;
          const a = pool[i], c = pool[j], d = Math.abs(a.x - c.x);
          if (a.aggro && d < 135) bossPairs.push([a, c, d - (c.sex === "M" ? 55 : 0) - (c.aggro ? 30 : 0)]);
          if (a.sex === "M" && c.sex === "F" && d > 18 && d < 220) courtPairs.push([a, c, d]);
          if (i < j && d < 70) closePairs.push([a, c, d]);
        }
        const tryFight = () => {
          let a, c, isBoss = false;
          if (bossPairs.length) { bossPairs.sort((x, y) => x[2] - y[2]); [a, c] = bossPairs[0]; isBoss = true; }
          else if (closePairs.length) {
            closePairs.sort((x, y) => x[2] - y[2]); [a, c] = closePairs[0];
            if (a.sex === "F" && c.sex === "F") { if (Math.random() > 0.10) return false; }
            else if (a.sex === "F" && c.sex === "M") { if (Math.random() < 0.92) [a, c] = [c, a]; }
            else if (a.sex === "M" && c.sex === "F") { if (Math.random() < 0.08) [a, c] = [c, a]; }
            else if (Math.random() < 0.5) [a, c] = [c, a];
          }
          else return false;
          // Males fight back ~50% (boss males ~62%); females are much less likely to fight back (~14%)
          const fightBack = c.sex === "F" ? 0.14 : (c.aggro ? 0.62 : 0.50);
          const mutual = Math.random() < fightBack;
          const loser = mutual ? (Math.random() < 0.5 ? a : c) : c;
          const backDown = isBoss && !mutual && Math.random() < (c.sex === "F" ? 0.35 : 0.18);
          a.calmAfter = t + rand(20e3, 30e3); c.calmAfter = t + rand(20e3, 30e3);
          a.stillSince = t; c.stillSince = t;
          a.preenUntil = 0; a.preenJoin = Infinity; a.loafUntil = 0;
          c.preenUntil = 0; c.preenJoin = Infinity; c.loafUntil = 0;
          a.goal = null; c.goal = null; a.act = "spar"; a.partner = c; c.act = "spar"; c.partner = a;
          if (isBoss) {
            a.dir = Math.sign(c.x - a.x) || a.dir;
            a.soc = { phase: "display", boss: true, mutual, loser, backDown, fleeAt: Infinity, end: t + 4200 };
            c.soc = { phase: "wait", boss: true, mutual, loser, backDown, fleeAt: Infinity, end: t + 4200 };
            play(a, "bow", 1, 1.3);
          } else {
            a.soc = { phase: Math.abs(a.x - c.x) <= 20 ? "strike" : "charge", boss: false, mutual, loser, backDown: false, fleeAt: Infinity, end: t + 3300 };
            c.soc = { phase: "wait", boss: false, mutual, loser, backDown: false, fleeAt: Infinity, end: t + 3300 };
          }
          return true;
        };
        const tryCourt = () => {
          if (!courtPairs.length) return false;
          courtPairs.sort((x, y) => x[2] - y[2]);
          const [a, c] = courtPairs[Math.floor(Math.random() * Math.min(2, courtPairs.length))];
          const dur = rand(4500, 7500);
          a.goal = null; c.goal = null;
          a.act = "court"; a.partner = c;
          a.soc = { phase: "approach", passDir: Math.sign(c.x - a.x) || 1, passUntil: 0, bowAt: t + rand(2600, 4200), end: t + dur };
          c.act = "courted"; c.partner = a;
          c.soc = { phase: "wait", spd: WALK * rand(0.42, 0.5) * c.pace, awayDir: Math.sign(c.x - a.x) || 1, pauseUntil: 0, moveUntil: 0, end: t + dur + 1200 };
          return true;
        };
        if (Math.random() < (bossPairs.length ? 0.40 : 0.28)) { if (!tryFight()) tryCourt(); }
        else if (!tryCourt()) tryFight();
      }
    }

    for (const b of birds) {
      if (b.away) continue;
      if (b.flight) { b.loafReadyAt = t + 3200; airStep(b, t); continue; }
      if (b.act === "land") {
        if (done(b)) { b.act = "idle"; b.loafReadyAt = Math.max(b.loafReadyAt || 0, t + 3000); play(b, "stand"); }
        else continue;
      }

      // ---- Perched bird behavior (compact single-bird ledge: turn, look, bow, preen, loaf, or fly — never walk) ----
      if (b.perch) {
        b.x = perchSpotX(b.perch);
        b.y = b.perch.y;
        // Seeds dropped: only hungry birds swoop down from their perch once they notice.
        if (hungry && b.wantsFood && t >= b.notice) {
          b.preenUntil = 0; b.preenJoin = Infinity; b.loafUntil = 0;
          const s = choose(b);
          if (s) {
            b.seed = s;
            let targetX = clamp(s.x + rand(-28, 28), x0(), x1());
            if (Math.abs(targetX - b.x) < 120) {
              const away = b.perch.side < 0 ? 1 : -1;
              const pushed = clamp(b.x + away * rand(125, 165), x0(), x1());
              if (Math.abs(pushed - b.x) >= 120) targetX = pushed;
            }
            const landX = freeNear(targetX, b, 16) ?? targetX;
            flyTo(b, landX, gy, null, "food");
            continue;
          }
        }
        if (b.act === "loaf") {
          if (t >= b.loafUntil) { b.loafUntil = 0; b.act = "idle"; b.next = t + rand(1200, 3200); play(b, "stand"); }
          continue;
        }
        if (t >= b.preenJoin && t >= b.calmAfter && ["idle", "look"].includes(b.act)) { startPreen(b, t, true); continue; }
        if (b.act === "preen") { if (stepPreen(b, t)) continue; }
        if (["bow", "look"].includes(b.act)) { if (done(b)) { b.act = "idle"; play(b, "stand"); } continue; }
        // Occasionally fly to another unoccupied perch or down to the bottom edge
        if (t > b.hop && b.act === "idle") {
          b.hop = t + rand(15e3, 34e3);
          if (Math.random() < 0.55) {
            const other = openPerch(b, b.perch);
            if (other && Math.random() < 0.58) { flyToPerch(b, other); continue; }
            const away = b.perch.side < 0 ? 1 : -1;
            const minX = b.perch.side < 0 ? Math.min(x1() - 20, b.x + 140) : x0() + 40;
            const maxX = b.perch.side < 0 ? x1() - 40 : Math.max(x0() + 20, b.x - 140);
            const pickX = minX < maxX ? rand(minX, maxX) : clamp(b.x + away * 140, x0(), x1());
            const toX = freeNear(pickX, b);
            if (toX != null && Math.abs(toX - b.x) >= 120) { flyTo(b, toX, gy, null, "hop"); continue; }
          }
        }
        if (t > b.next) {
          const r = Math.random();
          b.next = t + rand(1800, 4400);
          if (r < 0.26 && t >= b.calmAfter && t >= (b.loafReadyAt || 0)) { startLoaf(b, t); }
          else if (r < 0.40) { b.dir = -b.dir; }
          else if (r < 0.62) { b.act = "look"; play(b, "look", 1); }
          else if (r < 0.72) { b.act = "bow"; play(b, "bow", 1); }
          else if (r < 0.90 && t >= b.calmAfter) { startPreen(b, t, Math.random() < 0.35); }
        }
        continue;
      }

      // ---- Ground bird behavior (on the bottom edge) ----
      b.y = gy;
      if (hungry && b.wantsFood && t >= b.notice) {
        b.preenUntil = 0; b.preenJoin = Infinity;
        if (b.act === "loaf") { b.loafUntil = 0; b.act = "idle"; play(b, "stand"); }
      }
      if (b.act === "eat") {
        if (b.seed) rememberCrumb(b, b.seed.x, t);
        if (done(b)) {
          const s = b.seed;
          if (s && !s.gone && s.down && Math.abs(s.x - b.x) < 8) {
            b.ateRound = true;
            rememberCrumb(b, s.x, t, true, rand(4800, 8200)); s.gone = true;
          }
          b.seed = null; b.act = "idle"; b.loafReadyAt = Math.max(b.loafReadyAt || 0, t + 2500); b.next = t + rand(350, 900); play(b, "stand");
        }
        continue;
      }
      if (hungry && b.wantsFood && t >= b.notice) {
        if (b.soc || b.partner || ["court", "courted", "spar", "flee", "victory"].includes(b.act)) {
          clearSocial(b); b.goal = null; b.act = "idle";
        }
        if (!b.seed || b.seed.gone || b.seed.by !== b) b.seed = choose(b);
        if (b.seed) {
          const dx = b.seed.x - b.x;
          if (Math.abs(dx) < 42) rememberCrumb(b, b.seed.x, t);
          if (Math.abs(dx) > FLY_OVER) { b.crumbX = null; b.crumbUntil = 0; flyTo(b, clamp(b.seed.x - Math.sign(dx) * rand(6, 16), x0(), x1()), gy, null, "food"); continue; }
          if (Math.abs(dx) < 5) {
            if (b.seed.down) { rememberCrumb(b, b.seed.x, t, true); b.act = "eat"; play(b, "peck", 1, 1.15); b.dir = Math.sign(dx) || b.dir; }
            else if (b.anim !== "look") { b.act = "wait"; play(b, "look", 1); }
            continue;
          }
          const dir = Math.sign(dx);
          const blk = aheadBird(b, dir, Math.min(ROOM * 1.25, Math.abs(dx) + 10));
          if (blk) {
            const spot = freeNear(b.seed.x, b, 24);
            if (spot != null && Math.abs(spot - b.x) >= 24) {
              flyTo(b, spot, gy, null, "food");
              continue;
            }
            if (spot != null && Math.sign(spot - b.x) === -dir && !aheadBird(b, -dir, ROOM * 1.25)) {
              b.act = "walk"; b.dir = -dir;
              b.x += b.dir * Math.min(WALK, Math.abs(spot - b.x));
              if (b.anim !== "walk") play(b, "walk"); b.rate = 1.0;
              continue;
            }
            b.act = "wait"; b.dir = dir;
            if (b.anim !== "look" && b.anim !== "stand") play(b, "look", 1);
            else if (b.anim === "walk") play(b, "stand");
            continue;
          }
          b.act = "walk"; b.dir = dir;
          b.x += b.dir * Math.min(HURRY * 0.72, Math.abs(dx));
          if (b.anim !== "walk") play(b, "walk"); b.rate = 1.4;
          continue;
        }
      }
      b.seed = null;
      if (b.act === "wait") b.act = "idle";

      // Courting (male bow -> tail-dragging strut passes; coy female backing up slowly), boss dominance & jab fights.
      if (b.act === "court") {
        const c = b.partner;
        if (!c || !onGround(c) || t > b.soc.end || Math.abs(c.x - b.x) > 190) {
          if (c && c.partner === b) c.partner = null;
          b.partner = null; b.soc = null; b.act = "idle"; b.next = t + rand(500, 1500); play(b, "stand");
          continue;
        }
        const dx = c.x - b.x;
        if (b.soc.phase === "approach") {
          if (Math.abs(dx) > 26) {
            const dir = Math.sign(dx) || b.dir;
            if (aheadBird(b, dir, ROOM * 1.1)) { clearSocial(b); b.act = "idle"; play(b, "stand"); continue; }
            b.dir = dir; b.x = clamp(b.x + b.dir * TROT * b.pace, x0(), x1());
            if (b.anim !== "walk") play(b, "walk"); b.rate = 1.5;
            continue;
          }
          b.dir = Math.sign(dx) || b.dir; b.soc.phase = "bow";
          play(b, "bow", 2);
          if (c.act === "courted" && c.soc?.phase === "wait") {
            let away = Math.sign(c.x - b.x) || (Math.random() < 0.5 ? -1 : 1);
            if (away < 0 && c.x - x0() < 45) away = 1; else if (away > 0 && x1() - c.x < 45) away = -1;
            c.soc.awayDir = away; c.dir = away; c.soc.phase = "react";
            play(c, "look", 1); c.soc.pauseUntil = t + rand(450, 850);
          }
          continue;
        }
        if (b.soc.phase === "bow") {
          b.dir = Math.sign(dx) || b.dir;
          if (done(b)) {
            b.soc.phase = "strut";
            b.soc.passDir = Math.sign(dx) || b.dir;
            b.soc.passUntil = t + rand(850, 1450);
            play(b, "strut", Infinity, 1.0);
          }
          continue;
        }
        if (t >= b.soc.bowAt && Math.abs(dx) < 52) {
          b.soc.phase = "bow"; b.soc.bowAt = t + rand(2800, 4200);
          b.dir = Math.sign(dx) || b.dir; play(b, "bow", 1);
          continue;
        }
        const offset = b.x - c.x;
        if (t >= b.soc.passUntil || (b.soc.passDir > 0 && offset > 38) || (b.soc.passDir < 0 && offset < -38) || aheadBird(b, b.soc.passDir, ROOM * 1.05)) {
          b.soc.passDir = offset > 8 ? -1 : offset < -8 ? 1 : -b.soc.passDir;
          b.soc.passUntil = t + rand(850, 1450);
        }
        if (!aheadBird(b, b.soc.passDir, ROOM * 1.05)) {
          b.dir = b.soc.passDir;
          b.x = clamp(b.x + b.dir * WALK * 1.15 * b.pace, x0(), x1());
          if (b.anim !== "strut") play(b, "strut", Infinity, 1.0);
        } else if (b.anim === "strut") play(b, "stand");
        continue;
      }
      if (b.act === "courted") {
        const a = b.partner;
        if (!a || t > b.soc.end) {
          b.partner = null; b.soc = null; b.goal = null;
          if (Math.random() < 0.35 && t >= b.calmAfter) startPreen(b, t, false);
          else { b.act = "idle"; b.next = t + rand(450, 1400); play(b, "stand"); }
          continue;
        }
        if (b.soc.phase === "wait") continue;
        if (b.soc.phase === "react" || b.soc.phase === "pause") {
          if (t >= b.soc.pauseUntil && (b.anim !== "look" || done(b))) {
            let away = Math.sign(b.x - a.x) || b.soc.awayDir || 1;
            if (away < 0 && b.x - x0() < 36) away = 1; else if (away > 0 && x1() - b.x < 36) away = -1;
            b.soc.awayDir = away; b.soc.phase = "backup"; b.soc.moveUntil = t + rand(850, 1500);
          } else if (b.anim === "look" && done(b)) play(b, "stand");
          continue;
        }
        // Coy slow back-up: unhurried steps away, never sprinting
        const dir = b.soc.awayDir;
        if (t >= b.soc.moveUntil || aheadBird(b, dir, ROOM * 1.15) || (dir < 0 && b.x <= x0() + 8) || (dir > 0 && b.x >= x1() - 8)) {
          b.soc.phase = "pause"; b.soc.pauseUntil = t + rand(650, 1300);
          b.dir = dir; play(b, Math.random() < 0.72 ? "look" : "stand", 1);
          continue;
        }
        b.dir = dir; b.x = clamp(b.x + b.dir * b.soc.spd, x0(), x1());
        if (b.anim !== "walk") play(b, "walk"); b.rate = 0.62;
        continue;
      }
      if (b.act === "spar") {
        const o = b.partner;
        if (!o || !onGround(o) || t > b.soc.end) { b.calmAfter = Math.max(b.calmAfter, t + rand(20e3, 30e3)); b.stillSince = t; clearSocial(b); b.act = "idle"; b.next = t + rand(300, 1000); play(b, "stand"); continue; }
        const dx = o.x - b.x;
        if (b.soc.phase === "display") {
          b.dir = Math.sign(dx) || b.dir;
          if (done(b)) {
            b.soc.phase = Math.abs(dx) <= 22 ? "strike" : "charge";
            if (o.act === "spar" && o.soc?.phase === "wait") {
              o.dir = -b.dir; play(o, b.soc.mutual ? "bow" : "look", 1, b.soc.mutual ? 1.25 : 1);
            }
          }
          continue;
        }
        if (b.soc.phase === "charge") {
          if (b.soc.backDown && Math.abs(dx) < 40 && o.act === "spar" && o.soc) { o.soc.fleeAt = t; continue; }
          if (Math.abs(dx) > 19) { b.dir = Math.sign(dx) || b.dir; b.x = clamp(b.x + b.dir * RUN * 0.94 * b.pace, x0(), x1()); if (b.anim !== "walk") play(b, "walk"); b.rate = 2.15; continue; }
          b.soc.phase = "strike";
        }
        if (b.soc.phase === "strike") {
          b.dir = Math.sign(dx) || b.dir; b.x = clamp(b.x + b.dir * 2.5, x0(), x1());
          play(b, "jab", b.soc.mutual ? 2 : (Math.random() < 0.45 ? 1 : 2));
          b.soc.phase = "jab";
          if (o.act === "spar" && o.soc) {
            o.dir = -b.dir;
            if (b.soc.mutual) { play(o, "jab", 1); o.soc.phase = "jab"; b.soc.loser.soc.fleeAt = t + rand(340, 480); }
            else o.soc.fleeAt = t + 140;
          }
          continue;
        }
        b.dir = Math.sign(dx) || b.dir;
        if (b === b.soc.loser && t >= b.soc.fleeAt) {
          const win = o, wasMutual = b.soc.mutual;
          b.partner = null; b.soc = null; b.crumbX = null; b.crumbUntil = 0;
          b.calmAfter = t + rand(20e3, 30e3); b.loafReadyAt = Math.max(b.loafReadyAt || 0, b.calmAfter);
          win.partner = null; win.soc = null; win.dir = Math.sign(b.x - win.x) || win.dir;
          win.calmAfter = t + rand(20e3, 30e3); win.loafReadyAt = Math.max(win.loafReadyAt || 0, win.calmAfter);
          if (wasMutual) {
            win.act = "victory"; win.next = t + rand(950, 1750);
            if (win.anim !== "jab" && Math.random() < 0.7) play(win, "bow", 1);
          } else {
            win.act = "idle"; win.next = t + rand(180, 480);
            if (win.anim !== "jab") play(win, "stand");
          }
          // Synced escape: either fly up to an open side perch / along the edge, or sprint away
          if (Math.random() < 0.16) {
            const p = openPerch(b);
            if (p && Math.random() < 0.65) { flyToPerch(b, p); continue; }
            let side = Math.sign(b.x - win.x) || (Math.random() < 0.5 ? -1 : 1);
            if (side < 0 && b.x - x0() < 85) side = 1; else if (side > 0 && x1() - b.x < 85) side = -1;
            const g = freeNear(clamp(b.x + side * rand(95, 180), x0(), x1()), b, 26) ?? clamp(b.x + side * 100, x0(), x1());
            if (Math.abs(g - b.x) > 55) { flyTo(b, g, gy, null); continue; }
          }
          let side = Math.sign(b.x - win.x) || (Math.random() < 0.5 ? -1 : 1);
          if (side < 0 && b.x - x0() < 85) side = 1; else if (side > 0 && x1() - b.x < 85) side = -1;
          const g = freeNear(clamp(b.x + side * rand(75, 150), x0(), x1()), b, 26) ?? clamp(b.x + side * 100, x0(), x1());
          b.act = "flee"; b.goal = g; b.fleeEnd = t + 2400; b.dir = Math.sign(g - b.x) || side;
          b.speed = RUN * rand(0.95, 1.15) * b.pace;
          play(b, "walk", Infinity, 2.45);
          continue;
        }
        if ((b.soc.phase === "jab" || b.anim === "bow" || b.anim === "look") && done(b)) play(b, "stand");
        continue;
      }
      if (b.act === "victory") {
        if (b.anim === "jab" && done(b)) play(b, b.aggro && Math.random() < 0.55 ? "bow" : Math.random() < 0.65 ? "look" : "stand", 1);
        if (t > b.next && (b.anim !== "jab" || done(b)) && (b.anim !== "bow" || done(b))) { b.act = "idle"; b.next = t + rand(350, 1100); play(b, "stand"); }
        continue;
      }
      if (b.act === "flee") {
        const dx = (b.goal ?? b.x) - b.x, dir = Math.sign(dx);
        if (Math.abs(dx) < 2 || t > b.fleeEnd) { b.goal = null; b.act = "idle"; play(b, "stand"); b.next = t + rand(300, 1100); }
        else if (aheadBird(b, dir, ROOM * 1.25)) {
          const hop = freeNear(b.goal ?? b.x, b, 28);
          if (hop != null && Math.abs(hop - b.x) > 45) { flyTo(b, hop, gy, null, "hop"); }
          else { b.goal = null; b.act = "idle"; play(b, "stand"); b.next = t + rand(300, 1000); }
        } else { b.dir = dir; b.x = clamp(b.x + b.dir * (b.speed || RUN), x0(), x1()); if (b.anim !== "walk") play(b, "walk"); b.rate = clamp((b.speed || RUN) / WALK, 1.8, 2.7); }
        continue;
      }

      // Post-seed crumb search: brief linger around where the seed landed.
      if (b.crumbX != null && t >= b.crumbUntil) { b.crumbX = null; b.crumbUntil = 0; }
      if (b.crumbX != null && t < b.crumbUntil) {
        if (["bow", "peck", "look"].includes(b.act)) { if (done(b)) { b.act = "idle"; play(b, "stand"); b.next = t + rand(300, 950); } continue; }
        if (b.act === "walk" && b.goal != null) {
          const dx = b.goal - b.x, dir = Math.sign(dx);
          if (Math.abs(dx) < 1.5) { b.goal = null; b.act = "idle"; play(b, "stand"); b.next = t + rand(180, 600); }
          else if (aheadBird(b, dir, ROOM * 1.25)) {
            b.goal = null; b.act = Math.random() < 0.5 ? "look" : "idle";
            play(b, b.act === "look" ? "look" : "stand", 1); b.next = t + rand(350, 950);
          } else { const spd = b.speed || WALK * 1.15; b.dir = dir; b.x += b.dir * spd; if (b.anim !== "walk") play(b, "walk"); b.rate = clamp(spd / WALK, 0.8, 2.5); }
          continue;
        }
        if (t > b.next) {
          b.next = t + rand(350, 1050);
          if (Math.abs(b.x - b.crumbX) > 42 || (!b.crumbStep && Math.random() < 0.42)) {
            b.goal = clamp(b.crumbX + rand(-38, 38), x0(), x1()); b.speed = WALK * rand(0.95, 1.35) * b.pace; b.act = "walk"; b.crumbStep = true; continue;
          }
          b.crumbStep = false;
          const r = Math.random();
          if (r < 0.38) { if (Math.random() < 0.3) b.dir = -b.dir; b.act = "peck"; play(b, "peck", Math.random() < 0.65 ? 1 : 2, rand(1.0, 1.2)); }
          else if (r < 0.72) { b.act = "look"; play(b, "look", 1, 1.05); }
        }
        continue;
      }

      // Cozy loafing on the bottom edge: stay still until timer expires (or nudged / hungry)
      if (b.act === "loaf") {
        if (t >= b.loafUntil) { b.loafUntil = 0; b.act = "idle"; b.next = t + rand(1000, 2800); play(b, "stand"); }
        continue;
      }

      // Natural preening (solo short preen, or longer flock-synced preen with pauses)
      if (!hungry && t >= b.preenJoin && t >= b.calmAfter && ["idle", "walk", "look", "peck"].includes(b.act)) { startPreen(b, t, true); continue; }
      if (b.act === "preen") { if (stepPreen(b, t)) continue; }

      // Occasionally fly up to an unoccupied side perch, or flutter along the bottom edge.
      if (t > b.hop && b.act === "idle") {
        b.hop = t + rand(18e3, 38e3);
        if (Math.random() < 0.55) {
          const p = openPerch(b);
          if (p && Math.random() < 0.72) { flyToPerch(b, p); continue; }
          const to = freeNear(clamp(b.x + (Math.random() < 0.5 ? -1 : 1) * rand(70, 160), x0(), x1()), b);
          if (to != null && Math.abs(to - b.x) > 45) { flyTo(b, to, gy, null); continue; }
        }
      }
      if (["bow", "peck", "look"].includes(b.act)) { if (done(b)) { b.act = "idle"; play(b, "stand"); } continue; }
      if (b.act === "walk" && b.goal != null) {
        const dx = b.goal - b.x, dir = Math.sign(dx);
        if (Math.abs(dx) < 1.5) { b.goal = null; b.act = "idle"; play(b, "stand"); b.next = t + rand(300, 1200); }
        else if (aheadBird(b, dir, ROOM * 1.25)) {
          b.goal = null;
          if (Math.random() < 0.45) { b.dir = -dir; b.act = "idle"; play(b, "stand"); b.next = t + rand(350, 1100); }
          else { b.act = Math.random() < 0.5 ? "look" : "idle"; play(b, b.act === "look" ? "look" : "stand", 1); b.next = t + rand(450, 1400); }
        } else { const spd = b.speed || WALK; b.dir = dir; b.x += b.dir * spd; if (b.anim !== "walk") play(b, "walk"); b.rate = clamp(spd / WALK, 0.75, 2.6); }
        continue;
      }
      const nb = crowded(b, t);
      if (nb && t > b.next - 600) {
        const awayDir = Math.sign(b.x - nb.x) || (Math.random() < 0.5 ? -1 : 1);
        const dest = clamp(b.x + awayDir * rand(ROOM * 0.6, ROOM * 1.2), x0(), x1());
        if (!aheadBird(b, awayDir, ROOM * 1.25) && Math.abs(dest - b.x) > 6) {
          b.goal = dest; b.speed = WALK * rand(0.95, 1.3) * b.pace; b.act = "walk"; b.next = t + rand(800, 2500);
          continue;
        }
        const hop = freeNear(clamp(b.x + awayDir * rand(70, 130), x0(), x1()), b);
        if (hop != null && Math.abs(hop - b.x) > 45) { flyTo(b, hop, gy, null, "hop"); continue; }
        b.next = t + rand(700, 1600);
      }
      if (t > b.next) {
        const r = Math.random();
        b.next = t + rand(1000, 3000);
        if (r < 0.20 && !nb && t >= b.calmAfter && t >= (b.loafReadyAt || 0)) { startLoaf(b, t); }
        else if (r < 0.58) {
          const gait = Math.random();
          const spd = gait < 0.62 ? WALK * rand(0.8, 1.15) : gait < 0.88 ? TROT * rand(0.85, 1.15) : RUN * rand(0.75, 0.92);
          const span = gait >= 0.88 ? 110 : 70;
          let g = null;
          for (let k = 0; k < 6; k++) {
            const cand = clamp(b.x + rand(-span - k * 8, span + k * 8), x0(), x1());
            if (freeGround(cand, b) && !aheadBird(b, Math.sign(cand - b.x), ROOM * 1.25)) { g = cand; break; }
          }
          if (g != null) { b.goal = g; b.speed = spd * b.pace; b.act = "walk"; }
        }
        else if (r < 0.72) { b.act = "look"; play(b, "look", 1); }
        else if (r < 0.85 && t >= b.calmAfter) { startPreen(b, t, Math.random() < 0.32); }
        else if (r < 0.92) { b.act = "peck"; play(b, "peck", 1); }
      }
    }
    // Anti-treadmill guard: never animate walk/strut while stationary (e.g. clamped at edge or blocked)
    for (const b of birds) {
      if (b.away || b.flight || b.perch) { b.stuck = 0; continue; }
      if ((b.anim === "walk" || b.anim === "strut") && Math.abs(b.x - b.prevX) < 0.15) {
        b.stuck = (b.stuck || 0) + 1;
        if (b.stuck >= 2) play(b, "stand");
        if (b.stuck >= 4 && (b.act === "walk" || b.act === "flee")) {
          b.goal = null; b.act = "idle"; b.next = t + rand(300, 1000);
        }
      } else {
        b.stuck = 0;
      }
    }
    for (let i = seeds.length - 1; i >= 0; i--) if (seeds[i].gone) seeds.splice(i, 1);
  }

  function draw(t = now()) {
    ctx.clearRect(0, 0, W, H);
    // Draw subtle architectural side perches along the left and right edges of the CV
    for (const p of perches) {
      const px0 = Math.round(p.x0 / S), pw = Math.max(2, Math.round((p.x1 - p.x0) / S)), py = Math.round(p.y / S);
      ctx.fillStyle = "#3a4656"; ctx.fillRect(px0, py, pw, 1);         // crisp top ledge rim
      ctx.fillStyle = "#1d2632"; ctx.fillRect(px0, py + 1, pw, 2);     // ledge body
      // tiny diagonal wall bracket on the outer edge
      const bx = p.side < 0 ? px0 + 3 : px0 + pw - 5;
      ctx.fillStyle = "#243040"; ctx.fillRect(bx, py + 3, 2, 4);
      ctx.fillRect(bx + (p.side < 0 ? 2 : -2), py + 3, 2, 2);
    }
    ctx.fillStyle = "#e8d9a8";
    for (const s of seeds) if (!s.gone) ctx.fillRect(Math.round(s.x / S), Math.round(s.y / S) - 1, 1, 1);
    for (const b of birds) {
      if (b.away) continue;
      const a = anim(b.anim), n = Math.max(0, Math.floor(((t - b.t0) * b.rate) / a.ms));
      const f = b.loops === Infinity ? n % a.frames : Math.min(n, a.frames * b.loops - 1) % a.frames;
      ctx.save();
      ctx.translate(Math.round(b.x / S), Math.round(birdY(b) / S));
      if (b.dir < 0) ctx.scale(-1, 1);
      ctx.drawImage(sheets[b.sheet], f * FW, a.row * FH, FW, FH, -FX, -FY, FW, FH);
      ctx.restore();
    }
  }

  let raf = 0, timer = 0, acc = 0, last = 0;
  function loop(t) {
    raf = 0;
    const falling = seeds.some((s) => !s.down);
    if (document.hidden || (!inView() && !falling)) { draw(t); return; }
    acc += Math.min(200, t - (last || t)); last = t;
    while (acc >= 33) { step(); acc -= 33; }
    draw(t);
    const busy = falling || seeds.length || birds.some((b) => !b.away && (b.flight || b.act !== "idle"));
    if (busy) raf = requestAnimationFrame(loop);
    else timer = setTimeout(() => { timer = 0; raf = requestAnimationFrame(loop); }, 120);
  }
  function wake() { if (timer) { clearTimeout(timer); timer = 0; } if (!raf) { last = 0; raf = requestAnimationFrame(loop); } }
  addEventListener("scroll", wake, { passive: true });
  addEventListener("resize", resize);
  new ResizeObserver(resize).observe(host);
  document.addEventListener("visibilitychange", wake);
  resize();
}
