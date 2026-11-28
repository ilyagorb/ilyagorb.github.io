# ilyagorb.github.io

Static personal homepage built with plain HTML, CSS, and ES modules — no bundler or build step. Hosted directly on GitHub Pages.

## Local development

```bash
node tools/serve.mjs 4173
```

Open `http://127.0.0.1:4173/`. The dev server supports HTTP range requests required by PMTiles.

## Architecture

### Map & scroll story
- **`index.html` / `css/site.css`** — Semantic scroll steps (`dig`, `problem`, `evidence`, `model`, `education`, `brittany`, `philippines`, `globe`) followed by `#cv`. Uses proportional viewport scaling so the layout adapts cleanly across desktop screen sizes.
- **`js/main.js` & `js/camera.js`** — Maps scroll position to continuous camera interpolation across MapLibre GL JS stops, while allowing free pan/rotate with a return-to-story control.
- **`js/map.js`** — Initializes MapLibre GL JS with three self-hosted PMTiles archives (`tiles/world.pmtiles`, `tiles/regions.pmtiles`, `tiles/enschede.pmtiles`), custom 3D WebGL layers, and phase-based layer visibility.

### 3D dig site & custom WebGL layers
- **`js/dig.js` & `js/rd.js`** — Local street-frame geometry (metres along/across the road) on the University of Twente campus, RD New (`EPSG:28992`) conversion, synthetic IMKL-style KLIC utility polylines, trial trench geometry, and barrier layouts.
- **`js/gpr.js`** — Draggable ground-penetrating radar cart with a synthesized 3D subsurface radargram curtain rendered in WebGL2 beneath the street.
- **`js/trench.js` & `js/fences.js`** — Custom WebGL2 3D layers for the excavated trial trench (with solid opaque pipes) and roadside barrier boards.
- **`js/billboard.js` & `js/props.js`** — Shared depth-tested 3D billboard layer for pixel-art sprites (pigeons, figure) and work-site signs/lamps.
- **`js/site-ui.js` & `js/gpro-logo.js`** — IMKL attribute hover cards, RD New + radar depth readout, leader pins, tool focus highlighting, and hover-triggered SVG logo animation.

### Interactive research slides
- **`js/brittany.js` (`assets/brittany-frh04.json`)** — Real BreizhCrops FRH04 (Morbihan) agricultural parcels with a 3-way model comparison (`Baseline`, `Best standard`, `Our method`) and parcel hover inspection.
- **`js/philippines.js` (`assets/philippines-luzon.json`)** — PSGC Luzon province boundaries with three selectable cyclone tracks, a softly feathered rotating wind-swath overlay, and an interactive early-aid loss trigger.

### Procedural pixel-art sprites & simulations
- **`js/person.js` (`assets/person.png`, `assets/person.json`, `assets/person-head.png`)** — Interactive figure on the verge with hover wave, conversational gesture phrases, and speech-bubble cadence.
- **`js/flock.js`** — 3D site flock with foraging, seed throwing, sexed social dynamics (courting, dominance, fighting), loafing, preening, right-click spawning, pre-emptive GPR cart flushing, and campus circling flight when zoomed out to Education.
- **`js/pigeons.js`** — 2D flock living along the bottom edge and left margin perches of `#cv`.
- **`js/sprites.js`** — Loads sprite sheets and generates palette-swapped pigeon plumages at runtime.

## Regenerating assets & tiles

- **Pigeon sprites:** `node tools/pigeons/make-sheet.mjs` (see `tools/pigeons/README.md`)
- **Figure sprites:** `node tools/person/make-sheet.mjs`
- **PMTiles basemap:** see `tools/tiles/README.md`

## Publishing

See [docs/RELEASE.md](docs/RELEASE.md) for the pre-push checklist (including updating the "Last updated" date in `index.html`).
