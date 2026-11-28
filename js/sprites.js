// Sprite sheets: the pigeon sheet (recoloured into several plumages) and the figure of Ilya.
// Layouts are in assets/*.json; see tools/pigeons/README.md for how to edit the pigeons.

// Plumages: each replaces the sheet's key colours (the "wild" blue bar is the sheet itself).
export const PLUMAGES = [
  { w: 45, name: "wild" },
  { w: 15, name: "white", o: "#7a7c82", h: "#f4f4f1", b: "#f1f1ee", s: "#d4d4cf", w: "#fbfbf9", x: "#e2e2dd", p: "#d9d9d4", t: "#ececea", y: "#cfcfca", g: "#e3eee9", v: "#eee3ee", c: "#ffffff", k: "#d6b6ad", l: "#e8838f", e: "#e06a22" },
  { w: 15, name: "ash", o: "#3a3c42", h: "#c3c8d0", b: "#cdd2d9", s: "#a9afb8", w: "#dde1e6", x: "#8f949c", p: "#9fa5ae", t: "#b8bec7", y: "#7d828a", g: "#86bfa9", v: "#ad97c6", k: "#4a4547" },
  { w: 15, name: "dark checker", o: "#121316", h: "#4d525b", b: "#5a606a", s: "#43484f", w: "#666c77", x: "#2a2d33", p: "#33373e", t: "#4b5058", y: "#1e2024", g: "#3f8a6e", v: "#73508f", k: "#262426" },
  { w: 10, name: "red", o: "#2a1c18", h: "#8d5a48", b: "#9a6450", s: "#744536", w: "#c28d73", x: "#6e3a29", p: "#8a5a46", t: "#9c6a55", y: "#5c3022", g: "#9a6a5a", v: "#a7596d", k: "#c9a99a", e: "#f0a030" },
];
export function plumage() { let r = Math.random() * 100; for (let i = 0; i < PLUMAGES.length; i++) if ((r -= PLUMAGES[i].w) < 0) return i; return 0; }

const load = (src) => new Promise((ok, no) => { const i = new Image(); i.onload = () => ok(i); i.onerror = no; i.src = src; });

function recolour(img, keys, p) {
  const c = document.createElement("canvas"); c.width = img.width; c.height = img.height;
  const x = c.getContext("2d"); x.drawImage(img, 0, 0);
  if (p.name === "wild") return c;
  const map = new Map();
  for (const [k, from] of Object.entries(keys)) if (p[k]) map.set(parseInt(from.slice(1), 16), parseInt(p[k].slice(1), 16));
  const d = x.getImageData(0, 0, c.width, c.height), a = d.data;
  for (let i = 0; i < a.length; i += 4) {
    if (!a[i + 3]) continue;
    const to = map.get((a[i] << 16) | (a[i + 1] << 8) | a[i + 2]);
    if (to !== undefined) { a[i] = to >> 16; a[i + 1] = (to >> 8) & 255; a[i + 2] = to & 255; }
  }
  x.putImageData(d, 0, 0);
  return c;
}

let pigeons = null;
export function pigeonSheets() {
  pigeons ??= Promise.all([load("assets/pigeon.png"), fetch("assets/pigeon.json").then((r) => r.json())])
    .then(([img, layout]) => ({ ...layout, sheets: PLUMAGES.map((p) => recolour(img, layout.keys, p)) }));
  return pigeons;
}
export async function personSheet() {
  const [img, layout] = await Promise.all([load("assets/person.png"), fetch("assets/person.json").then((r) => r.json())]);
  return { ...layout, img };
}
