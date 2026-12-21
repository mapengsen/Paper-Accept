/**
 * Pure-Node PNG icon generator for Accept paper (zero external dependencies).
 * Renders an anti-aliased folded manuscript sheet with an emerald acceptance badge.
 */

import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { fileURLToPath } from 'node:url';

const SIZES = [16, 32, 48, 128];
const ROOT_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const OUT_DIR = path.join(ROOT_DIR, 'assets', 'brand');

function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i += 1) {
    c ^= buf[i];
    for (let k = 0; k < 8; k += 1) {
      c = (c >>> 1) ^ (0xedb88320 & -(c & 1));
    }
  }
  return (c ^ 0xffffffff) >>> 0;
}

function makeChunk(type, data) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length, 0);
  const typeBuf = Buffer.from(type, 'ascii');
  const crcBuf = Buffer.alloc(4);
  crcBuf.writeUInt32BE(crc32(Buffer.concat([typeBuf, data])), 0);
  return Buffer.concat([len, typeBuf, data, crcBuf]);
}

function encodePng(width, height, rgba) {
  const sig = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // RGBA
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;

  const stride = width * 4;
  const raw = Buffer.alloc((stride + 1) * height);
  for (let y = 0; y < height; y += 1) {
    const rowStart = y * (stride + 1);
    raw[rowStart] = 0; // filter none
    rgba.copy(raw, rowStart + 1, y * stride, (y + 1) * stride);
  }
  const compressed = zlib.deflateSync(raw, { level: 9 });

  return Buffer.concat([
    sig,
    makeChunk('IHDR', ihdr),
    makeChunk('IDAT', compressed),
    makeChunk('IEND', Buffer.alloc(0)),
  ]);
}

function distToSegment(px, py, x1, y1, x2, y2) {
  const dx = x2 - x1;
  const dy = y2 - y1;
  const lenSq = dx * dx + dy * dy;
  let t = lenSq > 0 ? ((px - x1) * dx + (py - y1) * dy) / lenSq : 0;
  t = Math.max(0, Math.min(1, t));
  const cx = x1 + t * dx;
  const cy = y1 + t * dy;
  return Math.hypot(px - cx, py - cy);
}

function insideRoundedRect(x, y, left, top, right, bottom, r) {
  const cx = Math.max(left + r, Math.min(x, right - r));
  const cy = Math.max(top + r, Math.min(y, bottom - r));
  return Math.hypot(x - cx, y - cy) <= r;
}

function samplePixel(u, v) {
  // Normalized coordinates in [0, 128]
  const x = u * 128;
  const y = v * 128;

  // Outer emerald rounded tile
  if (!insideRoundedRect(x, y, 6, 6, 122, 122, 28)) {
    return [0, 0, 0, 0];
  }

  // Background gradient (#0F766E -> #059669)
  const t = Math.max(0, Math.min(1, ((x - 12) + (y - 8)) / 216));
  let r = 15 + (5 - 15) * t;
  let g = 118 + (150 - 118) * t;
  let b = 110 + (105 - 110) * t;

  // Manuscript paper sheet (x: 32..92, y: 20..106) with folded top-right corner
  const inSheet = insideRoundedRect(x, y, 32, 20, 92, 106, 7) && (x + (128 - y) <= 178);
  if (inSheet) {
    r = 250;
    g = 253;
    b = 251;

    // Folded corner triangle (x >= 70 && y <= 42)
    if (x >= 70 && y <= 42 && (x - 70) <= (y - 20) + 22) {
      if (y <= 42 && x >= 70) {
        r = 167;
        g = 243;
        b = 208;
      }
    }

    // Manuscript horizontal lines
    if (y >= 41 && y <= 47 && x >= 42 && x <= 66) {
      r = 148;
      g = 163;
      b = 184;
    } else if (y >= 53 && y <= 59 && x >= 42 && x <= 82) {
      r = 203;
      g = 213;
      b = 225;
    } else if (y >= 65 && y <= 71 && x >= 42 && x <= 62) {
      r = 203;
      g = 213;
      b = 225;
    }
  }

  // Acceptance seal circle at (80, 86), radius 24 with white halo
  const dCircle = Math.hypot(x - 80, y - 86);
  if (dCircle <= 25.5) {
    if (dCircle >= 20.5) {
      // Crisp white ring
      r = 255;
      g = 255;
      b = 255;
    } else {
      // Deep emerald seal interior
      r = 13;
      g = 115;
      b = 104;

      // White checkmark strokes
      const d1 = distToSegment(x, y, 70, 86.5, 77, 93.5);
      const d2 = distToSegment(x, y, 77, 93.5, 91, 78);
      if (Math.min(d1, d2) <= 3.6) {
        r = 255;
        g = 255;
        b = 255;
      }
    }
  }

  return [r, g, b, 255];
}

function renderIcon(size) {
  const rgba = Buffer.alloc(size * size * 4);
  const ss = 4; // 4x4 supersampling for razor-sharp edges
  for (let y = 0; y < size; y += 1) {
    for (let x = 0; x < size; x += 1) {
      let sr = 0;
      let sg = 0;
      let sb = 0;
      let sa = 0;
      for (let sy = 0; sy < ss; sy += 1) {
        for (let sx = 0; sx < ss; sx += 1) {
          const u = (x + (sx + 0.5) / ss) / size;
          const v = (y + (sy + 0.5) / ss) / size;
          const [r, g, b, a] = samplePixel(u, v);
          sr += r * (a / 255);
          sg += g * (a / 255);
          sb += b * (a / 255);
          sa += a;
        }
      }
      const samples = ss * ss;
      const alpha = sa / samples;
      const idx = (y * size + x) * 4;
      if (alpha > 0.5) {
        rgba[idx] = Math.round((sr / samples) / (alpha / 255));
        rgba[idx + 1] = Math.round((sg / samples) / (alpha / 255));
        rgba[idx + 2] = Math.round((sb / samples) / (alpha / 255));
        rgba[idx + 3] = Math.round(alpha);
      }
    }
  }
  return encodePng(size, size, rgba);
}

fs.mkdirSync(OUT_DIR, { recursive: true });
for (const size of SIZES) {
  const outPath = path.join(OUT_DIR, `icon-${size}.png`);
  fs.writeFileSync(outPath, renderIcon(size));
  console.log(`Generated ${outPath}`);
}
