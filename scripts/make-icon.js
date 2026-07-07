// Generates assets/icon.png (256x256) and assets/icon.ico (PNG-wrapped ICO).
// Pure Node — no image libraries needed. Run: node scripts/make-icon.js
const fs = require('node:fs');
const path = require('node:path');
const zlib = require('node:zlib');

const SIZE = 256;

// ---------------------------------------------------------------------------
// Draw: dark rounded square, blue mic capsule, stand + base.
// ---------------------------------------------------------------------------
const px = Buffer.alloc(SIZE * SIZE * 4, 0); // RGBA

function put(x, y, r, g, b, a) {
  if (x < 0 || y < 0 || x >= SIZE || y >= SIZE) return;
  const i = (y * SIZE + x) * 4;
  px[i] = r;
  px[i + 1] = g;
  px[i + 2] = b;
  px[i + 3] = a;
}

const inRoundedSquare = (x, y, margin, radius) => {
  const min = margin;
  const max = SIZE - 1 - margin;
  if (x < min || x > max || y < min || y > max) return false;
  const cx = Math.min(Math.max(x, min + radius), max - radius);
  const cy = Math.min(Math.max(y, min + radius), max - radius);
  return (x - cx) ** 2 + (y - cy) ** 2 <= radius ** 2 || (x >= min + radius && x <= max - radius) || (y >= min + radius && y <= max - radius);
};

const inCapsule = (x, y, cx, top, bottom, radius) => {
  if (Math.abs(x - cx) > radius) return false;
  if (y >= top + radius && y <= bottom - radius) return true;
  const cy = y < top + radius ? top + radius : bottom - radius;
  return (x - cx) ** 2 + (y - cy) ** 2 <= radius ** 2;
};

for (let y = 0; y < SIZE; y++) {
  for (let x = 0; x < SIZE; x++) {
    // Background: dark rounded square
    if (inRoundedSquare(x, y, 8, 56)) put(x, y, 24, 24, 27, 255);

    // Mic capsule (blue)
    if (inCapsule(x, y, 128, 52, 150, 34)) put(x, y, 59, 130, 246, 255);

    // Mic cradle arc (thick ring segment)
    const dx = x - 128;
    const dy = y - 138;
    const d = Math.sqrt(dx * dx + dy * dy);
    if (d >= 50 && d <= 62 && dy >= 0) put(x, y, 228, 228, 231, 255);

    // Stand
    if (Math.abs(x - 128) <= 7 && y >= 198 && y <= 216) put(x, y, 228, 228, 231, 255);
    // Base
    if (Math.abs(x - 128) <= 34 && y >= 216 && y <= 228) put(x, y, 228, 228, 231, 255);
  }
}

// ---------------------------------------------------------------------------
// PNG encoding (RGBA8, filter 0)
// ---------------------------------------------------------------------------
const CRC_TABLE = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c >>> 0;
  }
  return t;
})();

function crc32(buf) {
  let c = 0xffffffff;
  for (const byte of buf) c = CRC_TABLE[(c ^ byte) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

function chunk(type, data) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length);
  const body = Buffer.concat([Buffer.from(type, 'ascii'), data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(body));
  return Buffer.concat([len, body, crc]);
}

const ihdr = Buffer.alloc(13);
ihdr.writeUInt32BE(SIZE, 0);
ihdr.writeUInt32BE(SIZE, 4);
ihdr[8] = 8; // bit depth
ihdr[9] = 6; // color type RGBA
const scanlines = Buffer.alloc(SIZE * (SIZE * 4 + 1));
for (let y = 0; y < SIZE; y++) {
  scanlines[y * (SIZE * 4 + 1)] = 0; // filter none
  px.copy(scanlines, y * (SIZE * 4 + 1) + 1, y * SIZE * 4, (y + 1) * SIZE * 4);
}
const png = Buffer.concat([
  Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
  chunk('IHDR', ihdr),
  chunk('IDAT', zlib.deflateSync(scanlines, { level: 9 })),
  chunk('IEND', Buffer.alloc(0)),
]);

// ---------------------------------------------------------------------------
// ICO container wrapping the PNG (valid since Vista)
// ---------------------------------------------------------------------------
const header = Buffer.alloc(6);
header.writeUInt16LE(0, 0); // reserved
header.writeUInt16LE(1, 2); // type: icon
header.writeUInt16LE(1, 4); // count
const entry = Buffer.alloc(16);
entry[0] = 0; // width 256
entry[1] = 0; // height 256
entry[4] = 1; // planes
entry.writeUInt16LE(32, 6); // bit count
entry.writeUInt32LE(png.length, 8);
entry.writeUInt32LE(22, 12); // offset
const ico = Buffer.concat([header, entry, png]);

const assets = path.join(__dirname, '..', 'assets');
fs.mkdirSync(assets, { recursive: true });
fs.writeFileSync(path.join(assets, 'icon.png'), png);
fs.writeFileSync(path.join(assets, 'icon.ico'), ico);
console.log('Wrote assets/icon.png and assets/icon.ico');
