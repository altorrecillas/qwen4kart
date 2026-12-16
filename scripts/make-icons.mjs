// Genera los iconos PNG de la PWA (sin dependencias externas)
import { deflateSync } from 'node:zlib';
import { writeFileSync, mkdirSync } from 'node:fs';

const T = [];
for (let n = 0; n < 256; n++) {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  T[n] = c >>> 0;
}
function crc32(buf) {
  let c = 0xffffffff;
  for (const b of buf) c = T[(c ^ b) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}
function chunk(type, data) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length);
  const t = Buffer.from(type);
  const body = Buffer.concat([t, data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(body));
  return Buffer.concat([len, body, crc]);
}
function png(size, draw) {
  const raw = Buffer.alloc(size * (size * 4 + 1));
  for (let y = 0; y < size; y++) {
    raw[y * (size * 4 + 1)] = 0; // filtro None
    for (let x = 0; x < size; x++) {
      const [r, g, b] = draw(x, y, size);
      const o = y * (size * 4 + 1) + 1 + x * 4;
      raw[o] = r; raw[o + 1] = g; raw[o + 2] = b; raw[o + 3] = 255;
    }
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(size, 0);
  ihdr.writeUInt32BE(size, 4);
  ihdr[8] = 8; ihdr[9] = 6; // RGBA 8 bits
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', ihdr),
    chunk('IDAT', deflateSync(raw, { level: 9 })),
    chunk('IEND', Buffer.alloc(0))
  ]);
}

// Icono: fondo oscuro, damero de banderín y borde naranja
function drawIcon(x, y, size) {
  const border = Math.round(size * 0.055);
  if (x < border || y < border || x >= size - border || y >= size - border) return [0xf5, 0x9e, 0x0b];
  const area = size * 0.68;
  const ox = (size - area) / 2, oy = (size - area) / 2;
  if (x >= ox && y >= oy && x < ox + area && y < oy + area) {
    const cell = area / 4;
    const cx = Math.floor((x - ox) / cell), cy = Math.floor((y - oy) / cell);
    return (cx + cy) % 2 ? [0xf8, 0xfa, 0xfc] : [0x1f, 0x29, 0x37];
  }
  return [0x0b, 0x10, 0x20];
}

// Maskable: contenido dentro de la zona segura (60%)
function drawMaskable(x, y, size) {
  const area = size * 0.56;
  const ox = (size - area) / 2, oy = (size - area) / 2;
  if (x >= ox && y >= oy && x < ox + area && y < oy + area) {
    const cell = area / 4;
    const cx = Math.floor((x - ox) / cell), cy = Math.floor((y - oy) / cell);
    return (cx + cy) % 2 ? [0xf8, 0xfa, 0xfc] : [0x1f, 0x29, 0x37];
  }
  return [0x0b, 0x10, 0x20];
}

mkdirSync('icons', { recursive: true });
writeFileSync('icons/icon-192.png', png(192, drawIcon));
writeFileSync('icons/icon-512.png', png(512, drawIcon));
writeFileSync('icons/maskable-512.png', png(512, drawMaskable));
console.log('Iconos generados en icons/');
