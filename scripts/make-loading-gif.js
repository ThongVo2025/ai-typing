// Generates assets/install-loading.gif — the Squirrel installer loadingGif.
// Pure Node, zero deps, CommonJS. Reuses the icon artwork/downscale helpers
// from make-icon.js (no re-rasterizing, no new drawing code for the motif).
// Run: node scripts/make-loading-gif.js
'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { MASTER, drawMasterIcon, boxDownscale } = require('./make-icon.js');

const WIDTH = 460;
const HEIGHT = 260;
const MOTIF_SIZE = 128;

// ---------------------------------------------------------------------------
// Compose: dark background + centered icon motif (alpha-composited) + a row
// of 3 dots beneath it. Produces a flat RGB (no alpha) canvas — GIF has no
// use for alpha here, everything is opaque.
// ---------------------------------------------------------------------------
const BG = [24, 24, 27]; // #18181b — matches the icon's own background square
const DOT = [96, 165, 250]; // lighter accent blue for the loading dots

function makeCanvasRgb(width, height, bg) {
  const buf = Buffer.alloc(width * height * 3);
  for (let i = 0; i < width * height; i++) {
    buf[i * 3] = bg[0];
    buf[i * 3 + 1] = bg[1];
    buf[i * 3 + 2] = bg[2];
  }
  return buf;
}

function compositeOver(dst, dstW, dstH, src, srcW, srcH, offsetX, offsetY) {
  for (let y = 0; y < srcH; y++) {
    const dy = offsetY + y;
    if (dy < 0 || dy >= dstH) continue;
    for (let x = 0; x < srcW; x++) {
      const dx = offsetX + x;
      if (dx < 0 || dx >= dstW) continue;
      const si = (y * srcW + x) * 4;
      const a = src[si + 3] / 255;
      if (a <= 0) continue;
      const di = (dy * dstW + dx) * 3;
      dst[di] = Math.round(src[si] * a + dst[di] * (1 - a));
      dst[di + 1] = Math.round(src[si + 1] * a + dst[di + 1] * (1 - a));
      dst[di + 2] = Math.round(src[si + 2] * a + dst[di + 2] * (1 - a));
    }
  }
}

function drawDot(dst, dstW, dstH, cx, cy, radius, color) {
  const x0 = Math.floor(cx - radius);
  const x1 = Math.ceil(cx + radius);
  const y0 = Math.floor(cy - radius);
  const y1 = Math.ceil(cy + radius);
  for (let y = y0; y <= y1; y++) {
    if (y < 0 || y >= dstH) continue;
    for (let x = x0; x <= x1; x++) {
      if (x < 0 || x >= dstW) continue;
      if ((x - cx) ** 2 + (y - cy) ** 2 <= radius * radius) {
        const di = (y * dstW + x) * 3;
        dst[di] = color[0];
        dst[di + 1] = color[1];
        dst[di + 2] = color[2];
      }
    }
  }
}

function composeCanvas() {
  const canvas = makeCanvasRgb(WIDTH, HEIGHT, BG);

  const master = drawMasterIcon();
  const motif = boxDownscale(master, MASTER, MOTIF_SIZE);
  const motifX = Math.round((WIDTH - MOTIF_SIZE) / 2);
  const motifY = 28;
  compositeOver(canvas, WIDTH, HEIGHT, motif, MOTIF_SIZE, MOTIF_SIZE, motifX, motifY);

  const dotY = motifY + MOTIF_SIZE + 30;
  const dotRadius = 8;
  const dotSpacing = 30;
  const dotsStartX = WIDTH / 2 - dotSpacing;
  for (let d = 0; d < 3; d++) {
    drawDot(canvas, WIDTH, HEIGHT, dotsStartX + d * dotSpacing, dotY, dotRadius, DOT);
  }

  return canvas;
}

// ---------------------------------------------------------------------------
// Palette quantization: fixed palette built from the exact colors drawn
// (background, capsule blue + its AA blend with background, cradle/stand/base
// grey + its AA blend, dot blue). Every canvas pixel (including box-filter
// antialiased edges) is mapped to the nearest palette entry.
// ---------------------------------------------------------------------------
const PALETTE = [
  [24, 24, 27], // 0: background
  [59, 130, 246], // 1: mic capsule blue
  [42, 77, 137], // 2: bg/blue AA blend
  [228, 228, 231], // 3: cradle/stand/base light grey
  [126, 126, 129], // 4: bg/grey AA blend
  [96, 165, 250], // 5: loading dot blue
];

function nearestPaletteIndex(r, g, b) {
  let best = 0;
  let bestDist = Infinity;
  for (let i = 0; i < PALETTE.length; i++) {
    const [pr, pg, pb] = PALETTE[i];
    const dr = r - pr;
    const dg = g - pg;
    const db = b - pb;
    const dist = dr * dr + dg * dg + db * db;
    if (dist < bestDist) {
      bestDist = dist;
      best = i;
    }
  }
  return best;
}

function quantize(canvasRgb, width, height) {
  const indices = Buffer.alloc(width * height);
  for (let i = 0; i < width * height; i++) {
    indices[i] = nearestPaletteIndex(canvasRgb[i * 3], canvasRgb[i * 3 + 1], canvasRgb[i * 3 + 2]);
  }
  return indices;
}

// ---------------------------------------------------------------------------
// GIF LZW encoder (standard GIF89a variant): dictionary of code -> sequence
// string, Clear/EOI codes, table reset on overflow at 12 bits / 4096 entries.
// Code-size growth timing is the decoder-compat trap: the decoder's dictionary
// lags the encoder's by exactly one entry, so the encoder must check growth
// AFTER emitting a code but BEFORE registering the new entry (classic
// compress-derived encoder order) — checking after the add desyncs the stream.
// ---------------------------------------------------------------------------
function lzwEncode(indices, minCodeSize) {
  const clearCode = 1 << minCodeSize;
  const eoiCode = clearCode + 1;
  const bytesOut = [];
  let bitBuf = 0;
  let bitCnt = 0;

  function emit(code, size) {
    bitBuf |= code << bitCnt;
    bitCnt += size;
    while (bitCnt >= 8) {
      bytesOut.push(bitBuf & 0xff);
      bitBuf >>>= 8;
      bitCnt -= 8;
    }
  }
  function flushBits() {
    if (bitCnt > 0) {
      bytesOut.push(bitBuf & 0xff);
      bitBuf = 0;
      bitCnt = 0;
    }
  }

  let dict;
  let codeSize;
  let nextCode;
  function resetDict() {
    dict = new Map();
    for (let i = 0; i < clearCode; i++) dict.set(String(i), i);
    nextCode = eoiCode + 1;
    codeSize = minCodeSize + 1;
  }

  resetDict();
  emit(clearCode, codeSize);

  let prefix = String(indices[0]);
  for (let i = 1; i < indices.length; i++) {
    const k = indices[i];
    const combined = `${prefix},${k}`;
    if (dict.has(combined)) {
      prefix = combined;
      continue;
    }
    emit(dict.get(prefix), codeSize);
    // Growth check BEFORE the add, mirroring the decoder (see block comment).
    if (nextCode >= 1 << codeSize && codeSize < 12) {
      codeSize++;
    }
    if (nextCode <= 4095) {
      dict.set(combined, nextCode);
      nextCode++;
    } else {
      emit(clearCode, codeSize);
      resetDict();
    }
    prefix = String(k);
  }
  emit(dict.get(prefix), codeSize);
  emit(eoiCode, codeSize);
  flushBits();
  return Buffer.from(bytesOut);
}

function toSubBlocks(data) {
  const blocks = [];
  for (let i = 0; i < data.length; i += 255) {
    const slice = data.subarray(i, Math.min(i + 255, data.length));
    blocks.push(Buffer.from([slice.length]), slice);
  }
  blocks.push(Buffer.from([0])); // block terminator
  return Buffer.concat(blocks);
}

// ---------------------------------------------------------------------------
// GIF89a container
// ---------------------------------------------------------------------------
function nextPow2AtLeast2(n) {
  let p = 2;
  while (p < n) p *= 2;
  return p;
}

function buildGif(indices, width, height, palette) {
  const gctSize = nextPow2AtLeast2(palette.length); // e.g. 6 colors -> 8
  const sizeField = Math.log2(gctSize) - 1; // N such that gctSize = 2^(N+1)
  const minCodeSize = sizeField + 1;

  const header = Buffer.from('GIF89a', 'ascii');

  const lsd = Buffer.alloc(7);
  lsd.writeUInt16LE(width, 0);
  lsd.writeUInt16LE(height, 2);
  lsd[4] = 0x80 | (sizeField << 4) | sizeField; // GCT flag=1, color res=sizeField, sort=0, GCT size=sizeField
  lsd[5] = 0; // background color index
  lsd[6] = 0; // pixel aspect ratio

  const gct = Buffer.alloc(gctSize * 3);
  for (let i = 0; i < gctSize; i++) {
    const [r, g, b] = palette[i] ?? [0, 0, 0];
    gct[i * 3] = r;
    gct[i * 3 + 1] = g;
    gct[i * 3 + 2] = b;
  }

  const imageDescriptor = Buffer.alloc(10);
  imageDescriptor[0] = 0x2c; // image separator
  imageDescriptor.writeUInt16LE(0, 1); // left
  imageDescriptor.writeUInt16LE(0, 3); // top
  imageDescriptor.writeUInt16LE(width, 5);
  imageDescriptor.writeUInt16LE(height, 7);
  imageDescriptor[9] = 0; // no local color table, no interlace

  const lzwData = lzwEncode(indices, minCodeSize);
  const imageData = Buffer.concat([Buffer.from([minCodeSize]), toSubBlocks(lzwData)]);

  const trailer = Buffer.from([0x3b]);

  return Buffer.concat([header, lsd, gct, imageDescriptor, imageData, trailer]);
}

function generate() {
  const canvas = composeCanvas();
  const indices = quantize(canvas, WIDTH, HEIGHT);
  const gif = buildGif(indices, WIDTH, HEIGHT, PALETTE);

  const assets = path.join(__dirname, '..', 'assets');
  fs.mkdirSync(assets, { recursive: true });
  const outPath = path.join(assets, 'install-loading.gif');
  fs.writeFileSync(outPath, gif);
  console.log(`Wrote assets/install-loading.gif (${gif.length} bytes, ${WIDTH}x${HEIGHT})`);
}

if (require.main === module) {
  generate();
}

module.exports = { composeCanvas, quantize, lzwEncode, buildGif, PALETTE, WIDTH, HEIGHT };
