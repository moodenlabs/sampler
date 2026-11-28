#!/usr/bin/env node
/**
 * Generates PWA icons (192 / 512 / maskable / apple-touch) as PNG files.
 * Pure Node — no dependencies. Run: node scripts/gen-icons.mjs
 */
import { deflateSync } from 'node:zlib';
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const outDir = join(root, 'public', 'icons');
mkdirSync(outDir, { recursive: true });

// ─── minimal PNG encoder (RGBA, no interlace) ────────────────────────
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
  for (let i = 0; i < buf.length; i++) c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

function chunk(type, data) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length, 0);
  const typeBuf = Buffer.from(type, 'ascii');
  const crcBuf = Buffer.alloc(4);
  crcBuf.writeUInt32BE(crc32(Buffer.concat([typeBuf, data])), 0);
  return Buffer.concat([len, typeBuf, data, crcBuf]);
}

function encodePng(width, height, rgba) {
  const sig = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // RGBA
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;
  // raw scanlines with filter byte 0
  const raw = Buffer.alloc((width * 4 + 1) * height);
  for (let y = 0; y < height; y++) {
    raw[y * (width * 4 + 1)] = 0;
    rgba.copy(raw, y * (width * 4 + 1) + 1, y * width * 4, (y + 1) * width * 4);
  }
  const idat = deflateSync(raw, { level: 9 });
  return Buffer.concat([sig, chunk('IHDR', ihdr), chunk('IDAT', idat), chunk('IEND', Buffer.alloc(0))]);
}

// ─── drawing ─────────────────────────────────────────────────────────
const BG = [0x17, 0x18, 0x1c, 255];
const BORDER = [0x38, 0x3a, 0x43, 255];
const PURPLE = [0xa7, 0x8b, 0xfa, 255];

function inRoundedRect(px, py, x0, y0, x1, y1, r) {
  const cx = Math.max(x0 + r, Math.min(px, x1 - r));
  const cy = Math.max(y0 + r, Math.min(py, y1 - r));
  const dx = px - cx;
  const dy = py - cy;
  return dx * dx + dy * dy <= r * r;
}

function inCapsule(px, py, cx, y0, y1, r) {
  const cy = Math.max(y0, Math.min(py, y1));
  const dx = px - cx;
  const dy = py - cy;
  return dx * dx + dy * dy <= r * r;
}

function renderIcon(size, { maskable = false } = {}) {
  const rgba = Buffer.alloc(size * size * 4);
  const write = (x, y, [r, g, b, a]) => {
    if (x < 0 || y < 0 || x >= size || y >= size) return;
    const i = (y * size + x) * 4;
    rgba[i] = r;
    rgba[i + 1] = g;
    rgba[i + 2] = b;
    rgba[i + 3] = a;
  };

  const radius = maskable ? 0 : size * 0.19;
  const borderW = Math.max(2, size * 0.028);

  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const px = x + 0.5;
      const py = y + 0.5;
      if (maskable) {
        write(x, y, BG);
      } else if (inRoundedRect(px, py, 0, 0, size - 1, size - 1, radius)) {
        write(x, y, BG);
        // subtle inner border
        if (
          inRoundedRect(px, py, borderW, borderW, size - 1 - borderW, size - 1 - borderW, Math.max(1, radius - borderW)) ===
            false &&
          inRoundedRect(px, py, 0, 0, size - 1, size - 1, radius)
        ) {
          write(x, y, BORDER);
        }
      } else {
        write(x, y, [0, 0, 0, 0]);
      }
    }
  }

  // waveform bars (capsule style)
  const scale = maskable ? 0.56 : 0.66;
  const contentW = size * scale;
  const barW = contentW * 0.17;
  const gap = contentW * 0.115;
  const totalW = barW * 4 + gap * 3;
  const startX = (size - totalW) / 2 + barW / 2;
  const heights = [0.3, 0.52, 0.38, 0.66].map((h) => h * size * scale);
  const maxH = Math.max(...heights);

  for (let b = 0; b < 4; b++) {
    const cx = startX + b * (barW + gap);
    const h = heights[b];
    const y0 = size / 2 - h / 2;
    const y1 = size / 2 + h / 2;
    const r = barW / 2;
    for (let y = 0; y < size; y++) {
      for (let x = 0; x < size; x++) {
        if (inCapsule(x + 0.5, y + 0.5, cx, y0, y1, r)) write(x, y, PURPLE);
      }
    }
  }
  void maxH;
  return rgba;
}

const targets = [
  ['icon-192.png', 192, {}],
  ['icon-512.png', 512, {}],
  ['icon-maskable-512.png', 512, { maskable: true }],
  ['apple-touch-icon.png', 180, { maskable: true }],
];

for (const [name, size, opts] of targets) {
  const rgba = renderIcon(size, opts);
  const png = encodePng(size, size, rgba);
  writeFileSync(join(outDir, name), png);
  console.log(`✓ ${name} (${size}×${size}, ${png.length} bytes)`);
}
