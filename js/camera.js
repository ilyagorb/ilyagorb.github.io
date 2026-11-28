// Camera interpolation between two stops along van Wijk & Nuij's optimal zoom-and-pan path
// (the same idea as MapLibre's flyTo), evaluated at any t so scroll can drive it directly.

const RHO = 1.42;
const TILE = 512;

const toWorld = ([lng, lat]) => {
  const s = Math.sin((lat * Math.PI) / 180);
  return [(lng + 180) / 360, 0.5 - Math.log((1 + s) / (1 - s)) / (4 * Math.PI)];
};
const toLngLat = ([x, y]) => [x * 360 - 180, (360 / Math.PI) * Math.atan(Math.exp((0.5 - y) * 2 * Math.PI)) - 90];
const smooth = (t) => t * t * (3 - 2 * t);
const lerp = (a, b, t) => a + (b - a) * t;
const lerpAngle = (a, b, t) => a + ((((b - a) % 360) + 540) % 360 - 180) * t;

export function interpolate(c0, c1, t) {
  const p0 = toWorld(c0.center), p1 = toWorld(c1.center);
  // Visible width in world units (the world is 1 wide); the viewport width cancels out of the
  // shape of the path, so a nominal 1000 px is enough.
  const w0 = 1000 / (TILE * 2 ** c0.zoom), w1 = 1000 / (TILE * 2 ** c1.zoom);
  const u1 = Math.hypot(p1[0] - p0[0], p1[1] - p0[1]);
  let u, w;
  if (u1 < 1e-9) {
    u = 0; w = w0 * (w1 / w0) ** t;
  } else {
    const r2 = RHO * RHO;
    const b = (i) => ((w1 * w1 - w0 * w0 + (i ? -1 : 1) * r2 * r2 * u1 * u1) / (2 * (i ? w1 : w0) * r2 * u1));
    const r = (i) => Math.log(Math.sqrt(b(i) ** 2 + 1) - b(i));
    const r0 = r(0), S = (r(1) - r0) / RHO, s = t * S;
    u = (w0 / r2) * (Math.cosh(r0) * Math.tanh(RHO * s + r0) - Math.sinh(r0));
    w = (w0 * Math.cosh(r0)) / Math.cosh(RHO * s + r0);
    u = u / u1;
  }
  const p = [lerp(p0[0], p1[0], u), lerp(p0[1], p1[1], u)];
  const k = smooth(t);
  return {
    center: toLngLat(p),
    zoom: c0.zoom + Math.log2(w0 / w),
    pitch: lerp(c0.pitch, c1.pitch, k),
    bearing: lerpAngle(c0.bearing, c1.bearing, k),
  };
}
