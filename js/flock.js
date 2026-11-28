// A small flock of pigeons around the dig site, living in the map's space (metres around the
// junction, with height). Each bird goes its own way: it walks and pecks over a patch of road or
// verge, looks about, stays near the others, and now and then flutters a couple of metres. Once in
// a while one of them moves to another patch close by and most of the others follow.
// Click the ground to throw a handful of seed: the seeds fly in an arc from the bottom of the view
// and scatter. Each bird goes for the seed nearest to it: it walks when the seed is close and
// flies when it is far, and nothing distracts it on the way.
//
// Room: every bird keeps a little personal space, which shrinks near food and relaxes slowly
// afterwards while they still hunt about for crumbs, so they crowd and jostle round a pile of seed
// instead of queueing or snapping apart when the last grain goes. Overlaps are pushed apart softly,
// a bird steps aside round one standing in its way, and one that makes no headway to its seed gives
// up on it for a while and goes for another. Now and then one puffs up and bows to a neighbour, or
// two close birds trade a quick jab and one scurries off. They also step round the kast, the lamp
// posts, the fence posts and feet, the figure and the cart. Come close to one and it bows.
//
// The birds are drawn in the map's 3D scene (billboard.js): sized in metres, so they scale with
// distance like everything else, and hidden by buildings, barriers and posts. The cart and the
// radargram are drawn above the map, so the parts of a bird in front of them are drawn again on a
// canvas above those.

import { pigeonSheets, plumage } from "./sprites.js";
import { local, PATCHES, inPolygon, boards, GROUND_LIMIT, KAST, LAMPS, PERSON } from "./dig.js";
import { fromRD } from "./rd.js";

const N = 8;
const BIRD_M = 0.34, BODY_PX = 26;               // a pigeon's length in metres, and in sprite pixels
const R_IDLE = 0.17, R_FOOD = 0.085;             // personal space (radius, m): normally, and at food
const ROOM = 0.45;                               // room a bird wants when it picks a spot to land
const WALK = 0.3, TROT = 0.54, HURRY = 0.72, RUN = 1.02; // m/s: stroll, trot, hurry, run
const FLY_OVER = 2.5;                            // food further than this: fly there
const REACH = 0.14;                              // a seed this close can be pecked
const G = 9.8;
const rand = (a, b) => a + Math.random() * (b - a);
const clamp = (x, a, b) => Math.min(b, Math.max(a, x));
const dist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);

export async function createFlock(api, canvas, reduce, gpr, bb) {
  const { map } = api;
  const sheet = await pigeonSheets();
  const [FW, FH] = sheet.frame, [FX, FY] = sheet.feet, A = sheet.anims;
  const anim = (name) => A[name] ?? A[{ takeoff: "fly", glide: "fly", land: "stand" }[name]] ?? A.stand;
  const now = () => performance.now();

  // ---- the ground: where a bird may stand ---------------------------------------------------
  // Obstacles are [s, o, r, pad, nx, ny]; (nx, ny) stretches a circle into a short capsule for a
  // barrier post's inverse-V foot, leaving the 1 m span under the planks open to walk through.
  const FENCE_FEET = boards().filter((b) => !b.gap).flatMap(({ e, pt, d0, len }) =>
    [d0 + 0.05, d0 + len - 0.05].map((d) => [...pt(d), 0.11, 0.15, -e[1] * 0.17, e[0] * 0.17]));
  const STATIC = [[KAST.s, KAST.o, 0.52, 0.2], ...LAMPS.map(([s, o]) => [s, o, 0.2, 0.16]), [PERSON.s, PERSON.o, 0.3, 0.16], ...FENCE_FEET];
  const obstacles = () => { const c = gpr?.cartAt?.(); return c ? [...STATIC, [c[0], c[1], 0.55, 0.22]] : STATIC; };
  function obsVec(p, [s, o, r, pad = 0.22, nx = 0, ny = 0]) {
    const u = nx || ny ? clamp(((p[0] - s) * nx + (p[1] - o) * ny) / (nx * nx + ny * ny), -1, 1) : 0;
    const cs = s + nx * u, co = o + ny * u, dx = p[0] - cs, dy = p[1] - co;
    return [dx, dy, Math.hypot(dx, dy), r, pad, cs, co];
  }
  const ground = (p) => p[1] >= GROUND_LIMIT.o && Math.hypot(p[0], p[1]) < 28 && obstacles().every((ob) => obsVec(p, ob)[2] > ob[2]);

  // ---- the birds ----------------------------------------------------------------------------
  const birds = [], seeds = [];
  const play = (b, name, loops = Infinity, rate = 1) => { b.anim = name; b.t0 = now(); b.loops = loops; b.rate = rate; };
  const done = (b) => (now() - b.t0) * b.rate >= anim(b.anim).ms * anim(b.anim).frames * b.loops;
  const spot = (b) => (b.mode === "air" ? b.flight.to : b.p);
  // free of other birds (where they stand, or where they are about to land)
  const free = (p, self, room = ROOM) => birds.every((o) => o === self || dist(spot(o), p) >= room);
  // a free spot near p, trying further out until one is found
  function freeNear(p, self, from = null, r0 = 0, room = ROOM) {
    for (let k = 0; k < 60; k++) {
      const r = r0 + 0.08 * k, a = from && k < 20 ? Math.atan2(from[1] - p[1], from[0] - p[0]) + rand(-1.1, 1.1) : rand(0, 2 * Math.PI);
      const q = [p[0] + Math.cos(a) * r, p[1] + Math.sin(a) * r];
      if (ground(q) && free(q, self, room)) return q;
    }
    return null;
  }

  const patch = PATCHES[0];
  const sexes = Array.from({ length: N }, (_, i) => (i < N / 2 ? "M" : "F"));
  for (let i = N - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [sexes[i], sexes[j]] = [sexes[j], sexes[i]]; }
  const maleIdxs = sexes.map((s, i) => (s === "M" ? i : -1)).filter((i) => i >= 0);
  const bossCount = Math.random() < 0.5 ? 1 : 2;
  const bossSet = new Set(maleIdxs.slice(0, bossCount));
  for (let i = 0; i < N; i++) {
    const b = { idx: i, sex: sexes[i], aggro: bossSet.has(i), p: [0, 0, 0], q: null, v: [0, 0], dir: Math.random() < 0.5 ? -1 : 1, sheet: plumage(), mode: "ground", act: "idle",
      goal: null, seed: null, flight: null, next: now() + rand(300, 3000), calm: 0, calmAfter: 0, notice: Infinity, alerted: false, think: 0,
      hop: now() + rand(60e3, 200e3), depart: Infinity, dest: null, scr: null,
      side: Math.random() < 0.5 ? -1 : 1, pace: rand(0.85, 1.18), speed: WALK, blocked: new Map(), best: Infinity, bestT: 0,
      crumbSpot: null, crumbUntil: 0, crumbDur: 4500, crumbStep: false, ateRound: false,
      preenUntil: 0, preenPause: 0, preenJoin: Infinity, loafUntil: 0, loafReadyAt: now() + rand(2500, 6000),
      partner: null, soc: null, fleeEnd: 0, flutterAt: Infinity,
      flushAt: Infinity, landAt: Infinity, skyT0: 0, skyFrom: null,
      orb: { dAng: rand(-0.45, 0.45), dR: rand(-12, 12), dZ: rand(-4.5, 4.5), wobble: rand(0, Math.PI * 2), glidePhase: rand(0, Math.PI * 2) } };
    const c = freeNear([patch[0] + rand(-patch[2], patch[2]) * 0.6, patch[1] + rand(-patch[2], patch[2]) * 0.6], b) ?? [patch[0], patch[1]];
    b.p = [c[0], c[1], 0];
    birds.push(b);
    play(b, "stand");
    b.t0 -= rand(0, 800);
  }
  const EDU_ORBIT = local(fromRD(255440, 473215));
  let phasePos = 0, phaseStep = "dig", skyMode = false, scaredAway = false;
  let orbitDir = Math.random() < 0.5 ? 1 : -1, orbitAngle = rand(0, Math.PI * 2);
  let nextMove = now() + rand(100e3, 200e3), checkStray = now() + 5000, nextSocial = now() + rand(3500, 7500);
  let postFeedSocial = false, wasHungry = false, lastFeedSpot = null, lastFeedAt = -Infinity, cartWas = null, cartVel = [0, 0], cartMoved = -Infinity;

  // ---- flights ------------------------------------------------------------------------------
  // A flight between two ground spots: a quick climb, a level stretch and a gliding descent,
  // along a slight curve. Short hops stay low; longer flights go up to a few metres.
  function fly(b, to, why) {
    const from = [b.p[0], b.p[1]], D = dist(from, to);
    const n = [-(to[1] - from[1]) / (D || 1), (to[0] - from[0]) / (D || 1)], bow = D * rand(-0.12, 0.12);
    const T = clamp(0.75 + D * 0.19, 0.85, 5), H = clamp(0.3 + D * 0.17, 0.45, 3.2);
    const lift = anim("takeoff") === A.takeoff ? 90 : 0;            // a crouch before the spring
    b.flight = { from, to, ctrl: [(from[0] + to[0]) / 2 + n[0] * bow, (from[1] + to[1]) / 2 + n[1] * bow], T: T * 1000, H, t0: now() + lift, why };
    b.mode = "air"; b.act = "fly"; b.goal = null; b.depart = Infinity; b.loafUntil = 0;
    if (why === "food") { b.crumbSpot = null; b.crumbUntil = 0; }
    play(b, "takeoff", 1);
  }
  function flightAt(f, t) {
    const u = clamp((t - f.t0) / f.T, 0, 1);
    const e = f.why === "return" ? 1 - (1 - u) * (1 - u) : u * u * (3 - 2 * u);
    const q = (i) => (1 - e) * (1 - e) * f.from[i] + 2 * (1 - e) * e * f.ctrl[i] + e * e * f.to[i];
    const z = f.z0 ? f.z0 * (1 - e) : f.H * Math.sin(Math.PI * u ** 0.8) ** 1.15;
    return { u, p: [q(0), q(1), z] };
  }
  function airStep(b, t) {
    const f = b.flight, { u, p } = flightAt(f, t);
    b.v = [(p[0] - b.p[0]) / 0.033, (p[1] - b.p[1]) / 0.033];
    const dz = p[2] - b.p[2];
    b.p = p;
    const landMs = anim("land").ms * anim("land").frames, left = f.t0 + f.T - t;
    if (b.anim === "takeoff" && done(b)) play(b, "fly", Infinity, 1);
    if (b.anim !== "land" && b.anim !== "takeoff") {
      if (left < landMs * 0.65 && A.land) play(b, "land", 1);
      else if ((b.anim === "glide" || (dz < -0.002 && u > 0.35)) && A.glide) { if (b.anim !== "glide") play(b, "glide"); }
      else if (b.anim !== "fly") play(b, "fly", Infinity, 1);
    }
    if (u >= 1) {
      b.p = [f.to[0], f.to[1], 0]; b.v = [0, 0]; b.mode = "ground"; b.flight = null;
      b.act = b.anim === "land" ? "land" : "idle"; b.next = t + rand(400, 1500);
      if (b.anim !== "land") play(b, "stand");
      if (f.why === "food" && !b.ateRound && lastFeedSpot && t - lastFeedAt < 20000) {
        b.crumbDur = rand(6000, 9500);
        b.crumbSpot = [lastFeedSpot[0], lastFeedSpot[1]];
        b.crumbUntil = t + b.crumbDur;
        b.next = t + rand(250, 700);
      }
    }
  }

  // ---- campus circling flight (Education view & GPR scare chain reaction) --------------------
  const ORBIT_COS = Math.cos(-0.28), ORBIT_SIN = Math.sin(-0.28);
  const SKY_SPEED = 11.5; // realistic pigeon cruising speed (m/s, ~41 km/h)
  function orbitPoint(b, t) {
    const o = b.orb;
    const ang = orbitAngle + o.dAng + 0.08 * Math.sin(t * 0.0005 + o.wobble);
    const rx = 72 + o.dR, ry = 46 + o.dR * 0.7;
    const lx = Math.cos(ang) * rx, ly = Math.sin(ang) * ry;
    const s = EDU_ORBIT[0] + lx * ORBIT_COS - ly * ORBIT_SIN;
    const off = EDU_ORBIT[1] + lx * ORBIT_SIN + ly * ORBIT_COS;
    const z = 22 + o.dZ + 2.8 * Math.sin(ang + o.wobble);
    return [s, off, z];
  }
  function launchSky(b, t) {
    clearSocial(b);
    b.seed = null; b.goal = null; b.flight = null; b.depart = Infinity; b.dest = null;
    b.preenUntil = 0; b.preenJoin = Infinity; b.loafUntil = 0; b.crumbSpot = null; b.crumbUntil = 0;
    b.flushAt = Infinity; b.landAt = Infinity; b.returnTo = null;
    const tgt = orbitPoint(b, t);
    const ang = Math.atan2(tgt[1] - b.p[1], tgt[0] - b.p[0]) + rand(-0.45, 0.45);
    b.mode = "sky"; b.act = "sky"; b.skyT0 = t;
    b.v3 = [Math.cos(ang) * 4.2, Math.sin(ang) * 4.2, 2.8];
    b.v = [b.v3[0], b.v3[1]];
    play(b, "takeoff", 1);
  }
  function flushFlock(t, origin, reason) {
    if (reason === "gpr") { scaredAway = true; seeds.length = 0; }
    // Align orbit phase near the dig site so the flock smoothly joins the circle without a mad dash
    if (!birds.some((b) => b.mode === "sky")) {
      const dx = PATCHES[0][0] - EDU_ORBIT[0], dy = PATCHES[0][1] - EDU_ORBIT[1];
      const lx = dx * ORBIT_COS + dy * ORBIT_SIN, ly = -dx * ORBIT_SIN + dy * ORBIT_COS;
      orbitAngle = Math.atan2(ly / 46, lx / 72) + orbitDir * 0.35;
    }
    const order = birds
      .filter((b) => b.mode !== "sky")
      .map((b) => [b, origin ? dist(b.p, origin) : rand(0, 1)])
      .sort((a, c) => a[1] - c[1]);
    order.forEach(([b], idx) => {
      b.landAt = Infinity; b.returnTo = null;
      const delay = reason === "gpr"
        ? (idx === 0 ? 0 : 75 + idx * 45 + rand(0, 65))
        : (idx * 90 + rand(0, 160));
      if (delay <= 0) launchSky(b, t);
      else b.flushAt = Math.min(b.flushAt, t + delay);
    });
    wake();
  }
  function landFlockBack(t) {
    // The exact same flock banks home from its current sky positions in a staggered wave
    const home = PATCHES[0];
    const order = birds
      .filter((b) => b.mode === "sky")
      .map((b) => [b, dist(b.p, home)])
      .sort((a, c) => a[1] - c[1]);
    for (const b of birds) b.flushAt = Infinity;
    order.forEach(([b], idx) => {
      b.landAt = t + idx * 140 + rand(0, 220);
      b.returnTo = null;
    });
    wake();
  }
  function skyStep(b, t, dt) {
    if (!b.v3) b.v3 = [b.v[0] || 0, b.v[1] || 0, 0];
    const returning = !skyMode && !scaredAway && t >= b.landAt;
    let tgt, maxSpd, steerRate;
    if (returning) {
      if (!b.returnTo) {
        const home = PATCHES[0];
        b.returnTo = freeNear([home[0] + rand(-home[2], home[2]) * 0.75, home[1] + rand(-home[2], home[2]) * 0.75], b) ?? [home[0], home[1]];
      }
      const dHoriz = dist(b.p, b.returnTo);
      // Hand off to the exact same smooth Bezier glide/land curve used for normal flights
      if (dHoriz <= 6.5 && b.p[2] <= 5.0) {
        const from = [b.p[0], b.p[1]], to = b.returnTo, z0 = Math.max(0.4, b.p[2]);
        const spd = Math.hypot(b.v3[0], b.v3[1]) || 4;
        const ux = b.v3[0] / spd, uy = b.v3[1] / spd;
        const ctrl = [from[0] + ux * dHoriz * 0.45, from[1] + uy * dHoriz * 0.45];
        const T = clamp((2 * dHoriz) / Math.max(3.8, spd), 0.75, 2.0) * 1000;
        b.mode = "air"; b.act = "fly"; b.landAt = Infinity; b.returnTo = null;
        b.flight = { from, to, ctrl, T, H: 0, z0, t0: t, why: "return" };
        if (b.anim !== "fly" && b.anim !== "glide") play(b, "fly", Infinity, 1.0);
        return;
      }
      const goalZ = clamp(dHoriz * 0.22, 1.4, 22);
      tgt = [b.returnTo[0], b.returnTo[1], goalZ];
      maxSpd = dHoriz < 11 ? clamp(dHoriz * 0.85, 4.2, SKY_SPEED) : SKY_SPEED * 1.1 * b.pace;
      steerRate = 2.4;
    } else {
      tgt = orbitPoint(b, t);
      const age = (t - b.skyT0) / 1000;
      const ramp = clamp(0.45 + age * 0.35, 0.45, 1);
      maxSpd = SKY_SPEED * ramp * b.pace;
      steerRate = 2.0;
    }
    const dx = tgt[0] - b.p[0], dy = tgt[1] - b.p[1], dz = tgt[2] - b.p[2];
    const d3 = Math.hypot(dx, dy, dz) || 1;
    const desSpd = returning ? maxSpd : Math.min(maxSpd, Math.max(4.5, d3 * 0.85));
    const des = [(dx / d3) * desSpd, (dy / d3) * desSpd, clamp((dz / d3) * desSpd, -4.5, 4.2)];
    const a = 1 - Math.exp(-steerRate * dt);
    b.v3[0] += (des[0] - b.v3[0]) * a;
    b.v3[1] += (des[1] - b.v3[1]) * a;
    b.v3[2] += (des[2] - b.v3[2]) * a;
    b.p[0] += b.v3[0] * dt;
    b.p[1] += b.v3[1] * dt;
    b.p[2] = Math.max(0, b.p[2] + b.v3[2] * dt);
    b.v = [b.v3[0], b.v3[1]];

    if (b.anim === "takeoff" && done(b)) play(b, "fly", Infinity, 1.0);
    if (b.anim !== "takeoff") {
      const wantGlide = !returning && (t - b.skyT0) > 2200 && A.glide && Math.sin(t * 0.0011 + b.orb.glidePhase) > 0.48;
      if (wantGlide && b.anim !== "glide") play(b, "glide");
      else if (!wantGlide && b.anim !== "fly") play(b, "fly", Infinity, 1.0);
    }
  }

  // ---- food & social ------------------------------------------------------------------------
  const food = () => seeds.filter((s) => !s.gone);
  const where = (s) => (s.state === "ground" ? s.p : s.land);
  function rememberCrumb(b, spot, t, fresh = false, dur = null) {
    if (!b.crumbSpot || fresh) b.crumbDur = dur ?? rand(3200, 6200);
    b.crumbSpot = [spot[0], spot[1]];
    b.crumbUntil = t + b.crumbDur;
  }
  // Personal space: small while eating, then easing back to R_IDLE while hunting for crumbs.
  function radius(b, t = now()) {
    if (b.act === "eat" || (b.seed && dist(b.p, where(b.seed)) < 0.7)) return R_FOOD;
    if (b.crumbSpot && t < b.crumbUntil) {
      const u = clamp(1 - (b.crumbUntil - t) / (b.crumbDur || 8000), 0, 1);
      return R_FOOD + (R_IDLE - R_FOOD) * u * u * (3 - 2 * u);
    }
    return R_IDLE;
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
  const avail = (b, force = false) => b.mode === "ground" && (force ? b.act !== "eat" && b.act !== "land" : !b.seed && b.depart === Infinity && ["idle", "walk", "peck", "look"].includes(b.act));
  function startPreen(b, t, long = false) {
    if (t < b.calmAfter) return;
    clearSocial(b); b.goal = null; b.v = [0, 0];
    b.preenUntil = long ? t + rand(9000, 16000) : t + rand(1100, 2200);
    b.preenPause = 0; b.preenJoin = Infinity;
    b.act = "preen";
    play(b, "preen", long ? (Math.random() < 0.5 ? 1 : 2) : 1, rand(0.92, 1.08));
    if (long) {
      // Contagious flock preening: nearby calm birds catch on with a natural staggered delay
      for (const o of birds) {
        if (o === b || o.mode !== "ground" || o.seed || o.preenUntil > t || t < o.calmAfter) continue;
        if (!["idle", "walk", "look", "peck"].includes(o.act)) continue;
        if (dist(o.p, b.p) < 2.8 && Math.random() < 0.8) {
          o.preenJoin = Math.min(o.preenJoin, t + rand(700, 2800));
        }
      }
    }
  }
  function stepPreen(b, t) {
    if (b.preenUntil <= 0) return false;
    b.v = [b.v[0] * 0.7, b.v[1] * 0.7];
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
  function startCourt(t = now(), force = false) {
    const pairs = [], count = birds.length;
    for (let i = 0; i < count; i++) for (let j = 0; j < count; j++) {
      if (i === j || birds[i].sex !== "M" || birds[j].sex !== "F") continue;
      if (!avail(birds[i], force) || !avail(birds[j], force)) continue;
      const d = dist(birds[i].p, birds[j].p);
      if (d > 0.3 && d < 2.6) pairs.push([birds[i], birds[j], d]);
    }
    let pick = pairs.length ? pairs[Math.floor(Math.random() * pairs.length)] : null;
    if (!pick && force) {
      let best = Infinity;
      for (let i = 0; i < count; i++) for (let j = 0; j < count; j++) {
        if (i === j || birds[i].sex !== "M" || birds[j].sex !== "F") continue;
        if (!avail(birds[i], true) || !avail(birds[j], true)) continue;
        const d = Math.abs(dist(birds[i].p, birds[j].p) - 0.8);
        if (d < best) { best = d; pick = [birds[i], birds[j]]; }
      }
    }
    if (!pick) return null;
    const [a, c] = pick;
    clearSocial(a); clearSocial(c); a.goal = null; c.goal = null;
    const dur = rand(4500, 7500);
    a.act = "court"; a.partner = c;
    a.soc = { phase: "approach", ang: Math.atan2(a.p[1] - c.p[1], a.p[0] - c.p[0]), orbitDir: Math.random() < 0.5 ? -1 : 1, passUntil: 0, bowAt: t + rand(2600, 4200), end: t + dur };
    c.act = "courted"; c.partner = a;
    c.soc = { phase: "wait", spd: WALK * rand(0.42, 0.5) * c.pace, awayAng: Math.atan2(c.p[1] - a.p[1], c.p[0] - a.p[0]), pauseUntil: 0, moveUntil: 0, end: t + dur + 1200 };
    if (force) wake();
    return [a, c];
  }
  function startFight(t = now(), force = false, bossOnly = false) {
    const bossPairs = [], closePairs = [], count = birds.length;
    for (let i = 0; i < count; i++) for (let j = 0; j < count; j++) {
      if (i === j || !avail(birds[i], force) || !avail(birds[j], force)) continue;
      const d = dist(birds[i].p, birds[j].p);
      if (birds[i].aggro && (force || d < 1.85)) {
        const prio = d - (birds[j].sex === "M" ? 0.65 : 0) - (birds[j].aggro ? 0.35 : 0);
        bossPairs.push([birds[i], birds[j], prio]);
      } else if (!bossOnly && i < j && (force || d < 0.90)) {
        closePairs.push([birds[i], birds[j], d]);
      }
    }
    let a, c, isBoss = false;
    if (bossPairs.length) {
      bossPairs.sort((x, y) => x[2] - y[2]);
      [a, c] = bossPairs[Math.floor(Math.random() * Math.min(force ? 1 : 3, bossPairs.length))];
      isBoss = true;
    } else if (closePairs.length) {
      closePairs.sort((x, y) => x[2] - y[2]);
      [a, c] = closePairs[Math.floor(Math.random() * Math.min(force ? 1 : 3, closePairs.length))];
      if (a.sex === "F" && c.sex === "F") { if (!force && Math.random() > 0.10) return null; }
      else if (a.sex === "F" && c.sex === "M") { if (Math.random() < 0.92) [a, c] = [c, a]; }
      else if (a.sex === "M" && c.sex === "F") { if (Math.random() < 0.08) [a, c] = [c, a]; }
      else if (Math.random() < 0.5) [a, c] = [c, a];
    } else return null;
    clearSocial(a); clearSocial(c); a.goal = null; c.goal = null;
    // Males fight back ~50% (boss males ~62%); females are much less likely to fight back (~14%)
    const fightBack = c.sex === "F" ? 0.14 : (c.aggro ? 0.62 : 0.50);
    const mutual = Math.random() < fightBack;
    const loser = mutual ? (Math.random() < 0.5 ? a : c) : c;
    const backDown = isBoss && !mutual && Math.random() < (c.sex === "F" ? 0.35 : 0.18);
    a.calmAfter = t + rand(20e3, 30e3); c.calmAfter = t + rand(20e3, 30e3);
    a.stillSince = t; c.stillSince = t;
    a.preenUntil = 0; a.preenJoin = Infinity; a.loafUntil = 0;
    c.preenUntil = 0; c.preenJoin = Infinity; c.loafUntil = 0;
    a.act = "spar"; a.partner = c; c.act = "spar"; c.partner = a;
    if (isBoss) {
      a.v = [0, 0]; a.face = [c.p[0] - a.p[0], c.p[1] - a.p[1]];
      a.soc = { phase: "display", boss: true, mutual, loser, backDown, fleeAt: Infinity, end: t + 4200 };
      c.soc = { phase: "wait", boss: true, mutual, loser, backDown, fleeAt: Infinity, end: t + 4200 };
      play(a, "bow", 1, 1.3);
    } else {
      a.soc = { phase: dist(a.p, c.p) <= 0.26 ? "strike" : "charge", boss: false, mutual, loser, backDown: false, fleeAt: Infinity, end: t + 3400 };
      c.soc = { phase: "wait", boss: false, mutual, loser, backDown: false, fleeAt: Infinity, end: t + 3400 };
    }
    if (force) wake();
    return [a, c];
  }
  // The seed to go for: the nearest, counting a crowded one as further away; not one a closer bird
  // is already going for, nor one this bird recently could not get at.
  function choose(b, t) {
    let best = null, bd = Infinity;
    for (const s of food()) {
      if ((b.blocked.get(s) ?? 0) > t) continue;
      const w = where(s), d = dist(b.p, w);
      const rival = s.by && s.by !== b && s.by.seed === s ? dist(spot(s.by), w) : Infinity;
      if (rival + 0.1 < d) continue;
      const crowd = birds.reduce((n, o) => n + (o !== b && o.mode === "ground" && dist(o.p, w) < 0.22 ? 1 : 0), 0);
      if (d + crowd * 0.3 < bd) { bd = d + crowd * 0.3; best = s; }
    }
    if (best) best.by = b;
    return best;
  }

  // ---- walking ------------------------------------------------------------------------------
  // Towards the goal: keeping room from the others, stepping smoothly around one in the way, and
  // round the obstacles.
  function blockedAhead(b, goal, maxD = 0.55) {
    const dx = goal[0] - b.p[0], dy = goal[1] - b.p[1], l = Math.hypot(dx, dy);
    if (l < 1e-4) return null;
    const ux = dx / l, uy = dy / l;
    for (const o of birds) {
      if (o === b || o === b.partner || o.mode !== "ground") continue;
      const toX = o.p[0] - b.p[0], toY = o.p[1] - b.p[1], m = Math.hypot(toX, toY);
      if (m < 1e-4 || m >= maxD) continue;
      if ((ux * toX + uy * toY) / m > 0.25) return o;
    }
    return null;
  }
  function walk(b, goal, speed, dt, animName = "walk") {
    const d = [goal[0] - b.p[0], goal[1] - b.p[1]], l = Math.hypot(...d), u = [d[0] / (l || 1), d[1] / (l || 1)];
    const want = [u[0] * Math.min(speed, l * 3), u[1] * Math.min(speed, l * 3)];
    const rb = radius(b), soft = 0.5 + 0.5 * ((rb - R_FOOD) / (R_IDLE - R_FOOD));
    for (const o of birds) {
      if (o === b || o.mode !== "ground") continue;
      const toX = o.p[0] - b.p[0], toY = o.p[1] - b.p[1], m = Math.hypot(toX, toY);
      if (m < 1e-4) continue;
      const ox = toX / m, oy = toY / m;
      if (o === b.partner) {
        if (m < 0.18) { const k = ((0.18 - m) / 0.18) * speed * 0.6; want[0] -= ox * k; want[1] -= oy * k; }
        continue;
      }
      const eating = Boolean(b.seed || b.act === "eat");
      const postFeed = !eating && b.crumbSpot && now() < b.crumbUntil ? clamp((b.crumbUntil - now()) / (b.crumbDur || 5000), 0, 1) : 0;
      const need = rb + radius(o);
      // room: generous polite personal space when calm; tight bunching at food, easing back smoothly during crumb search
      const margin = eating ? 0.12 : 0.34 - 0.18 * postFeed;
      if (m < need + margin) {
        const k = ((need + margin - m) / (need + margin)) * speed * (eating ? 0.65 : 1.05 - 0.3 * postFeed) * soft;
        want[0] -= ox * k; want[1] -= oy * k;
      }
      // in the way: ahead within reach — when not eating, cancel forward motion completely and curve around
      const dot = u[0] * ox + u[1] * oy;
      const aheadReach = eating ? 0.45 : 0.78 - 0.28 * postFeed;
      if (speed > 0 && l > 0.04 && m < aheadReach && dot > (eating ? 0.3 : 0.15)) {
        const closeness = clamp((aheadReach - m) / aheadReach, 0, 1);
        const into = want[0] * ox + want[1] * oy;
        if (into > 0) {
          const yieldK = eating ? clamp(closeness * 1.05 * dot, 0, 0.9) : clamp((aheadReach - m) / 0.28, 0, 1);
          want[0] -= ox * into * yieldK; want[1] -= oy * into * yieldK;
        }
        const cross = u[0] * oy - u[1] * ox;
        const headOn = (o.v[0] * u[0] + o.v[1] * u[1]) < -0.04;
        const side = headOn ? -1 : (Math.abs(cross) > 0.12 ? -Math.sign(cross) : (b.idx % 2 ? 1 : -1));
        const k = speed * (eating ? 0.75 : 1.12) * (0.3 + 0.7 * closeness);
        want[0] += -u[1] * side * k; want[1] += u[0] * side * k;
      }
    }
    for (const ob of obstacles()) {
      const [ex, ey, m, r, rawPad] = obsVec(b.p, ob);
      const pad = b.seed ? Math.min(rawPad, 0.12) : rawPad, reach = r + pad;
      if (m > 0 && m < reach) {
        // push out, and slide round cleanly without oscillating straight-on
        const k = ((reach - m) / pad) * speed, t = [-ey / m, ex / m];
        const dot = t[0] * d[0] + t[1] * d[1], side = Math.abs(dot) > 0.15 * l ? Math.sign(dot) : b.side;
        want[0] += (ex / m) * k + t[0] * side * k; want[1] += (ey / m) * k + t[1] * side * k;
      }
    }
    const a = Math.min(1, dt * 9);
    b.v = [b.v[0] + (want[0] - b.v[0]) * a, b.v[1] + (want[1] - b.v[1]) * a];
    b.p[0] += b.v[0] * dt; b.p[1] += b.v[1] * dt;
    const v = Math.hypot(...b.v);
    // walk/strut and stand with a little hysteresis, so a bird at the threshold does not flicker
    if (v > (b.anim === animName ? 0.025 : 0.06)) {
      if (b.anim !== animName) play(b, animName);
      b.rate = animName === "strut" ? clamp(v / WALK, 0.85, 1.35) : clamp(v / WALK, 0.52, 2.7);
    } else if (b.anim === animName) play(b, "stand");
    return l;
  }

  // ---- one step of the simulation -------------------------------------------------------------
  function step(dt) {
    const t = now();
    for (const b of birds) b.q = [...b.p];
    stepSeeds(dt);
    const left = food(), hungry = left.length > 0;
    const crumbing = birds.some((b) => b.crumbSpot && t < b.crumbUntil);
    const groundBirds = birds.filter((b) => b.mode === "ground");
    const centre = groundBirds.length ? [0, 1].map((i) => groundBirds.reduce((a, b) => a + b.p[i], 0) / groundBirds.length) : [patch[0], patch[1]];

    // Now and then the group moves to another patch nearby: one goes, most follow.
    if (!hungry && !crumbing && t > nextMove) {
      nextMove = t + rand(120e3, 240e3);
      const near = PATCHES.filter((p) => { const d = dist(p, centre); return d > 3 && d < 13; });
      if (near.length && groundBirds.length === birds.length && birds.length > 0) {
        const to = near[Math.floor(Math.random() * near.length)], lead = birds[Math.floor(Math.random() * birds.length)];
        for (const b of birds) {
          if (b !== lead && Math.random() < 0.15) continue;
          b.dest = [to[0] + rand(-to[2], to[2]) * 0.7, to[1] + rand(-to[2], to[2]) * 0.7];
          b.depart = b === lead ? t : t + rand(400, 2600);
        }
      }
    }
    // A bird left far from the others joins them again after a while.
    if (t > checkStray) {
      checkStray = t + 5000;
      for (const b of groundBirds) if (!hungry && !(b.crumbSpot && t < b.crumbUntil) && b.depart === Infinity && dist(b.p, centre) > 7 && Math.random() < 0.5) { b.dest = centre; b.depart = t + rand(1000, 6000); }
    }
    // Lively social life: bowing displays and pecking squabbles with synced running/flying away.
    const socialCount = birds.filter((b) => ["court", "courted", "spar", "flee", "victory"].includes(b.act)).length;
    if (!hungry && postFeedSocial && crumbing) {
      const crowdedPair = groundBirds.some((a, i) => groundBirds.slice(i + 1).some((c) => dist(a.p, c.p) < 0.55));
      if (crowdedPair) { nextSocial = Math.min(nextSocial, t + rand(1200, 3000)); postFeedSocial = false; }
    }
    if (!hungry && socialCount < 3 && t > nextSocial) {
      nextSocial = t + rand(6500, 12500);
      const veryClose = groundBirds.some((a, i) => groundBirds.slice(i + 1).some((c) => avail(a) && avail(c) && dist(a.p, c.p) < 0.55));
      if (veryClose ? Math.random() < 0.52 : Math.random() < 0.38) { if (!startFight(t)) startCourt(t); }
      else if (!startCourt(t)) startFight(t);
    }

    // Visual chain reaction: birds heading or flying to seed alert nearby neighbours.
    if (!hungry) {
      if (wasHungry && lastFeedSpot) {
        for (const b of birds) {
          if (b.mode !== "ground") continue;
          const interested = Boolean(b.seed || b.ateRound || b.alerted || t >= b.notice || (b.crumbSpot && t < b.crumbUntil) || dist(b.p, lastFeedSpot) < 3.5);
          if (!interested) continue;
          if (!b.ateRound) {
            b.crumbDur = rand(6500, 10500);
            b.crumbUntil = t + b.crumbDur;
            b.crumbSpot = [lastFeedSpot[0], lastFeedSpot[1]];
            if (!["eat", "land", "court", "courted", "spar", "flee", "victory"].includes(b.act)) {
              const ang = rand(0, 2 * Math.PI), r2 = rand(0.08, 0.55);
              let g = [lastFeedSpot[0] + Math.cos(ang) * r2, lastFeedSpot[1] + Math.sin(ang) * r2];
              if (!ground(g)) g = freeNear(lastFeedSpot, b, b.p, 0.1, 0.18) ?? (ground(lastFeedSpot) ? [...lastFeedSpot] : null);
              if (g) {
                b.goal = g; b.speed = WALK * rand(1.05, 1.45) * b.pace; b.act = "walk"; b.crumbStep = true;
                b.next = t + clamp(dist(b.p, g) * 900, 400, 3200);
              }
            }
          } else {
            const minDur = rand(3500, 6200);
            if (!b.crumbSpot) b.crumbSpot = [lastFeedSpot[0], lastFeedSpot[1]];
            b.crumbDur = Math.max(b.crumbDur || 0, minDur);
            b.crumbUntil = Math.max(b.crumbUntil, t + minDur);
          }
        }
      }
      for (const b of birds) { b.notice = Infinity; b.alerted = false; }
    } else {
      for (const a of birds) {
        const flyingFood = a.mode === "air" && a.flight?.why === "food";
        const movingFood = a.mode === "ground" && a.seed && t >= a.notice;
        if (!flyingFood && !movingFood) continue;
        const reach = flyingFood ? 7 : 4.5;
        for (const o of birds) {
          if (o === a || o.mode !== "ground" || o.alerted || o.notice <= t + 750) continue;
          const d = dist(o.p, a.p);
          if (d < reach) { o.notice = Math.min(o.notice, t + rand(240, 580) + d * 55); o.alerted = true; }
        }
      }
    }
    wasHungry = hungry;

    // Education circling & GPR scare lifecycle
    const z = map.getZoom();
    const zoomedOut = phasePos >= 3.45 || z <= 17.3;
    const zoomedIn = phasePos < 3.3 && z >= 18.2;
    if (zoomedOut && !skyMode) {
      skyMode = true;
      scaredAway = false;
      flushFlock(t, null, "edu");
    } else if (zoomedIn && skyMode) {
      skyMode = false;
      if (!scaredAway) landFlockBack(t);
    }
    if (birds.some((b) => b.mode === "sky")) orbitAngle += orbitDir * 0.21 * dt;

    // the cart, if it has rolled in the last third of a second — pre-emptively spooks the whole flock
    const cart = gpr?.cartAt?.();
    if (cart && cartWas && dist(cart, cartWas) > 0.002) {
      cartMoved = t;
      cartVel = [(cart[0] - cartWas[0]) / dt, (cart[1] - cartWas[1]) / dt];
    } else if (t - cartMoved > 260) {
      cartVel = [0, 0];
    }
    cartWas = cart;
    const rolling = cart && t - cartMoved < 320;
    if (rolling && !skyMode && !scaredAway) {
      const ahead = [cart[0] + clamp(cartVel[0] * 0.45, -2.5, 2.5), cart[1] + clamp(cartVel[1] * 0.45, -2.5, 2.5)];
      const spooked = birds.find((b) => b.mode === "ground" && (dist(b.p, cart) < 1.95 || dist(b.p, ahead) < 1.55));
      if (spooked) flushFlock(t, cart, "gpr");
    }

    for (const b of birds) {
      if (b.mode !== "sky" && t >= b.flushAt) { launchSky(b, t); }
      if (b.mode === "sky") {
        skyStep(b, t, dt);
        continue;
      }
      if (b.mode === "air") { b.loafReadyAt = t + 3200; airStep(b, t); continue; }
      if (b.act === "land") { if (done(b)) { b.act = "idle"; b.loafReadyAt = Math.max(b.loafReadyAt || 0, t + 3000); play(b, "stand"); } else continue; }

      // wake from loafing if the cart rolls nearby (even before the full scare radius)
      if (rolling && b.act === "loaf" && dist(b.p, cart) < 2.6) {
        b.loafUntil = 0; b.act = "idle"; b.next = t + rand(300, 900); play(b, "stand");
      }

      if (hungry && t >= b.notice) {
        b.preenUntil = 0; b.preenJoin = Infinity;
        if (b.act === "loaf") { b.loafUntil = 0; b.act = "idle"; play(b, "stand"); }
      }

      // Finish an eat peck cleanly even if the last grain just disappeared.
      if (b.act === "eat") {
        if (b.seed) rememberCrumb(b, where(b.seed), t);
        if (done(b)) {
          const s = b.seed;
          if (s && !s.gone && s.state === "ground" && dist(b.p, s.p) < REACH + 0.06) {
            b.ateRound = true;
            rememberCrumb(b, s.p, t, true, rand(4800, 8200));
            s.gone = true; seeds.splice(seeds.indexOf(s), 1);
          }
          b.seed = null; b.act = "idle"; b.loafReadyAt = Math.max(b.loafReadyAt || 0, t + 2500); b.next = t + rand(200, 600); play(b, "stand");
        }
        continue;
      }

      // Food: the nearest seed it can get at. Walk to it, or fly when it is far.
      if (hungry && t >= b.notice) {
        if (b.soc || b.partner || ["court", "courted", "spar", "flee", "victory"].includes(b.act)) {
          clearSocial(b); b.goal = null; b.act = "idle";
        }
        if (!b.seed || b.seed.gone || b.seed.by !== b || t > b.think) {
          const was = b.seed;
          b.seed = choose(b, t); b.think = t + 350;
          if (b.seed !== was) { b.best = Infinity; b.bestT = t; }
        }
        if (b.seed) {
          const target = where(b.seed);
          if (dist(b.p, target) > FLY_OVER) {
            const to = freeNear(target, b, b.p, 0.25, 0.28) ?? freeNear(target, b, b.p, 0.35, 0.18);
            if (to) { fly(b, to, "food"); continue; }
          }
          const l = walk(b, target, HURRY, dt);
          b.act = "walk";
          if (l < 0.9) rememberCrumb(b, target, t);
          // headway: if it has not got closer for a while, it cannot get at this one; try another
          if (l < b.best - 0.04) { b.best = l; b.bestT = t; }
          else if (t - b.bestT > 900) { b.blocked.set(b.seed, t + 6000); b.seed = null; b.best = Infinity; continue; }
          if (l < REACH && b.seed.state === "ground") {
            rememberCrumb(b, target, t, true);
            b.v = [0, 0]; b.act = "eat"; play(b, "peck", 1, 1.35);
            b.face = [target[0] - b.p[0], target[1] - b.p[1]];
          }
          continue;
        }
        let nearSeed = null, nd = Infinity;
        for (const s of left) { const d = dist(b.p, where(s)); if (d < nd) { nd = d; nearSeed = s; } }
        if (nearSeed && nd > FLY_OVER) {
          const target = where(nearSeed);
          const to = freeNear(target, b, b.p, 0.45, 0.28) ?? freeNear(target, b, b.p, 0.55, 0.18);
          if (to) { fly(b, to, "food"); continue; }
        }
        if (nearSeed && nd < 0.9) rememberCrumb(b, where(nearSeed), t);
        if (!(b.crumbSpot && t < b.crumbUntil)) {
          // nothing it can get at just now: wait, looking, at the edge of the crowd
          walk(b, b.p, 0, dt);
          if (b.act !== "wait" || (b.anim !== "walk" && done(b))) play(b, Math.random() < 0.5 ? "look" : "stand", 1);
          b.act = "wait";
          continue;
        }
      }
      if (!hungry) { b.seed = null; b.notice = Infinity; b.alerted = false; b.blocked.clear(); if (b.act === "wait") b.act = "idle"; }

      // Courting (male bow -> tail-dragging strut passes; coy female backing up slowly), boss dominance & jab fights.
      if (b.act === "court") {
        const c = b.partner;
        if (!c || c.mode !== "ground" || t > b.soc.end || dist(b.p, c.p) > 2.2) {
          if (c && c.partner === b) c.partner = null;
          b.partner = null; b.soc = null; b.act = "idle"; b.v = [0, 0]; b.next = t + rand(500, 1500); play(b, "stand");
          continue;
        }
        if (b.soc.phase === "approach") {
          if (dist(b.p, c.p) > 0.34) { walk(b, c.p, TROT * b.pace, dt); continue; }
          b.v = [0, 0]; b.face = [c.p[0] - b.p[0], c.p[1] - b.p[1]];
          b.soc.phase = "bow";
          play(b, "bow", 2);
          if (c.act === "courted" && c.soc?.phase === "wait") {
            c.v = [0, 0]; c.soc.phase = "react";
            c.soc.awayAng = Math.atan2(c.p[1] - b.p[1], c.p[0] - b.p[0]) + rand(-0.45, 0.45);
            c.face = [Math.cos(c.soc.awayAng), Math.sin(c.soc.awayAng)];
            play(c, "look", 1);
            c.soc.pauseUntil = t + rand(450, 850);
          }
          continue;
        }
        if (b.soc.phase === "bow") {
          b.v = [0, 0]; b.face = [c.p[0] - b.p[0], c.p[1] - b.p[1]];
          if (done(b)) {
            b.soc.phase = "strut";
            b.soc.ang = Math.atan2(b.p[1] - c.p[1], b.p[0] - c.p[0]);
            b.soc.passUntil = t + rand(950, 1650);
            play(b, "strut", Infinity, 1.0);
          }
          continue;
        }
        if (t >= b.soc.passUntil) { b.soc.orbitDir = -b.soc.orbitDir; b.soc.passUntil = t + rand(950, 1650); }
        if (t >= b.soc.bowAt && dist(b.p, c.p) < 0.65) {
          b.soc.phase = "bow"; b.soc.bowAt = t + rand(2800, 4200);
          b.v = [0, 0]; b.face = [c.p[0] - b.p[0], c.p[1] - b.p[1]];
          play(b, "bow", 1);
          continue;
        }
        b.soc.ang += b.soc.orbitDir * dt * 1.65;
        const arc = [c.p[0] + Math.cos(b.soc.ang) * 0.34, c.p[1] + Math.sin(b.soc.ang) * 0.34];
        walk(b, ground(arc) ? arc : c.p, WALK * 1.18 * b.pace, dt, "strut");
        continue;
      }
      if (b.act === "courted") {
        const a = b.partner;
        if (!a || t > b.soc.end) {
          b.partner = null; b.soc = null; b.goal = null; b.v = [0, 0];
          if (Math.random() < 0.35 && t >= b.calmAfter) startPreen(b, t, false);
          else { b.act = "idle"; b.next = t + rand(450, 1400); play(b, "stand"); }
          continue;
        }
        if (b.soc.phase === "wait") {
          b.v = [b.v[0] * 0.7, b.v[1] * 0.7];
          if (b.anim === "walk") play(b, "stand");
          continue;
        }
        if (b.soc.phase === "react" || b.soc.phase === "pause") {
          b.v = [b.v[0] * 0.7, b.v[1] * 0.7];
          if (b.anim === "walk") play(b, "stand");
          if (t >= b.soc.pauseUntil && (b.anim !== "look" || done(b))) {
            b.soc.phase = "backup";
            b.soc.awayAng = Math.atan2(b.p[1] - a.p[1], b.p[0] - a.p[0]) + rand(-0.6, 0.6);
            b.soc.moveUntil = t + rand(900, 1550);
          } else if (b.anim === "look" && done(b)) play(b, "stand");
          continue;
        }
        // Coy slow back-up: unhurried drift away, never sprinting
        if (t >= b.soc.moveUntil) {
          b.soc.phase = "pause"; b.soc.pauseUntil = t + rand(650, 1300); b.v = [0, 0];
          b.face = [Math.cos(b.soc.awayAng + 0.7), Math.sin(b.soc.awayAng + 0.7)];
          play(b, Math.random() < 0.72 ? "look" : "stand", 1);
          continue;
        }
        let target = [b.p[0] + Math.cos(b.soc.awayAng) * 0.45, b.p[1] + Math.sin(b.soc.awayAng) * 0.45];
        if (!ground(target)) {
          b.soc.awayAng += 0.9;
          target = [b.p[0] + Math.cos(b.soc.awayAng) * 0.45, b.p[1] + Math.sin(b.soc.awayAng) * 0.45];
        }
        if (ground(target)) walk(b, target, b.soc.spd, dt);
        else { b.v = [0, 0]; if (b.anim === "walk") play(b, "stand"); }
        continue;
      }
      if (b.act === "spar") {
        const o = b.partner;
        if (!o || o.mode !== "ground" || t > b.soc.end) { b.calmAfter = Math.max(b.calmAfter, t + rand(20e3, 30e3)); b.stillSince = t; clearSocial(b); b.act = "idle"; b.next = t + rand(300, 1000); play(b, "stand"); continue; }
        if (b.soc.phase === "display") {
          b.v = [0, 0]; b.face = [o.p[0] - b.p[0], o.p[1] - b.p[1]];
          if (done(b)) {
            // Direct aggressive charge (distinct from courting's tail-dragging strut dance)
            b.soc.phase = dist(b.p, o.p) <= 0.27 ? "strike" : "charge";
            if (o.act === "spar" && o.soc?.phase === "wait") {
              o.v = [0, 0]; o.face = [b.p[0] - o.p[0], b.p[1] - o.p[1]];
              play(o, b.soc.mutual ? "bow" : "look", 1, b.soc.mutual ? 1.25 : 1);
            }
          }
          continue;
        }
        if (b.soc.phase === "charge") {
          const d = dist(b.p, o.p);
          if (b.soc.backDown && d < 0.52 && o.act === "spar" && o.soc) { o.soc.fleeAt = t; continue; }
          if (d > 0.24) { walk(b, o.p, RUN * 0.94 * b.pace, dt); continue; }
          b.soc.phase = "strike";
        }
        if (b.soc.phase === "strike") {
          const dx = o.p[0] - b.p[0], dy = o.p[1] - b.p[1], d = Math.hypot(dx, dy) || 1;
          b.v = [(dx / d) * 0.45, (dy / d) * 0.45]; b.face = [dx, dy];
          play(b, "jab", b.soc.mutual ? 2 : (Math.random() < 0.45 ? 1 : 2));
          b.soc.phase = "jab";
          if (o.act === "spar" && o.soc) {
            if (b.soc.mutual) {
              o.v = [(-dx / d) * 0.35, (-dy / d) * 0.35]; o.face = [-dx, -dy];
              play(o, "jab", 1); o.soc.phase = "jab";
              b.soc.loser.soc.fleeAt = t + rand(340, 480);
            } else { o.face = [-dx, -dy]; o.soc.fleeAt = t + 140; }   // synced with the jab impact frame
          }
          continue;
        }
        b.v = [b.v[0] * 0.76, b.v[1] * 0.76];
        if (b.anim === "walk" || b.anim === "strut") play(b, "stand");
        b.face = [o.p[0] - b.p[0], o.p[1] - b.p[1]];
        if (b === b.soc.loser && t >= b.soc.fleeAt) {
          const win = o, wasMutual = b.soc.mutual;
          b.partner = null; b.soc = null; b.crumbSpot = null; b.crumbUntil = 0;
          b.calmAfter = t + rand(20e3, 30e3); b.loafReadyAt = Math.max(b.loafReadyAt || 0, b.calmAfter);
          win.partner = null; win.soc = null; win.v = [0, 0]; win.face = [b.p[0] - win.p[0], b.p[1] - win.p[1]];
          win.calmAfter = t + rand(20e3, 30e3); win.loafReadyAt = Math.max(win.loafReadyAt || 0, win.calmAfter);
          if (wasMutual) {
            // Victim retaliated: winner stays pumped up and holds a dominance stance
            win.act = "victory"; win.next = t + rand(950, 1750);
            if (win.anim !== "jab" && Math.random() < 0.7) play(win, "bow", 1);
          } else {
            // Victim just fled: attacker loses interest right away
            win.act = "idle"; win.next = t + rand(180, 480);
            if (win.anim !== "jab") play(win, "stand");
          }
          const baseA = Math.atan2(b.p[1] - win.p[1], b.p[0] - win.p[0]);
          const flyOff = Math.random() < 0.16;
          let g = null;
          for (let k = 0; k < 24; k++) {
            const spread = k < 14 ? 0.85 : Math.PI, ang = baseA + rand(-spread, spread), r = flyOff ? rand(1.6, 2.9) : rand(1.1, 2.1);
            const q = [b.p[0] + Math.cos(ang) * r, b.p[1] + Math.sin(ang) * r];
            if (ground(q) && free(q, b, 0.26)) { g = q; break; }
          }
          g = g ?? freeNear(b.p, b, null, 1.1, 0.25);
          if (g) {
            if (flyOff && dist(b.p, g) > 1.1) { fly(b, g, "flee"); continue; }
            b.act = "flee"; b.goal = g; b.fleeEnd = t + 2600; b.flutterAt = Infinity;
            b.speed = RUN * rand(0.95, 1.15) * b.pace;
            b.face = [g[0] - b.p[0], g[1] - b.p[1]];
            play(b, "walk", Infinity, 2.45);
          } else { b.act = "idle"; play(b, "stand"); }
          continue;
        }
        if ((b.soc.phase === "jab" || b.anim === "bow" || b.anim === "look") && done(b)) play(b, "stand");
        continue;
      }
      if (b.act === "victory") {
        b.v = [b.v[0] * 0.7, b.v[1] * 0.7];
        if (b.anim === "jab" && done(b)) play(b, b.aggro && Math.random() < 0.55 ? "bow" : Math.random() < 0.65 ? "look" : "stand", 1);
        if (t > b.next && (b.anim !== "jab" || done(b)) && (b.anim !== "bow" || done(b))) { b.act = "idle"; b.next = t + rand(350, 1100); play(b, "stand"); }
        continue;
      }
      if (b.act === "flee") {
        if (!b.goal || walk(b, b.goal, b.speed || RUN, dt) < 0.08 || t > b.fleeEnd) {
          b.goal = null; b.act = "idle"; b.v = [0, 0]; play(b, "stand"); b.next = t + rand(300, 1100);
        }
        continue;
      }

      // Post-eating crumb search: brief linger around the former pile, looking and occasional pecking.
      if (b.crumbSpot && t >= b.crumbUntil) { b.crumbSpot = null; b.crumbUntil = 0; }
      if (b.crumbSpot && t < b.crumbUntil) {
        if (b.act === "bow" || b.act === "peck" || b.act === "look") {
          if (done(b)) { b.act = "idle"; play(b, "stand"); b.next = t + rand(300, 950); }
          continue;
        }
        if (b.act === "walk" && b.goal) {
          const blk = blockedAhead(b, b.goal, 0.36);
          if ((blk && dist(b.p, blk.p) < 0.28) || walk(b, b.goal, (b.speed || WALK * 1.15), dt) < 0.08 || t > b.next + 1400) {
            b.goal = null; b.v = [0, 0]; b.next = t + rand(250, 750);
            if (Math.random() < 0.45) { b.act = "peck"; play(b, "peck", 1, rand(1.0, 1.15)); }
            else if (Math.random() < 0.65) { b.act = "look"; play(b, "look", 1, 1.05); }
            else { b.act = "idle"; play(b, "stand"); }
          }
          continue;
        }
        b.v = [b.v[0] * 0.7, b.v[1] * 0.7];
        if (b.anim === "walk") play(b, "stand");
        if (t > b.next) {
          b.next = t + rand(380, 1150);
          if (dist(b.p, b.crumbSpot) > 0.85 || (!b.crumbStep && Math.random() < 0.36)) {
            const a = rand(0, 2 * Math.PI), r2 = rand(0.18, 0.75);
            let g = [b.crumbSpot[0] + Math.cos(a) * r2, b.crumbSpot[1] + Math.sin(a) * r2];
            if (!ground(g) || !free(g, b, 0.26)) g = freeNear(b.crumbSpot, b, b.p, 0.2, 0.26);
            if (g) { b.goal = g; b.speed = WALK * rand(0.95, 1.3) * b.pace; b.act = "walk"; b.crumbStep = true; continue; }
          }
          b.crumbStep = false;
          const r = Math.random();
          if (r < 0.38) {
            if (Math.random() < 0.3) b.face = [rand(-1, 1), rand(-1, 1)];
            b.act = "peck"; play(b, "peck", Math.random() < 0.65 ? 1 : 2, rand(1.0, 1.2));
          } else if (r < 0.72) { b.act = "look"; play(b, "look", 1, 1.05); }
        }
        continue;
      }

      // Natural preening (short solo preen, or longer flock-synced preen with pauses)
      if (!hungry && t >= b.preenJoin && t >= b.calmAfter && ["idle", "walk", "look", "peck"].includes(b.act)) { startPreen(b, t, true); continue; }
      if (b.act === "preen") { if (stepPreen(b, t)) continue; }
      if (b.act === "loaf") {
        b.v = [b.v[0] * 0.7, b.v[1] * 0.7];
        if (t >= b.loafUntil || (t >= b.depart && b.dest)) {
          b.loafUntil = 0; b.act = "idle"; b.next = t + rand(700, 2000); play(b, "stand");
        } else continue;
      }

      // Following the others to a new patch, or joining them.
      if (t >= b.depart && b.dest) {
        const to = freeNear(b.dest, b);
        b.depart = Infinity; b.dest = null;
        if (to && dist(to, b.p) > 1.2) { fly(b, to, "move"); continue; }
      }
      // A short flutter for no particular reason, now and then.
      if (t > b.hop && b.act === "idle") {
        b.hop = t + rand(70e3, 220e3);
        const a = rand(0, 2 * Math.PI), r = rand(1.5, 3.2);
        const to = freeNear([b.p[0] + Math.cos(a) * r, b.p[1] + Math.sin(a) * r], b);
        if (to && dist(to, centre) < 6) { fly(b, to, "hop"); continue; }
      }

      // Pottering about: varied walking & occasional running speeds, looking round, rare random pecks.
      if (b.act === "bow" || b.act === "peck" || b.act === "look") { if (done(b)) { b.act = "idle"; play(b, "stand"); } continue; }
      if (b.act === "walk" && b.goal) {
        const blk = blockedAhead(b, b.goal, 0.68);
        if (blk && dist(b.p, blk.p) < 0.52) {
          if (Math.random() < 0.45) {
            const a = rand(0, 2 * Math.PI), r2 = rand(0.5, 1.3), g = [b.p[0] + Math.cos(a) * r2, b.p[1] + Math.sin(a) * r2];
            if (ground(g) && free(g, b, 0.52) && (!inPolygon(g) || inPolygon(b.p)) && !blockedAhead(b, g, 0.72)) {
              b.goal = g; b.next = t + rand(700, 2200); continue;
            }
          }
          b.goal = null; b.v = [0, 0]; b.next = t + rand(450, 1300);
          if (Math.random() < 0.5) { b.act = "look"; play(b, "look", 1); }
          else { b.act = "idle"; play(b, "stand"); }
          continue;
        }
        if (walk(b, b.goal, b.speed || WALK, dt) < 0.06 || t > b.next + 4000) { b.goal = null; b.act = "idle"; b.v = [0, 0]; play(b, "stand"); b.next = t + rand(250, 950); }
        continue;
      }
      b.v = [b.v[0] * 0.7, b.v[1] * 0.7];
      if (b.anim === "walk") play(b, "stand");
      if (t > b.next) {
        const r = Math.random();
        b.next = t + rand(700, 2600);
        if (r < 0.42) {
          // wander with varied gait: stroll, brisk trot, or occasional short run (never straight into another bird)
          const away = dist(b.p, centre), a = away > 1.8 && Math.random() < 0.75 ? Math.atan2(centre[1] - b.p[1], centre[0] - b.p[0]) + rand(-0.7, 0.7) : rand(0, 2 * Math.PI);
          const gait = Math.random();
          const spd = gait < 0.62 ? WALK * rand(0.8, 1.15) : gait < 0.88 ? TROT * rand(0.85, 1.15) : RUN * rand(0.78, 0.96);
          const r2 = gait >= 0.88 ? rand(0.9, 1.8) : rand(0.3, 1.3), g = [b.p[0] + Math.cos(a) * r2, b.p[1] + Math.sin(a) * r2];
          if (ground(g) && free(g, b, 0.52) && !blockedAhead(b, g, 0.75) && (!inPolygon(g) || inPolygon(b.p))) { b.goal = g; b.speed = spd * b.pace; b.act = "walk"; }
        } else if (r < 0.56) { b.act = "look"; play(b, "look", 1); }
        else if (r < 0.68 && t >= b.calmAfter) { startPreen(b, t, Math.random() < 0.3); }
        else if (r < 0.75) { b.act = "peck"; play(b, "peck", 1); }
        else if (r < 0.93 && !hungry && t >= b.calmAfter && t >= (b.loafReadyAt || 0) && (!cart || dist(b.p, cart) > 1.4)) {
          b.goal = null; b.v = [0, 0]; b.act = "loaf"; b.loafUntil = t + rand(10e3, 22e3); play(b, "loaf");
        }
      }
    }

    // Bodies do not overlap, but gently: each step drifts overlapping birds slightly apart without
    // jerky pushing. Stationary and eating birds give way the least.
    const count = birds.length;
    for (let i = 0; i < count; i++) for (let j = i + 1; j < count; j++) {
      const a = birds[i], c = birds[j];
      if (a.mode !== "ground" || c.mode !== "ground") continue;
      const e = [c.p[0] - a.p[0], c.p[1] - a.p[1]], m = Math.hypot(...e) || 1e-3;
      const paired = a.partner === c || c.partner === a, need = paired ? 0.17 : radius(a, t) + radius(c, t);
      if (m >= need) continue;
      if (m < 1e-3) { e[0] = rand(-1, 1); e[1] = rand(-1, 1); }
      const k = Math.min(0.015, (need - m) * 0.14), l = Math.hypot(...e);
      const aStill = a.act === "eat" || a.act === "preen" || a.act === "loaf" || Math.hypot(a.v[0], a.v[1]) < 0.04;
      const cStill = c.act === "eat" || c.act === "preen" || c.act === "loaf" || Math.hypot(c.v[0], c.v[1]) < 0.04;
      const wa = a.act === "eat" && c.act !== "eat" ? 0.2 : c.act === "eat" && a.act !== "eat" ? 0.8
        : aStill && !cStill ? 0.2 : cStill && !aStill ? 0.8 : 0.5;
      a.p[0] -= (e[0] / l) * k * wa; a.p[1] -= (e[1] / l) * k * wa;
      c.p[0] += (e[0] / l) * k * (1 - wa); c.p[1] += (e[1] / l) * k * (1 - wa);
    }
    for (const b of birds) {
      if (b.mode !== "ground") { b.stuck = 0; continue; }
      for (const ob of obstacles()) {
        const [ex, ey, m, r, , cs, co] = obsVec(b.p, ob), l = m || 1e-3;
        if (m < r) { b.p[0] = cs + (ex / l) * r; b.p[1] = co + (ey / l) * r; }
      }
      b.p[1] = Math.max(GROUND_LIMIT.o, b.p[1]);
      // Anti-treadmill guard: never animate walk/strut while standing still against an obstacle, edge, or crowd
      const moved = b.q ? Math.hypot(b.p[0] - b.q[0], b.p[1] - b.q[1]) : 0;
      if ((b.anim === "walk" || b.anim === "strut") && moved < 0.002) {
        b.stuck = (b.stuck || 0) + 1;
        if (b.stuck >= 2) { play(b, "stand"); b.v = [0, 0]; }
        if (b.stuck >= 4 && (b.act === "walk" || b.act === "flee")) {
          b.goal = null; b.act = "idle"; b.next = t + rand(300, 1000);
        }
      } else {
        b.stuck = 0;
      }
    }
  }

  // ---- seed ---------------------------------------------------------------------------------
  // A handful thrown from the bottom of the view in an arc; they land scattered, bounce once and
  // skid to a stop.
  function stepSeeds(dt) {
    const t = now();
    for (const s of seeds) {
      if (t < s.t0 || s.state === "ground" && Math.hypot(s.v[0], s.v[1]) < 0.01) continue;
      if (s.state === "air") {
        s.v[2] -= G * dt;
        for (let i = 0; i < 3; i++) s.p[i] += s.v[i] * dt;
        if (s.p[2] <= 0) {
          s.p[2] = 0;
          if (s.bounces++ < 1 && -s.v[2] > 0.6) { s.v = [s.v[0] * 0.3, s.v[1] * 0.3, -s.v[2] * 0.22]; }
          else { s.state = "ground"; s.v = [s.v[0] * 0.4, s.v[1] * 0.4, 0]; }
        }
      } else {
        const k = Math.exp(-dt * 10);
        s.v = [s.v[0] * k, s.v[1] * k, 0];
        s.p[0] += s.v[0] * dt; s.p[1] += s.v[1] * dt;
      }
    }
  }
  function throwSeed(target, pt = null) {
    if (scaredAway || skyMode) return;
    const t = now();
    lastFeedSpot = [target[0], target[1]];
    lastFeedAt = t;
    if (!wasHungry) for (const b of birds) b.ateRound = false;
    let right = [1, 0], mPerPx = 0.012;
    if (pt) {
      try {
        const llR = map.unproject([pt.x + 20, pt.y]);
        const pr = local([llR.lng, llR.lat]);
        const dm = dist(pr, target);
        if (isFinite(dm) && dm > 1e-4 && dm < 5) {
          right = [(pr[0] - target[0]) / dm, (pr[1] - target[1]) / dm];
          mPerPx = dm / 20;
        }
      } catch {}
    }
    const sidePx = rand(-35, 35), upPx = rand(70, 130);
    const sideM = clamp(sidePx * mPerPx, -0.8, 0.8);
    const z0 = clamp(upPx * mPerPx, 0.45, 1.15);
    const from = [target[0] + right[0] * sideM, target[1] + right[1] * sideM];
    const n = 12 + Math.floor(Math.random() * 5);
    for (let i = 0; i < n; i++) {
      const r = 0.14 * Math.sqrt(-2 * Math.log(Math.random() || 1e-6)) * 0.7, a = rand(0, 2 * Math.PI);
      const land = [target[0] + Math.cos(a) * r, target[1] + Math.sin(a) * r];
      // keep seeds slightly outside obstacle halos (like Ilya's feet) so birds can peck them cleanly
      for (const ob of obstacles()) {
        const [ex, ey, m, rad, , cs, co] = obsVec(land, ob), need = rad + 0.16;
        if (m < need) { const ang = m > 1e-3 ? Math.atan2(ey, ex) : rand(0, 2 * Math.PI); land[0] = cs + Math.cos(ang) * need; land[1] = co + Math.sin(ang) * need; }
      }
      if (!ground(land)) continue;
      const T = rand(0.28, 0.42);
      const p = [from[0] + rand(-0.04, 0.04), from[1] + rand(-0.04, 0.04), z0 + rand(-0.04, 0.04)];
      seeds.push({ p, v: [(land[0] - p[0]) / T, (land[1] - p[1]) / T, (0.5 * G * T * T - p[2]) / T], land, t0: t + i * 7 + rand(0, 35), state: "air", bounces: 0, by: null, gone: false, tone: Math.random() });
    }
    while (seeds.length > 90) seeds.shift().gone = true;
    postFeedSocial = true;
    // Chain-reaction feeding: 1–2 closest scouts notice first; others follow when they see neighbours move/fly.
    const ranked = birds.map((b) => [b, dist(b.p, target)]).sort((x, y) => x[1] - y[1]);
    const scouts = Math.random() < 0.5 ? 1 : 2;
    ranked.forEach(([b, d], idx) => {
      const delay = idx < scouts ? rand(380, 780) + d * 40 : rand(2800, 5200) + d * 60;
      b.notice = Math.min(b.notice, t + delay);
      if (b.notice > t) b.alerted = false;
    });
    wake();
  }

  // ---- drawing ------------------------------------------------------------------------------
  let on = true, active = true, last = 0, lastStep = now();
  const overlay = canvas, octx = overlay.getContext("2d");
  // all plumages in one texture, one above the other
  const SH = sheet.sheets[0].height, atlas = document.createElement("canvas");
  atlas.width = sheet.sheets[0].width; atlas.height = SH * sheet.sheets.length;
  sheet.sheets.forEach((c, i) => atlas.getContext("2d").drawImage(c, 0, i * SH));
  const tex = { img: atlas, version: 1 };
  const scratch = document.createElement("canvas"), sctx = scratch.getContext("2d");
  const SEED = [[0.91, 0.85, 0.66], [0.78, 0.66, 0.45]];

  function collect(cam, t) {
    if (!on || !active || map.getZoom() < 14.5) { for (const b of birds) b.scr = null; return []; }
    const items = [], alpha = clamp((t - lastStep) / 33, 0, 1), dpr = cam.W / map.getCanvas().clientWidth;
    const dim = document.body.dataset.focus === "klic" || document.body.dataset.focus === "gpr" ? 0.18 : 1;
    // seed: a grain is about a centimetre, but never less than a pixel and a half
    for (const s of seeds) {
      if (t < s.t0) continue;
      const size = Math.max(0.012, (1.5 * dpr) / Math.max(1, cam.ppm(s.p[0], s.p[1], s.p[2])));
      items.push({ kind: "dot", p: s.p, size, color: SEED[s.tone < 0.5 ? 0 : 1], alpha: dim });
      if (s.p[2] > 0.02) items.push({ kind: "shadow", p: [s.p[0], s.p[1], 0], rx: 0.012, ry: 0.007, alpha: 0.3 * dim });
    }
    for (const b of birds) {
      const p = b.q ? b.p.map((x, i) => b.q[i] + (x - b.q[i]) * alpha) : b.p;
      const q = cam.at(...p);
      if (q.w <= 0) { b.scr = null; continue; }
      // facing: explicit b.face turns immediately; velocity-driven turns use hysteresis so crowded birds never jitter left/right
      if (b.face) {
        const ahead = cam.at(p[0] + b.face[0] * 0.1, p[1] + b.face[1] * 0.1, p[2]);
        if (Math.abs(ahead.x - q.x) > 0.3) { b.dir = Math.sign(ahead.x - q.x); b.dirLock = t + 220; }
        b.face = null;
      } else if (Math.hypot(b.v[0], b.v[1]) > 0.09) {
        const ahead = cam.at(p[0] + b.v[0] * 0.1, p[1] + b.v[1] * 0.1, p[2]);
        const dx = ahead.x - q.x;
        const wantDir = Math.sign(dx);
        if (wantDir && Math.abs(dx) > 1.1 * dpr && (wantDir === b.dir || t >= (b.dirLock || 0))) {
          if (wantDir !== b.dir) b.dirLock = t + 260;
          b.dir = wantDir;
        }
      }
      if (p[2] < 6) {
        const up = Math.min(1, p[2] / 6);
        items.push({ kind: "shadow", p: [p[0], p[1], 0], rx: 0.13 + up * 0.08, ry: 0.05 + up * 0.03, alpha: Math.max(0, 0.34 - up * 0.34) * dim });
      }
      const ppm = Math.max(0.5, cam.ppm(p[0], p[1], p[2]));
      const zoomOut = clamp((19.5 - map.getZoom()) / 3.2, 0, 1);
      const minBodyPx = b.mode === "sky" ? 3.8 * zoomOut * dpr : 0;
      const mpt = Math.max(BIRD_M / BODY_PX, minBodyPx / (BODY_PX * ppm));
      const a = anim(b.anim), n = Math.max(0, Math.floor(((t - b.t0) * b.rate) / a.ms));
      const f = b.loops === Infinity ? n % a.frames : Math.min(n, a.frames * b.loops - 1) % a.frames;
      items.push({ kind: "sprite", src: tex, p, rect: [f * FW, a.row * FH + b.sheet * SH, FW, FH], anchor: [FX, FY], mpt, flip: b.dir < 0, alpha: dim, bird: b, w: q.w });
      b.scr = { x: q.x / dpr, y: q.y / dpr };
    }
    return items;
  }

  // The cart and the radargram are drawn above the map: a bird in front of them is drawn again
  // over them, only where they are.
  function after(cam, items) {
    if (overlay.width !== cam.W || overlay.height !== cam.H) { overlay.width = cam.W; overlay.height = cam.H; }
    octx.setTransform(1, 0, 0, 1, 0, 0);
    octx.clearRect(0, 0, overlay.width, overlay.height);
    if (!items?.length) return;
    const dpr = cam.W / map.getCanvas().clientWidth;
    const cartEl = document.querySelector(".gpr-cart svg"), curtain = document.getElementById("gpr-overlay");
    const box = (el) => { if (!el || el.closest("[style*='visibility: hidden']")) return null; const r = el.getBoundingClientRect(); return r.width ? [r.left * dpr, r.top * dpr, r.right * dpr, r.bottom * dpr] : null; };
    const c = gpr?.cartAt?.(), cartBox = box(cartEl), cartW = c && cam.at(c[0], c[1], 0).w;
    const curtainOn = curtain && curtain.width && getComputedStyle(curtain).opacity !== "0";
    const hit = (r, [x0, y0, x1, y1]) => r && r[0] < x1 && r[2] > x0 && r[1] < y1 && r[3] > y0;
    octx.imageSmoothingEnabled = false;
    for (const it of items) {
      if (it.kind !== "sprite" || !it.box) continue;
      const [x0, y0, x1, y1] = it.box, w = Math.max(1, Math.round(x1 - x0)), h = Math.max(1, Math.round(y1 - y0));
      const b = it.bird, [sx, sy] = it.rect;
      const draw = (ctx, dx, dy) => {
        ctx.save(); ctx.translate(dx + (it.flip ? w : 0), dy); ctx.scale(it.flip ? -1 : 1, 1);
        ctx.drawImage(sheet.sheets[b.sheet], sx, sy - b.sheet * SH, FW, FH, 0, 0, w, h); ctx.restore();
      };
      octx.globalAlpha = it.alpha;
      if (cartW && it.w < cartW && hit(cartBox, it.box)) {
        octx.save(); octx.beginPath(); octx.rect(cartBox[0], cartBox[1], cartBox[2] - cartBox[0], cartBox[3] - cartBox[1]); octx.clip();
        draw(octx, x0, y0); octx.restore();
      }
      // over the radargram: only where it has been drawn
      if (curtainOn) {
        if (scratch.width < w || scratch.height < h) { scratch.width = Math.max(scratch.width, w); scratch.height = Math.max(scratch.height, h); }
        sctx.globalCompositeOperation = "source-over"; sctx.clearRect(0, 0, scratch.width, scratch.height);
        sctx.imageSmoothingEnabled = false; draw(sctx, 0, 0);
        const kx = curtain.width / overlay.width, ky = curtain.height / overlay.height;
        sctx.globalCompositeOperation = "destination-in"; sctx.drawImage(curtain, x0 * kx, y0 * ky, w * kx, h * ky, 0, 0, w, h);
        octx.drawImage(scratch, 0, 0, w, h, x0, y0, w, h);
      }
    }
    octx.globalAlpha = 1;
  }
  bb.add({ collect, after });

  // ---- the loop -----------------------------------------------------------------------------
  let raf = 0, acc = 0;
  function loop(t) {
    raf = 0;
    if (!on || !active || document.hidden) { bb.repaint(); return; }
    acc += Math.min(200, t - (last || t)); last = t;
    let stepped = false;
    while (acc >= 33) { step(0.033); acc -= 33; lastStep = now(); stepped = true; }
    if (stepped || birds.some((b) => b.mode === "air" || b.mode === "sky")) bb.repaint();
    raf = requestAnimationFrame(loop);
  }
  const wake = () => { if (!raf) { last = 0; raf = requestAnimationFrame(loop); } };
  document.addEventListener("visibilitychange", wake);

  // Close to a bird that is just pottering about: it turns to you and bows.
  function nudge(px, py) {
    const t = now();
    for (const b of birds) {
      if (b.mode !== "ground" || b.seed || !["idle", "walk", "peck", "look", "preen", "loaf", "court", "courted", "spar", "flee", "victory"].includes(b.act) || t < b.calm || !b.scr) continue;
      if (Math.abs(b.scr.x - px) < 34 && Math.abs(b.scr.y - 8 - py) < 30) {
        clearSocial(b); b.preenUntil = 0; b.preenJoin = Infinity; b.loafUntil = 0;
        b.dir = px > b.scr.x ? 1 : -1; b.face = null; b.v = [0, 0]; b.act = "bow"; b.goal = null; b.calm = t + rand(3000, 6000);
        play(b, "bow", 2);
      }
    }
  }
  map.on("mousemove", (e) => nudge(e.point.x, e.point.y));
  addEventListener("nudge", (e) => { const r = map.getContainer().getBoundingClientRect(); nudge(e.detail.x - r.left, e.detail.y - r.top); });

  // Seed: a click (not a drag) on the ground.
  map.on("click", (e) => {
    if (!on || !active) return;
    const p = local([e.lngLat.lng, e.lngLat.lat]);
    if (Math.hypot(...p) > 28 || p[1] < GROUND_LIMIT.o) return;
    throwSeed(p, e.point);
    dispatchEvent(new Event("seed"));
  });

  wake();
  // ?debug in the address exposes the flock's state, for testing
  if (new URLSearchParams(location.search).has("debug")) {
    window.__flock = { birds, seeds, map, throwSeed, fly, flush: (why = "gpr") => flushFlock(now(), gpr?.cartAt?.() ?? null, why),
      court: () => startCourt(now(), true), fight: () => startFight(now(), true),
      get skyMode() { return skyMode; }, get scaredAway() { return scaredAway; },
      get next() { return nextMove - now(); }, set next(v) { nextMove = now() + v; } };
  }
  function spawnAt(lngLat) {
    if (!on || birds.length >= 24) return false;
    const raw = local([lngLat.lng, lngLat.lat]);
    const clamped = [clamp(raw[0], -12, 12), clamp(raw[1], GROUND_LIMIT.o + 0.3, 14)];
    const to = freeNear(clamped, null, null, 0.35, 0.35) ?? freeNear([patch[0], patch[1]], null) ?? [patch[0], patch[1]];
    const t = now();
    const ang = rand(0, Math.PI * 2);
    const cw = map.getCanvas().clientWidth || window.innerWidth;
    const ch = map.getCanvas().clientHeight || window.innerHeight;
    const pad = 140, dx = Math.cos(ang), dy = Math.sin(ang);
    let from = null;
    try {
      const pt = map.project(lngLat);
      const tx = Math.abs(dx) > 1e-4 ? ((dx > 0 ? cw + pad : -pad) - pt.x) / dx : Infinity;
      const ty = Math.abs(dy) > 1e-4 ? ((dy > 0 ? ch + pad : -pad) - pt.y) / dy : Infinity;
      const stepPx = Math.max(180, Math.min(tx > 0 ? tx : Infinity, ty > 0 ? ty : Infinity));
      const ll = map.unproject([pt.x + dx * stepPx, pt.y + dy * stepPx]);
      const cand = local([ll.lng, ll.lat]);
      const dc = dist(cand, to);
      if (Number.isFinite(cand[0]) && Number.isFinite(cand[1]) && dc >= 3 && dc <= 45) from = cand;
    } catch {}
    if (!from) {
      const dFallback = rand(14, 22);
      from = [to[0] + Math.cos(ang) * dFallback, to[1] + Math.sin(ang) * dFallback];
    }
    const D = dist(from, to) || 1;
    const z0 = rand(2.6, 3.8);
    const sex = Math.random() < 0.5 ? "M" : "F";
    const b = { idx: birds.length, sex, aggro: sex === "M" && Math.random() < 0.25, p: [from[0], from[1], z0], q: null, v: [0, 0], dir: Math.random() < 0.5 ? -1 : 1, sheet: plumage(), mode: "air", act: "fly",
      goal: null, seed: null, flight: null, next: t + rand(500, 1800), calm: 0, calmAfter: 0, notice: Infinity, alerted: false, think: 0,
      hop: t + rand(60e3, 200e3), depart: Infinity, dest: null, scr: null,
      side: Math.random() < 0.5 ? -1 : 1, pace: rand(0.85, 1.18), speed: WALK, blocked: new Map(), best: Infinity, bestT: 0,
      crumbSpot: null, crumbUntil: 0, crumbDur: 4500, crumbStep: false, ateRound: false,
      preenUntil: 0, preenPause: 0, preenJoin: Infinity, loafUntil: 0, loafReadyAt: t + 3500,
      partner: null, soc: null, fleeEnd: 0, flutterAt: Infinity,
      flushAt: Infinity, landAt: Infinity, skyT0: 0, skyFrom: null,
      orb: { dAng: rand(-0.45, 0.45), dR: rand(-12, 12), dZ: rand(-4.5, 4.5), wobble: rand(0, Math.PI * 2), glidePhase: rand(0, Math.PI * 2) } };
    const n = [-(to[1] - from[1]) / D, (to[0] - from[0]) / D], bow = D * rand(-0.08, 0.08);
    const T = clamp(1.2 + D * 0.14, 1.4, 3.2) * 1000;
    b.flight = { from, to, ctrl: [(from[0] + to[0]) / 2 + n[0] * bow, (from[1] + to[1]) / 2 + n[1] * bow], T, H: 0, z0, t0: t, why: "spawn" };
    birds.push(b);
    play(b, "fly");
    wake();
    bb.repaint();
    return true;
  }

  return {
    setActive(v) { if (v === active) return; active = v; wake(); bb.repaint(); },
    setPhase(pos, step) { phasePos = pos; phaseStep = step; wake(); },
    setOn(v) { on = v; if (!v) { seeds.length = 0; } wake(); bb.repaint(); },
    spawnAt,
    count: () => birds.length,
  };
}
