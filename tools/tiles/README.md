# Map tiles

The site's basemap is three static PMTiles files in `tiles/`, cut from a Protomaps daily build and slimmed to the layers the style draws.

| File | Zooms | Area | Size |
|---|---|---|---|
| `world.pmtiles` | 0–5 | world | ~1.0 MB |
| `regions.pmtiles` | 6–9 | Netherlands, Philippines, Brittany (`regions.geojson`) | ~4.8 MB |
| `enschede.pmtiles` | 10–15 | Enschede | ~5.2 MB |

Visitors fetch only the tiles in view, through HTTP range requests. A full scroll through the story transfers about 6 MB of tiles, mostly Enschede's buildings.

## Rebuilding

You need [go-pmtiles](https://github.com/protomaps/go-pmtiles/releases) and Node 22 or later (for `node:sqlite`). `slim.mjs` also needs `npm i pmtiles @mapbox/vector-tile pbf vt-pbf` next to it.

```sh
B=https://build.protomaps.com/20261125.pmtiles   # any recent build from maps.protomaps.com/builds
pmtiles extract $B world.raw.pmtiles --maxzoom=5
pmtiles extract $B regions.raw.pmtiles --minzoom=6 --maxzoom=9 --region=regions.geojson
pmtiles extract $B enschede.raw.pmtiles --minzoom=10 --maxzoom=15 --bbox=6.82,52.19,6.92,52.255

node slim.mjs world.raw.pmtiles world.mbtiles world
node slim.mjs regions.raw.pmtiles regions.mbtiles regions
node slim.mjs enschede.raw.pmtiles enschede.mbtiles city

for f in world regions enschede; do pmtiles convert $f.mbtiles ../../tiles/$f.pmtiles; done
```

`slim.mjs` keeps per profile only the layers, feature kinds and properties that `js/map.js` uses. If the style starts drawing something new, add it to the profile first.

Map data © OpenStreetMap contributors, via Protomaps.
