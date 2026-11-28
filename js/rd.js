// RD New (EPSG:28992) to and from WGS84, with the published approximation of Schreutelkamp and
// Strang van Hees; good to about a metre, which is plenty for a readout and for placing pins.

// RD New back to WGS84, the same approximation's inverse.
export function fromRD(X, Y) {
  const dx = (X - 155000) * 1e-5, dy = (Y - 463000) * 1e-5;
  const K = [[0, 1, 3235.65389], [2, 0, -32.58297], [0, 2, -0.2475], [2, 1, -0.84978], [0, 3, -0.0655], [2, 2, -0.01709], [1, 0, -0.00738], [4, 0, 0.0053], [2, 3, -0.00039], [4, 1, 0.00033], [1, 1, -0.00012]];
  const L = [[1, 0, 5260.52916], [1, 1, 105.94684], [1, 2, 2.45656], [3, 0, -0.81885], [1, 3, 0.05594], [3, 1, -0.05607], [0, 1, 0.01199], [3, 2, -0.00256], [1, 4, 0.00128], [0, 2, 0.00022], [2, 0, -0.00022], [5, 0, 0.00026]];
  let lat = 52.1551744, lng = 5.38720621;
  for (const [p, q, k] of K) lat += (k * dx ** p * dy ** q) / 3600;
  for (const [p, q, l] of L) lng += (l * dx ** p * dy ** q) / 3600;
  return [lng, lat];
}

export function toRD(lng, lat) {
  const dp = 0.36 * (lat - 52.1551744), dl = 0.36 * (lng - 5.38720621);
  const R = [[0, 1, 190094.945], [1, 1, -11832.228], [2, 1, -114.221], [0, 3, -32.391], [1, 0, -0.705], [3, 1, -2.34], [1, 3, -0.608], [0, 2, -0.008], [2, 3, 0.148]];
  const S = [[1, 0, 309056.544], [0, 2, 3638.893], [2, 0, 73.077], [1, 2, -157.984], [3, 0, 59.788], [0, 1, 0.433], [2, 2, -6.439], [1, 1, -0.032], [0, 4, 0.092], [1, 4, -0.054]];
  let x = 155000, y = 463000;
  for (const [p, q, r] of R) x += r * dp ** p * dl ** q;
  for (const [p, q, s] of S) y += s * dp ** p * dl ** q;
  return [x, y];
}

