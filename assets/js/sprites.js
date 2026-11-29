/**
 * Pixel-art sprites.
 *
 * Each sprite is a grid of characters: one character = one pixel,
 * "." = transparent, other letters map to PIXEL_COLORS.
 * Exposes globals used by app.js: LANDMARKS, spriteSvg(), iconRowHtml().
 */

const PIXEL_COLORS = {
  k: "#0F1B3D", // ink (outline)
  w: "#FFFFFF", // white
  s: "#E9D9AE", // stone
  y: "#E8A94A", // bronze / gold
  Y: "#F6D44A", // bright yellow
  r: "#D7322B", // red
  b: "#2448B8", // blue
  c: "#9FD6F2", // glass / sky
  g: "#2E9A57", // green
  e: "#8FA0BE", // steel
  d: "#3A3F4E", // dark grey (tyres)
};

const SPRITES = {
  eiffel: [
    "......k......",
    "......k......",
    ".....kyk.....",
    ".....kyk.....",
    ".....kyk.....",
    ".....kyk.....",
    "....kkkkk....",
    "....kyyyk....",
    "....kyyyk....",
    "....kykyk....",
    "...kkkkkkk...",
    "...kyyyyyk...",
    "...kyk.kyk...",
    "..kyyk.kyyk..",
    "..kyk...kyk..",
    ".kkkkkkkkkkk.",
    ".kyyk...kyyk.",
    ".kyk.....kyk.",
    "kyyk.....kyyk",
    "kyk.......kyk",
    "kkk.......kkk",
  ],
  arc: [
    "kkkkkkkkkkkkkkkk",
    "kwwwwwwwwwwwwwwk",
    "kkkkkkkkkkkkkkkk",
    ".kssssssssssssk.",
    ".kskksssssskksk.",
    ".kssssssssssssk.",
    ".kssskkkkkksssk.",
    ".ksskk....kkssk.",
    ".kssk......kssk.",
    ".kssk......kssk.",
    ".kssk......kssk.",
    ".kssk......kssk.",
    ".kssk......kssk.",
    "kkkkk......kkkkk",
  ],
  moulin: [
    "kk...........kk",
    ".kk.........kk.",
    "..kk.......kk..",
    "...kk.....kk...",
    "....kkkYkkk....",
    "...kkkrrrkkk...",
    "..kk.krrrk.kk..",
    ".kk..krrrk..kk.",
    "kk...krrrk...kk",
    ".....krrrk.....",
    "..kkkkkkkkkkk..",
    "..krrrrrrrrrk..",
    "..krwwwwwwwrk..",
    "..krrrrrrrrrk..",
    "..krYrrYrrYrk..",
    "..krrrrrrrrrk..",
    "..kkkkkkkkkkk..",
  ],
  sacrecoeur: [
    ".......k.......",
    "......kwk......",
    ".....kwwwk.....",
    "....kwwwwwk....",
    "...kwwwwwwwk...",
    ".k.kkkkkkkkk.k.",
    "kwk.kwwwwwk.kwk",
    "kkkkkkkkkkkkkkk",
    "kwwwwwwwwwwwwwk",
    "kwwkkwwwwwkkwwk",
    "kwwkkwwwwwkkwwk",
    "kwwwwwkkkwwwwwk",
    "kwwwwwkkkwwwwwk",
    "kkkkkkkkkkkkkkk",
  ],
  pantheon: [
    ".......k.......",
    "......kwk......",
    ".....kkkkk.....",
    "....kbbbbbk....",
    "...kbbbbbbbk...",
    "...kkkkkkkkk...",
    "...kwkwkwkwk...",
    "..kkkkkkkkkkk..",
    "......kkk......",
    "....kkwwwkk....",
    "..kkwwwwwwwkk..",
    "kkkkkkkkkkkkkkk",
    "kwkwkwkwkwkwkwk",
    "kwkwkwkwkwkwkwk",
    "kwkwkwkwkwkwkwk",
    "kkkkkkkkkkkkkkk",
  ],
  invalides: [
    ".......k.......",
    ".......k.......",
    "......kYk......",
    "......kYk......",
    ".....kkkkk.....",
    "....kYYYYYk....",
    "...kYYyYyYYk...",
    "...kYyYYYyYk...",
    "...kkkkkkkkk...",
    "...kwkwkwkwk...",
    "...kwkwkwkwk...",
    ".kkkkkkkkkkkkk.",
    ".kwwwwkkkwwwwk.",
    "kkkkkkkkkkkkkkk",
    "kwwkwwkkkwwkwwk",
    "kwwkwwk.kwwkwwk",
    "kwwkwwk.kwwkwwk",
    "kkkkkkk.kkkkkkk",
  ],
  opera: [
    "........k........",
    ".......kYk.......",
    "......kkkkk......",
    ".....kgggggk.....",
    ".Y..kgggggggk..Y.",
    "kYk.kkkkkkkkk.kYk",
    "kkkkkkkkkkkkkkkkk",
    "ksssssssssssssssk",
    "ksYsYsYsYsYsYsYsk",
    "kkkkkkkkkkkkkkkkk",
    "ksbsbsbsbsbsbsbsk",
    "ksbsbsbsbsbsbsbsk",
    "kkkkkkkkkkkkkkkkk",
  ],
  grandpalais: [
    ".........krr.......",
    ".........k.........",
    ".......kkkkk.......",
    ".....kkcbcbckk.....",
    "....kcbcbcbcbck....",
    "...kcbcbcbcbcbck...",
    ".Yk.kkkkkkkkkkk.kY.",
    "kkkkkkkkkkkkkkkkkkk",
    "ksksksksksksksksksk",
    "ksksksksksksksksksk",
    "ksksksksksksksksksk",
    "kkkkkkkkkkkkkkkkkkk",
  ],
  bastille: [
    "...Y...",
    ".YYYYY.",
    "...Y...",
    "..kkk..",
    ".kkkkk.",
    "..kgk..",
    "..kgk..",
    "..kgk..",
    "..kgk..",
    "..kgk..",
    "..kgk..",
    "..kgk..",
    "..kgk..",
    "..kgk..",
    ".kkkkk.",
    ".kwwwk.",
    "kkkkkkk",
    "kwwwwwk",
    "kwwwwwk",
    "kkkkkkk",
  ],
  louvre: [
    ".......k.......",
    "......kck......",
    ".....kcbck.....",
    "....kcbcbck....",
    "...kcbcbcbck...",
    "..kcbcbcbcbck..",
    ".kcbcbcbcbcbck.",
    "kkkkkkkkkkkkkkk",
  ],
  notredame: [
    "kkkk...k...kkkk",
    "kssk..ksk..kssk",
    "kbsk..ksk..kbsk",
    "kbsk.kkkkk.kbsk",
    "ksskkssssskkssk",
    "kbsksskbksskbsk",
    "kbskskbbbkskbsk",
    "ksskssskssskssk",
    "kkkkkkkkkkkkkkk",
    "ksskssssssskssk",
    "ksskskk.kkskssk",
    "ksskk.....kkssk",
    "kkkkk.....kkkkk",
  ],
  montparnasse: [
    "kkkkkkk",
    "keeeeek",
    "kekekek",
    "keeeeek",
    "kekekek",
    "keeeeek",
    "kekekek",
    "keeeeek",
    "kekekek",
    "keeeeek",
    "kekekek",
    "keeeeek",
    "kekekek",
    "keeeeek",
    "kekekek",
    "kkkkkkk",
  ],
  obelisk: [
    "..k..",
    ".kYk.",
    ".ksk.",
    ".ksk.",
    ".ksk.",
    ".ksk.",
    ".ksk.",
    ".ksk.",
    ".ksk.",
    ".ksk.",
    ".ksk.",
    "kkkkk",
    "kwwwk",
    "kkkkk",
  ],
  pompidou: [
    "kkkkkkkkkkkkkkkkkk",
    "kbkrkwwwwwwwwkgkYk",
    "kbkrkwwwwwwrwkgkYk",
    "kbkrkkkkkkrkkkgkYk",
    "kbkrkwwwwrwwwkgkYk",
    "kbkrkwwwrwwwwkgkYk",
    "kbkrkkkrkkkkkkgkYk",
    "kbkrkwrwwwwwwkgkYk",
    "kkkkkkkkkkkkkkkkkk",
  ],
};

// Monuments placed on the map: sprite, position, label
const LANDMARKS = [
  { name: "Eiffel Tower",      sprite: "eiffel",       lng: 2.2945, lat: 48.8584 },
  { name: "Arc de Triomphe",   sprite: "arc",          lng: 2.2950, lat: 48.8738 },
  { name: "Louvre",            sprite: "louvre",       lng: 2.3358, lat: 48.8611 },
  { name: "Notre-Dame",        sprite: "notredame",    lng: 2.3499, lat: 48.8530 },
  { name: "Sacré-Cœur",        sprite: "sacrecoeur",   lng: 2.3431, lat: 48.8867 },
  { name: "Moulin Rouge",      sprite: "moulin",       lng: 2.3322, lat: 48.8841 },
  { name: "Tour Montparnasse", sprite: "montparnasse", lng: 2.3219, lat: 48.8421 },
  { name: "Obélisque",         sprite: "obelisk",      lng: 2.3212, lat: 48.8656 },
  { name: "Centre Pompidou",   sprite: "pompidou",     lng: 2.3522, lat: 48.8606 },
  { name: "Panthéon",          sprite: "pantheon",     lng: 2.3464, lat: 48.8462 },
  { name: "Invalides",         sprite: "invalides",    lng: 2.3125, lat: 48.8550 },
  { name: "Opéra Garnier",     sprite: "opera",        lng: 2.3316, lat: 48.8720 },
  { name: "Grand Palais",      sprite: "grandpalais",  lng: 2.3125, lat: 48.8661 },
  { name: "Bastille",          sprite: "bastille",     lng: 2.3691, lat: 48.8532 },
];

// Icons in the row under the title (like emoji typed on an old phone)
const ICON_ROW = ["eiffel", "arc", "notredame", "louvre", "sacrecoeur", "moulin"];

// Turns a sprite into an <svg>; each pixel becomes a crisp square of `px` screen pixels
function spriteSvg(name, px = 3) {
  const rows = SPRITES[name];
  const w = Math.max(...rows.map((r) => r.length)), h = rows.length;
  let rects = "";
  rows.forEach((row, y) => {
    // merge runs of the same colour into one rectangle (smaller page)
    for (let x = 0; x < row.length; ) {
      const ch = row[x];
      let run = 1;
      while (row[x + run] === ch) run++;
      if (ch !== "." && PIXEL_COLORS[ch]) {
        rects += `<rect x="${x}" y="${y}" width="${run}" height="1" fill="${PIXEL_COLORS[ch]}"/>`;
      }
      x += run;
    }
  });
  return `<svg class="sprite" viewBox="0 0 ${w} ${h}" width="${w * px}" height="${h * px}"
    shape-rendering="crispEdges" aria-hidden="true">${rects}</svg>`;
}

// The icon row: all icons share the same pixel size and stand on one line
function iconRowHtml(px = 3) {
  return ICON_ROW.map((name) => spriteSvg(name, px)).join("");
}
