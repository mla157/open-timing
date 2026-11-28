/**
 * Renders the app icons (public/icons/*.png) without any image library:
 * a white stopwatch on the primary blue. Run `node scripts/generate-icons.mjs` from apps/web
 * after changing the drawing. The PNGs are committed, so the build does not need this script.
 */
import { Buffer } from 'node:buffer';
import { mkdirSync, writeFileSync } from 'node:fs';
import process from 'node:process';
import { URL } from 'node:url';
import { deflateSync } from 'node:zlib';

const BLUE = [0x0b, 0x57, 0xd0];
const WHITE = [0xff, 0xff, 0xff];
const SAMPLES = 4;

/** Distance from point (px, py) to the segment (ax, ay)-(bx, by). */
function segmentDistance(px, py, ax, ay, bx, by) {
  const dx = bx - ax;
  const dy = by - ay;
  const t = Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / (dx * dx + dy * dy)));
  return Math.hypot(px - (ax + t * dx), py - (ay + t * dy));
}

function insideRoundedSquare(x, y, radius) {
  const cx = Math.min(Math.max(x, radius), 1 - radius);
  const cy = Math.min(Math.max(y, radius), 1 - radius);
  return Math.hypot(x - cx, y - cy) <= radius;
}

/** True where the white stopwatch is drawn (unit square coordinates). */
function insideWatch(x, y) {
  const [cx, cy] = [0.5, 0.56];
  const d = Math.hypot(x - cx, y - cy);
  const ring = d <= 0.27 && d >= 0.205;
  const dot = d <= 0.04;
  const hand = segmentDistance(x, y, cx, cy, cx + 0.085, cy - 0.15) <= 0.025;
  const stem = x >= 0.46 && x <= 0.54 && y >= 0.2 && y <= 0.3;
  const knob = x >= 0.4 && x <= 0.6 && y >= 0.16 && y <= 0.21;
  return ring || dot || hand || stem || knob;
}

/** @returns {Buffer} RGBA pixels. `maskable` fills the whole square, otherwise corners are transparent. */
function render(size, maskable) {
  const pixels = Buffer.alloc(size * size * 4);
  for (let py = 0; py < size; py++) {
    for (let px = 0; px < size; px++) {
      let background = 0;
      let watch = 0;
      for (let sy = 0; sy < SAMPLES; sy++) {
        for (let sx = 0; sx < SAMPLES; sx++) {
          const x = (px + (sx + 0.5) / SAMPLES) / size;
          const y = (py + (sy + 0.5) / SAMPLES) / size;
          if (maskable || insideRoundedSquare(x, y, 0.2)) {
            background++;
            if (insideWatch(x, y)) watch++;
          }
        }
      }
      const total = SAMPLES * SAMPLES;
      const alpha = background / total;
      const mix = background === 0 ? 0 : watch / background;
      const offset = (py * size + px) * 4;
      for (let c = 0; c < 3; c++) {
        pixels[offset + c] = Math.round((BLUE[c] ?? 0) * (1 - mix) + (WHITE[c] ?? 0) * mix);
      }
      pixels[offset + 3] = Math.round(alpha * 255);
    }
  }
  return pixels;
}

const CRC_TABLE = Array.from({ length: 256 }, (_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});

function crc32(buffer) {
  let crc = 0xffffffff;
  for (const byte of buffer) crc = (CRC_TABLE[(crc ^ byte) & 0xff] ?? 0) ^ (crc >>> 8);
  return (crc ^ 0xffffffff) >>> 0;
}

function chunk(type, data) {
  const body = Buffer.concat([Buffer.from(type, 'ascii'), data]);
  const out = Buffer.alloc(body.length + 8);
  out.writeUInt32BE(data.length, 0);
  body.copy(out, 4);
  out.writeUInt32BE(crc32(body), body.length + 4);
  return out;
}

function encodePng(size, rgba) {
  const header = Buffer.alloc(13);
  header.writeUInt32BE(size, 0);
  header.writeUInt32BE(size, 4);
  header[8] = 8; // bit depth
  header[9] = 6; // RGBA
  const rows = Buffer.alloc((size * 4 + 1) * size);
  for (let y = 0; y < size; y++) {
    rgba.copy(rows, y * (size * 4 + 1) + 1, y * size * 4, (y + 1) * size * 4);
  }
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', header),
    chunk('IDAT', deflateSync(rows, { level: 9 })),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

const outDir = new URL('../public/icons/', import.meta.url);
mkdirSync(outDir, { recursive: true });
const icons = [
  ['icon-192.png', 192, false],
  ['icon-512.png', 512, false],
  ['icon-maskable-512.png', 512, true],
  ['apple-touch-icon.png', 180, true],
];
for (const [name, size, maskable] of icons) {
  writeFileSync(new URL(name, outDir), encodePng(size, render(size, maskable)));
  process.stdout.write(`wrote public/icons/${name}\n`);
}
