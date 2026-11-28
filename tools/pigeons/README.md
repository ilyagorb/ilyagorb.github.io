# Pigeon sprite sheet

The pigeons are drawn from `assets/pigeon.png`. Its layout is in `assets/pigeon.json`.

## Layout

- Each frame is **50 × 44 px**, facing right (about 26 px from tail to beak, with margin for spread wings).
- The feet stand at **(24, 37)** in every frame. In the air frames the body stays anchored around that same point (give or take a pixel of wingbeat bob), so switching between `stand`, `takeoff`, `fly`, `glide` and `land` never makes the body jump.
- **One row per animation**, frames from left to right:

| Row | Animation | Frames | ms per frame | Used for |
|---|---|---|---|---|
| 0 | `stand` | 2 | 400 | idle, slight head bob |
| 1 | `look` | 4 | 260 | looking up and about (once) |
| 2 | `walk` | 6 | 90 | two-step walk cycle with head bob (loop) |
| 3 | `peck` | 4 | 90 | tipping forward to peck (once, 1–2×) |
| 4 | `preen` | 6 | 135 | nibbling shoulder/wing feathers |
| 5 | `bow` | 6 | 150 | upright puffed display bow |
| 6 | `strut` | 6 | 95 | tail-dragging courting strut (loop) |
| 7 | `jab` | 4 | 70 | horizontal lunge and wing flick |
| 8 | `takeoff` | 5 | 60 | crouch, spring, and first downstroke |
| 9 | `fly` | 8 | 40 | wingbeat cycle, legs tucked (loop) |
| 10 | `glide` | 2 | 180 | wings held in a V for coasting/descending (loop) |
| 11 | `land` | 6 | 65 | braking flare, legs reaching, folding into `stand` |
| 12 | `loaf` | 2 | 520 | tucked resting loaf pose (loop) |

`takeoff` ends on the bottom of a downstroke, which leads into `fly` frame 0. The body rises one pixel in `fly` frames 5–7 (the downstroke lifts it).

To change the number of frames or their timing, edit the animation in `make-sheet.mjs` and run it again.

## Colours

The sheet is drawn in the wild "blue bar" plumage. The page recolours it into other plumages (white, ash, dark checker, red) by swapping these **exact** colours:

| Key | Colour | Part |
|---|---|---|
| o | `#1d1f24` | outline |
| h | `#8f96a3` | head |
| b | `#a1a8b4` | body, breast |
| s | `#7c8391` | belly shade |
| w | `#b4bbc6` | wing |
| x | `#23262c` | wing bars |
| p | `#5b616c` | primaries, far wing |
| t | `#7f8693` | tail |
| y | `#26292f` | tail band |
| g | `#4f9b80` | neck, green sheen |
| v | `#8b62a8` | neck, violet sheen |
| e | `#f08a2c` | eye |
| c | `#eceae4` | cere |
| k | `#2d2a2c` | beak |
| l | `#d5616f` | legs, feet |

When editing, draw with these colours wherever a part should change with the plumage. Any other colour stays the same in every plumage. The plumages themselves are listed at the top of `js/sprites.js`.

## Regenerating

`make-sheet.mjs` draws the whole sheet from a small pose rig: head, beak, body tilt, tail, legs, and wings. Spread wings are modelled in 3D (arm and hand, each with an elevation and a sweep) and projected, so the wingbeat foreshortens properly. Run

    node tools/pigeons/make-sheet.mjs [outDir] [--preview big.png]

It writes `pigeon.png` and `pigeon.json` to `assets/` (or `outDir`), and `--preview` also writes a 6× enlargement with the feet anchor marked. The sheet is not edited by hand, so the script reproduces it exactly. If you ever edit the PNG by hand, port the change into the rig or stop running the script, because it overwrites the sheet.
