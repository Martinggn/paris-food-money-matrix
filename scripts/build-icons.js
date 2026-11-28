/**
 * Generates the app icons (home screen, Android, PWA) from the
 * Eiffel Tower pixel sprite in assets/js/sprites.js.
 *
 * Usage: npm run icons   (or: node scripts/build-icons.js)
 * Output: assets/icons/apple-touch-icon.png (180), icon-192.png, icon-512.png
 *
 * Self-contained PNG encoder (zlib from Node core), no dependencies.
 */

const fs = require("fs");
const path = require("path");
const vm = require("vm");
const zlib = require("zlib");

const ROOT = path.join(__dirname, "..");
const OUT_DIR = path.join(ROOT, "assets", "icons");
const BACKGROUND = "#FAF3E3";   // cream
const SPRITE = "eiffel";
const ICON_FILL = 0.72;          // sprite height as a share of the icon (keeps a safe margin)

const ICONS = [
  { file: "apple-touch-icon.png", size: 180 },
  { file: "icon-192.png", size: 192 },
  { file: "icon-512.png", size: 512 },
];

// Load SPRITES / PIXEL_COLORS from the browser script
const sandbox = {};
vm.runInNewContext(
  fs.readFileSync(path.join(ROOT, "assets", "js", "sprites.js"), "utf8") +
    "\nthis.SPRITES = SPRITES; this.PIXEL_COLORS = PIXEL_COLORS;",
  sandbox,
);
const { SPRITES, PIXEL_COLORS } = sandbox;

const hexToRgb = (hex) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));

/* ---------- Minimal PNG encoder (RGB, 8-bit) ---------- */

const CRC_TABLE = Array.from({ length: 256 }, (_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});

function crc32(buffer) {
  let c = 0xffffffff;
  for (const byte of buffer) c = CRC_TABLE[(c ^ byte) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

function chunk(type, data) {
  const length = Buffer.alloc(4);
  length.writeUInt32BE(data.length);
  const typeAndData = Buffer.concat([Buffer.from(type, "ascii"), data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(typeAndData));
  return Buffer.concat([length, typeAndData, crc]);
}

function encodePng(width, height, rgb) {
  const header = Buffer.alloc(13);
  header.writeUInt32BE(width, 0);
  header.writeUInt32BE(height, 4);
  header[8] = 8;  // bit depth
  header[9] = 2;  // colour type: RGB
  const raw = Buffer.alloc((width * 3 + 1) * height);
  for (let y = 0; y < height; y++) {
    raw[y * (width * 3 + 1)] = 0; // filter: none
    rgb.copy(raw, y * (width * 3 + 1) + 1, y * width * 3, (y + 1) * width * 3);
  }
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk("IHDR", header),
    chunk("IDAT", zlib.deflateSync(raw, { level: 9 })),
    chunk("IEND", Buffer.alloc(0)),
  ]);
}

/* ---------- Draw the sprite on a cream square ---------- */

function renderIcon(size) {
  const rows = SPRITES[SPRITE];
  const spriteW = Math.max(...rows.map((r) => r.length));
  const spriteH = rows.length;
  const scale = Math.max(1, Math.floor((size * ICON_FILL) / spriteH)); // whole pixels stay crisp
  const offsetX = Math.round((size - spriteW * scale) / 2);
  const offsetY = Math.round((size - spriteH * scale) / 2);

  const rgb = Buffer.alloc(size * size * 3);
  const bg = hexToRgb(BACKGROUND);
  for (let i = 0; i < size * size; i++) rgb.set(bg, i * 3);

  rows.forEach((row, y) => [...row].forEach((ch, x) => {
    const color = PIXEL_COLORS[ch];
    if (!color) return;
    const value = hexToRgb(color);
    for (let dy = 0; dy < scale; dy++) {
      for (let dx = 0; dx < scale; dx++) {
        const px = offsetX + x * scale + dx;
        const py = offsetY + y * scale + dy;
        rgb.set(value, (py * size + px) * 3);
      }
    }
  }));
  return encodePng(size, size, rgb);
}

fs.mkdirSync(OUT_DIR, { recursive: true });
for (const { file, size } of ICONS) {
  const png = renderIcon(size);
  fs.writeFileSync(path.join(OUT_DIR, file), png);
  console.log(`${file.padEnd(22)} ${size}×${size}  ${(png.length / 1024).toFixed(1)} KB`);
}
