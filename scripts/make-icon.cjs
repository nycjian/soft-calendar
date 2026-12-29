const fs = require('fs');
const path = require('path');
const zlib = require('zlib');

function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    c ^= buf[i];
    for (let k = 0; k < 8; k++) {
      c = (c >>> 1) ^ (c & 1 ? 0xedb88320 : 0);
    }
  }
  return (c ^ 0xffffffff) >>> 0;
}

function pngChunk(type, data) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length, 0);
  const typeBuf = Buffer.from(type, 'ascii');
  const crcBuf = Buffer.alloc(4);
  crcBuf.writeUInt32BE(crc32(Buffer.concat([typeBuf, data])), 0);
  return Buffer.concat([len, typeBuf, data, crcBuf]);
}

function encodePNG(width, height, rgba) {
  const sig = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8;
  ihdr[9] = 6;
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;

  const rawRows = [];
  for (let y = 0; y < height; y++) {
    rawRows.push(Buffer.from([0]));
    rawRows.push(rgba.subarray(y * width * 4, (y + 1) * width * 4));
  }
  const compressed = zlib.deflateSync(Buffer.concat(rawRows), { level: 9 });
  return Buffer.concat([
    sig,
    pngChunk('IHDR', ihdr),
    pngChunk('IDAT', compressed),
    pngChunk('IEND', Buffer.alloc(0)),
  ]);
}

function createCalendarIconPng(size) {
  const rgba = Buffer.alloc(size * size * 4);
  const s = size / 256;

  function blendPixel(x, y, r, g, b, a) {
    if (x < 0 || x >= size || y < 0 || y >= size || a <= 0) return;
    const idx = (y * size + x) * 4;
    const alpha = a / 255;
    const inv = 1 - alpha;
    const dstA = rgba[idx + 3] / 255;
    const outA = alpha + dstA * inv;
    if (outA <= 0) return;
    rgba[idx] = Math.round((r * alpha + rgba[idx] * dstA * inv) / outA);
    rgba[idx + 1] = Math.round((g * alpha + rgba[idx + 1] * dstA * inv) / outA);
    rgba[idx + 2] = Math.round((b * alpha + rgba[idx + 2] * dstA * inv) / outA);
    rgba[idx + 3] = Math.round(outA * 255);
  }

  function roundedRectSDF(x, y, x0, y0, x1, y1, radius) {
    const cx = (x0 + x1) / 2;
    const cy = (y0 + y1) / 2;
    const hx = (x1 - x0) / 2 - radius;
    const hy = (y1 - y0) / 2 - radius;
    const qx = Math.abs(x - cx) - hx;
    const qy = Math.abs(y - cy) - hy;
    const out = Math.hypot(Math.max(qx, 0), Math.max(qy, 0));
    const inside = Math.min(Math.max(qx, qy), 0);
    return out + inside - radius;
  }

  // 主卡片 (20..236, 圆角 52)
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const px = x / s;
      const py = y / s;

      // 柔和底投影
      const sdShadow = roundedRectSDF(px, py - 8, 22, 22, 234, 234, 52);
      if (sdShadow < 18) {
        const t = Math.max(0, 1 - Math.max(0, sdShadow) / 18);
        blendPixel(x, y, 120, 134, 156, Math.round(t * t * 72));
      }

      // 主陶瓷白卡片
      const sdCard = roundedRectSDF(px, py, 20, 18, 236, 234, 52);
      if (sdCard < 1.2) {
        const cov = Math.max(0, Math.min(1, 0.6 - sdCard * 0.8));
        const grad = (px + py) / 512;
        const r = Math.round(248 - grad * 14);
        const g = Math.round(250 - grad * 12);
        const b = Math.round(253 - grad * 8);
        blendPixel(x, y, r, g, b, Math.round(cov * 255));

        // 顶部珊瑚橙色胶囊条 (y: 44..72, x: 48..146)
        const sdPill = roundedRectSDF(px, py, 48, 46, 152, 74, 14);
        if (sdPill < 1.2) {
          const pcov = Math.max(0, Math.min(1, 0.6 - sdPill * 0.8));
          blendPixel(x, y, 234, 88, 60, Math.round(pcov * 255));
        }

        // 右上角小圆钮
        const dCircle = Math.hypot(px - 196, py - 60) - 15;
        if (dCircle < 1.2) {
          const ccov = Math.max(0, Math.min(1, 0.6 - dCircle * 0.8));
          blendPixel(x, y, 222, 228, 238, Math.round(ccov * 255));
        }

        // 中部内凹日期面板
        const sdWell = roundedRectSDF(px, py, 44, 100, 212, 206, 28);
        if (sdWell < 1.2) {
          const wcov = Math.max(0, Math.min(1, 0.6 - sdWell * 0.8));
          blendPixel(x, y, 228, 233, 241, Math.round(wcov * 255));
        }
      }
    }
  }

  // 3x2 极简日历方块 + 1 个珊瑚橙高亮选中卡片
  const cells = [
    [76, 132, false], [128, 132, false], [180, 132, false],
    [76, 174, false], [128, 174, true],  [180, 174, false],
  ];

  for (const [cx, cy, accent] of cells) {
    for (let y = 0; y < size; y++) {
      for (let x = 0; x < size; x++) {
        const px = x / s;
        const py = y / s;
        if (accent) {
          const sdSel = roundedRectSDF(px, py, cx - 19, cy - 17, cx + 19, cy + 17, 10);
          if (sdSel < 1.2) {
            const cov = Math.max(0, Math.min(1, 0.6 - sdSel * 0.8));
            blendPixel(x, y, 255, 255, 255, Math.round(cov * 255));
          }
          const dDot = Math.hypot(px - cx, py - cy) - 7;
          if (dDot < 1.2) {
            const cov = Math.max(0, Math.min(1, 0.6 - dDot * 0.8));
            blendPixel(x, y, 234, 88, 60, Math.round(cov * 255));
          }
        } else {
          const dDot = Math.hypot(px - cx, py - cy) - 6.5;
          if (dDot < 1.2) {
            const cov = Math.max(0, Math.min(1, 0.6 - dDot * 0.8));
            blendPixel(x, y, 76, 84, 98, Math.round(cov * 215));
          }
        }
      }
    }
  }

  return encodePNG(size, size, rgba);
}

function buildIco(pngBuffers, sizes) {
  const count = pngBuffers.length;
  const header = Buffer.alloc(6);
  header.writeUInt16LE(0, 0); // reserved
  header.writeUInt16LE(1, 2); // type 1 = ICO
  header.writeUInt16LE(count, 4);

  const entries = [];
  let offset = 6 + count * 16;

  for (let i = 0; i < count; i++) {
    const png = pngBuffers[i];
    const sz = sizes[i];
    const entry = Buffer.alloc(16);
    entry[0] = sz >= 256 ? 0 : sz;
    entry[1] = sz >= 256 ? 0 : sz;
    entry[2] = 0;
    entry[3] = 0;
    entry.writeUInt16LE(1, 4); // color planes
    entry.writeUInt16LE(32, 6); // bpp
    entry.writeUInt32LE(png.length, 8);
    entry.writeUInt32LE(offset, 12);
    entries.push(entry);
    offset += png.length;
  }

  return Buffer.concat([header, ...entries, ...pngBuffers]);
}

const outDir = path.join(__dirname, '..', 'build');
fs.mkdirSync(outDir, { recursive: true });

const sizes = [256, 64, 48, 32, 16];
const pngs = sizes.map((sz) => createCalendarIconPng(sz));
const ico = buildIco(pngs, sizes);
const outPath = path.join(outDir, 'icon.ico');
fs.writeFileSync(outPath, ico);
console.log('Generated icon:', outPath, ico.length, 'bytes');
