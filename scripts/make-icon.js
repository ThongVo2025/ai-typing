// Generates the app icon family from a single hand-drawn 256x256 master:
//   assets/icon.png       - 256x256 RGBA master (as before)
//   assets/icon.ico       - multi-res ICO: 16/24/32/48/64 BMP entries, 128/256 PNG entries
//   assets/tray.png       - 16x16 simplified tray glyph
//   assets/tray@2x.png    - 32x32 simplified tray glyph
//
// Pure Node, zero deps, CommonJS. Run: node scripts/make-icon.js
//
// Exports drawing/encoding primitives (guarded by require.main) so
// scripts/make-loading-gif.js can reuse the exact same artwork without
// re-running this script's file-writing side effects.
'use strict';

const fs = require('node:fs');
const path = require('node:path');
const zlib = require('node:zlib');

const MASTER = 256;
const TRAY_MASTER = 128;
const ICO_SIZES = [16, 24, 32, 48, 64, 128, 256];
const BMP_MAX = 64; // sizes <= this are BMP-encoded ICO entries; above are PNG-encoded

// ---------------------------------------------------------------------------
// Pixel buffer helpers
// ---------------------------------------------------------------------------
function makeCanvas(size) {
  return Buffer.alloc(size * size * 4, 0); // RGBA, fully transparent
}

function put(buf, size, x, y, r, g, b, a) {
  if (x < 0 || y < 0 || x >= size || y >= size) return;
  const i = (y * size + x) * 4;
  buf[i] = r;
  buf[i + 1] = g;
  buf[i + 2] = b;
  buf[i + 3] = a;
}

// ---------------------------------------------------------------------------
// Artwork: dark rounded square, blue mic capsule, cradle arc, stand + base.
// Drawn once at MASTER resolution; every ICO size is a box-filter downscale
// of this single buffer (no nearest-neighbor / re-rasterizing per size).
// ---------------------------------------------------------------------------
function inRoundedSquare(x, y, size, margin, radius) {
  const min = margin;
  const max = size - 1 - margin;
  if (x < min || x > max || y < min || y > max) return false;
  const cx = Math.min(Math.max(x, min + radius), max - radius);
  const cy = Math.min(Math.max(y, min + radius), max - radius);
  return (
    (x - cx) ** 2 + (y - cy) ** 2 <= radius ** 2 ||
    (x >= min + radius && x <= max - radius) ||
    (y >= min + radius && y <= max - radius)
  );
}

function inCapsule(x, y, cx, top, bottom, radius) {
  if (Math.abs(x - cx) > radius) return false;
  if (y >= top + radius && y <= bottom - radius) return true;
  const cy = y < top + radius ? top + radius : bottom - radius;
  return (x - cx) ** 2 + (y - cy) ** 2 <= radius ** 2;
}

function drawMasterIcon() {
  const buf = makeCanvas(MASTER);
  for (let y = 0; y < MASTER; y++) {
    for (let x = 0; x < MASTER; x++) {
      // Background: dark rounded square
      if (inRoundedSquare(x, y, MASTER, 8, 56)) put(buf, MASTER, x, y, 24, 24, 27, 255);

      // Mic capsule (blue)
      if (inCapsule(x, y, 128, 52, 150, 34)) put(buf, MASTER, x, y, 59, 130, 246, 255);

      // Mic cradle arc (thick ring segment)
      const dx = x - 128;
      const dy = y - 138;
      const d = Math.sqrt(dx * dx + dy * dy);
      if (d >= 50 && d <= 62 && dy >= 0) put(buf, MASTER, x, y, 228, 228, 231, 255);

      // Stand
      if (Math.abs(x - 128) <= 7 && y >= 198 && y <= 216) put(buf, MASTER, x, y, 228, 228, 231, 255);
      // Base
      if (Math.abs(x - 128) <= 34 && y >= 216 && y <= 228) put(buf, MASTER, x, y, 228, 228, 231, 255);
    }
  }
  return buf;
}

// Simplified high-contrast tray glyph: bold mic capsule + stand/base, near-white
// on transparent, no square backdrop — must stay legible at 16px. Drawn once at
// TRAY_MASTER and box-filter downscaled, same as the main icon.
function drawTrayGlyph() {
  const buf = makeCanvas(TRAY_MASTER);
  const cx = TRAY_MASTER / 2;
  const [r, g, b, a] = [244, 244, 245, 255]; // #f4f4f5
  for (let y = 0; y < TRAY_MASTER; y++) {
    for (let x = 0; x < TRAY_MASTER; x++) {
      if (inCapsule(x, y, cx, 20, 76, 22)) put(buf, TRAY_MASTER, x, y, r, g, b, a);
      if (Math.abs(x - cx) <= 7 && y >= 76 && y <= 100) put(buf, TRAY_MASTER, x, y, r, g, b, a);
      if (Math.abs(x - cx) <= 24 && y >= 100 && y <= 112) put(buf, TRAY_MASTER, x, y, r, g, b, a);
    }
  }
  return buf;
}

// ---------------------------------------------------------------------------
// Box-filter downscale: area-weighted average of covered source pixels per
// channel (plain, non-alpha-weighted average — acceptable per spec). Handles
// non-integer scale ratios (e.g. 256 -> 24) correctly via fractional overlap.
// ---------------------------------------------------------------------------
function boxDownscale(src, srcSize, dstSize) {
  if (srcSize === dstSize) return Buffer.from(src);
  const dst = Buffer.alloc(dstSize * dstSize * 4);
  const ratio = srcSize / dstSize;
  for (let dy = 0; dy < dstSize; dy++) {
    const sy0 = dy * ratio;
    const sy1 = sy0 + ratio;
    const yStart = Math.floor(sy0);
    const yEnd = Math.min(srcSize, Math.ceil(sy1));
    for (let dx = 0; dx < dstSize; dx++) {
      const sx0 = dx * ratio;
      const sx1 = sx0 + ratio;
      const xStart = Math.floor(sx0);
      const xEnd = Math.min(srcSize, Math.ceil(sx1));

      let r = 0;
      let g = 0;
      let b = 0;
      let a = 0;
      let w = 0;
      for (let sy = yStart; sy < yEnd; sy++) {
        const wy = Math.min(sy + 1, sy1) - Math.max(sy, sy0);
        if (wy <= 0) continue;
        for (let sx = xStart; sx < xEnd; sx++) {
          const wx = Math.min(sx + 1, sx1) - Math.max(sx, sx0);
          if (wx <= 0) continue;
          const weight = wx * wy;
          const i = (sy * srcSize + sx) * 4;
          r += src[i] * weight;
          g += src[i + 1] * weight;
          b += src[i + 2] * weight;
          a += src[i + 3] * weight;
          w += weight;
        }
      }
      const o = (dy * dstSize + dx) * 4;
      if (w > 0) {
        dst[o] = Math.round(r / w);
        dst[o + 1] = Math.round(g / w);
        dst[o + 2] = Math.round(b / w);
        dst[o + 3] = Math.round(a / w);
      }
    }
  }
  return dst;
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

/** Encodes a square RGBA8 buffer as a full PNG file (signature + IHDR/IDAT/IEND). */
function encodePng(buf, size) {
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(size, 0);
  ihdr.writeUInt32BE(size, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // color type RGBA
  const scanlines = Buffer.alloc(size * (size * 4 + 1));
  for (let y = 0; y < size; y++) {
    scanlines[y * (size * 4 + 1)] = 0; // filter none
    buf.copy(scanlines, y * (size * 4 + 1) + 1, y * size * 4, (y + 1) * size * 4);
  }
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', ihdr),
    chunk('IDAT', zlib.deflateSync(scanlines, { level: 9 })),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

// ---------------------------------------------------------------------------
// ICO BMP entry (for sizes <= BMP_MAX): 40-byte BITMAPINFOHEADER + bottom-up
// BGRA XOR pixel data (32bpp, no row padding needed) + 1bpp AND mask (all
// zero — alpha channel alone drives transparency).
// ---------------------------------------------------------------------------
function encodeBmpEntry(buf, size) {
  const maskRowBytes = Math.ceil(size / 32) * 4;

  const header = Buffer.alloc(40);
  header.writeUInt32LE(40, 0); // biSize
  header.writeInt32LE(size, 4); // biWidth
  header.writeInt32LE(size * 2, 8); // biHeight (XOR + AND)
  header.writeUInt16LE(1, 12); // biPlanes
  header.writeUInt16LE(32, 14); // biBitCount
  header.writeUInt32LE(0, 16); // biCompression (BI_RGB)
  header.writeUInt32LE(size * size * 4 + maskRowBytes * size, 20); // biSizeImage
  header.writeInt32LE(0, 24); // biXPelsPerMeter
  header.writeInt32LE(0, 28); // biYPelsPerMeter
  header.writeUInt32LE(0, 32); // biClrUsed
  header.writeUInt32LE(0, 36); // biClrImportant

  const xor = Buffer.alloc(size * size * 4);
  for (let fileRow = 0; fileRow < size; fileRow++) {
    const srcY = size - 1 - fileRow; // bottom-up
    for (let x = 0; x < size; x++) {
      const si = (srcY * size + x) * 4;
      const di = (fileRow * size + x) * 4;
      xor[di] = buf[si + 2]; // B
      xor[di + 1] = buf[si + 1]; // G
      xor[di + 2] = buf[si]; // R
      xor[di + 3] = buf[si + 3]; // A
    }
  }

  const andMask = Buffer.alloc(maskRowBytes * size, 0);
  return Buffer.concat([header, xor, andMask]);
}

/** Builds a full ICO file from [{ size, data }] entries, in directory order. */
function buildIco(images) {
  const count = images.length;
  const header = Buffer.alloc(6);
  header.writeUInt16LE(0, 0); // reserved
  header.writeUInt16LE(1, 2); // type: icon
  header.writeUInt16LE(count, 4); // count

  let offset = 6 + 16 * count;
  const entries = [];
  for (const { size, data } of images) {
    const entry = Buffer.alloc(16);
    entry[0] = size >= 256 ? 0 : size; // width
    entry[1] = size >= 256 ? 0 : size; // height
    entry[2] = 0; // colorCount
    entry[3] = 0; // reserved
    entry.writeUInt16LE(1, 4); // planes
    entry.writeUInt16LE(32, 6); // bitCount
    entry.writeUInt32LE(data.length, 8); // bytesInRes
    entry.writeUInt32LE(offset, 12); // imageOffset
    entries.push(entry);
    offset += data.length;
  }
  return Buffer.concat([header, ...entries, ...images.map((img) => img.data)]);
}

function buildIcoFromMaster(master) {
  const images = ICO_SIZES.map((size) => {
    const scaled = size === MASTER ? master : boxDownscale(master, MASTER, size);
    const data = size <= BMP_MAX ? encodeBmpEntry(scaled, size) : encodePng(scaled, size);
    return { size, data };
  });
  return buildIco(images);
}

// ---------------------------------------------------------------------------
// Entry point
// ---------------------------------------------------------------------------
function generateAll() {
  const master = drawMasterIcon();
  const iconPng = encodePng(master, MASTER);
  const ico = buildIcoFromMaster(master);

  const trayMaster = drawTrayGlyph();
  const tray16 = encodePng(boxDownscale(trayMaster, TRAY_MASTER, 16), 16);
  const tray32 = encodePng(boxDownscale(trayMaster, TRAY_MASTER, 32), 32);

  const assets = path.join(__dirname, '..', 'assets');
  fs.mkdirSync(assets, { recursive: true });

  const outputs = [
    ['icon.png', iconPng],
    ['icon.ico', ico],
    ['tray.png', tray16],
    ['tray@2x.png', tray32],
  ];
  for (const [name, data] of outputs) {
    fs.writeFileSync(path.join(assets, name), data);
    console.log(`Wrote assets/${name} (${data.length} bytes)`);
  }
}

if (require.main === module) {
  generateAll();
}

module.exports = {
  MASTER,
  TRAY_MASTER,
  ICO_SIZES,
  drawMasterIcon,
  drawTrayGlyph,
  boxDownscale,
  encodePng,
  encodeBmpEntry,
  buildIco,
  buildIcoFromMaster,
};
