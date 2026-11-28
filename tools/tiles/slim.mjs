// Rewrites a Protomaps PMTiles extract keeping only the layers, features and properties the site draws.
import { PMTiles } from 'pmtiles'; import { VectorTile } from '@mapbox/vector-tile'; import * as P from 'pbf';
import vtpbf from 'vt-pbf'; import fs from 'node:fs'; import zlib from 'node:zlib'; import { DatabaseSync } from 'node:sqlite';
const [file, out, profile] = process.argv.slice(2);
const KEEP_PROPS = new Set(['kind', 'name', 'name:en', 'population_rank', 'height', 'min_height']);
const has = (arr) => (f) => arr.includes(f.properties.kind);
const PROFILES = {
  world: { earth: () => true, water: (f) => f.properties.kind !== 'ocean', boundaries: has(['country']), places: has(['country']) },
  regions: { earth: () => true, water: (f) => f.properties.kind !== 'ocean', boundaries: has(['country']), roads: has(['highway', 'major_road']),
    places: (f) => f.properties.kind === 'locality' && f.properties.population_rank >= 10 },
  city: { earth: () => true, water: () => true, landuse: has(['park', 'forest', 'wood', 'grass', 'meadow', 'nature_reserve', 'farmland']),
    roads: has(['highway', 'major_road', 'minor_road', 'path']), buildings: () => true },
};
const keep = PROFILES[profile];
const fd = fs.openSync(file, 'r');
const src = { getKey: () => file, getBytes: async (o, l) => { const b = Buffer.alloc(l); fs.readSync(fd, b, 0, l, o); return { data: b.buffer.slice(b.byteOffset, b.byteOffset + l) }; } };
const p = new PMTiles(src, undefined, async (b, c) => c === 2 ? new Uint8Array(zlib.gunzipSync(Buffer.from(b))).buffer : b);
const h = await p.getHeader(); const meta = await p.getMetadata();
if (fs.existsSync(out)) fs.unlinkSync(out);
const db = new DatabaseSync(out);
db.exec('CREATE TABLE metadata (name text, value text); CREATE TABLE tiles (zoom_level integer, tile_column integer, tile_row integer, tile_data blob);');
const ins = db.prepare('INSERT INTO tiles VALUES (?,?,?,?)');
let before = 0, after = 0, count = 0; const usedLayers = new Set();
db.exec('BEGIN');
for (let z = h.minZoom; z <= h.maxZoom; z++) {
  const n = 2 ** z, lon2x = (l) => Math.max(0, Math.min(n - 1, Math.floor((l + 180) / 360 * n)));
  const lat2y = (a) => { const r = a * Math.PI / 180; return Math.max(0, Math.min(n - 1, Math.floor((1 - Math.log(Math.tan(r) + 1 / Math.cos(r)) / Math.PI) / 2 * n))); };
  for (let x = lon2x(h.minLon); x <= lon2x(h.maxLon); x++) for (let y = lat2y(h.maxLat); y <= lat2y(h.minLat); y++) {
    const t = await p.getZxy(z, x, y); if (!t) continue;
    const raw = new Uint8Array(t.data); before += zlib.gzipSync(raw).length;
    const vt = new VectorTile(new P.PbfReader(raw)); const layers = {};
    for (const [name, L] of Object.entries(vt.layers)) {
      if (!keep[name]) continue;
      const feats = [];
      for (let i = 0; i < L.length; i++) { const f = L.feature(i); if (!keep[name](f)) continue;
        const props = {}; for (const [k, v] of Object.entries(f.properties)) if (KEEP_PROPS.has(k)) props[k] = v;
        feats.push({ id: f.id, type: f.type, properties: props, loadGeometry: () => f.loadGeometry() }); }
      if (feats.length) { layers[name] = { name, version: 2, extent: L.extent, length: feats.length, feature: (i) => feats[i] }; usedLayers.add(name); }
    }
    if (!Object.keys(layers).length) continue;
    const gz = zlib.gzipSync(Buffer.from(vtpbf.fromVectorTileJs({ layers })), { level: 9 });
    after += gz.length; count++;
    ins.run(z, x, n - 1 - y, gz);
  }
}
db.exec('COMMIT');
const m = db.prepare('INSERT INTO metadata VALUES (?,?)');
const json = { vector_layers: meta.vector_layers.filter((l) => usedLayers.has(l.id)).map((l) => ({ id: l.id, fields: {}, minzoom: h.minZoom, maxzoom: h.maxZoom })) };
for (const [k, v] of Object.entries({ name: 'slim ' + profile, format: 'pbf', minzoom: h.minZoom, maxzoom: h.maxZoom, bounds: [h.minLon, h.minLat, h.maxLon, h.maxLat].join(','),
  center: [h.centerLon, h.centerLat, h.centerZoom].join(','), attribution: meta.attribution, json: JSON.stringify(json) })) m.run(k, String(v));
db.close();
console.log(profile, count, 'tiles', Math.round(before / 1024), 'KB ->', Math.round(after / 1024), 'KB');
