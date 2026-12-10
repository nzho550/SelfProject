// Generates the PWA PNG icons with no image dependencies (tiny PNG encoder).
// Run: npm run icons
import { deflateSync } from "node:zlib";
import { writeFileSync, mkdirSync } from "node:fs";

const BG = [74, 122, 104];   // sage
const FG = [246, 244, 239];  // cream
const ACC = [232, 176, 120]; // warm apricot

function crc32(buf) {
  let c, crc = 0xffffffff;
  for (let n = 0; n < buf.length; n++) {
    c = (crc ^ buf[n]) & 0xff;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    crc = (crc >>> 8) ^ c;
  }
  return (crc ^ 0xffffffff) >>> 0;
}
function chunk(type, data) {
  const len = Buffer.alloc(4); len.writeUInt32BE(data.length);
  const td = Buffer.concat([Buffer.from(type), data]);
  const crc = Buffer.alloc(4); crc.writeUInt32BE(crc32(td));
  return Buffer.concat([len, td, crc]);
}
function png(size, pixel) {
  const raw = Buffer.alloc((size * 3 + 1) * size);
  for (let y = 0; y < size; y++) {
    raw[y * (size * 3 + 1)] = 0;
    for (let x = 0; x < size; x++) {
      const [r, g, b] = pixel(x, y);
      const o = y * (size * 3 + 1) + 1 + x * 3;
      raw[o] = r; raw[o + 1] = g; raw[o + 2] = b;
    }
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(size, 0); ihdr.writeUInt32BE(size, 4);
  ihdr[8] = 8; ihdr[9] = 2; ihdr[10] = 0; ihdr[11] = 0; ihdr[12] = 0;
  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    chunk("IHDR", ihdr), chunk("IDAT", deflateSync(raw)), chunk("IEND", Buffer.alloc(0)),
  ]);
}
function shade(u, v) {
  // u,v in [0,1]. Ring = tape around a waist; small apricot marker = measurement point.
  const dx = u - 0.5, dy = v - 0.5;
  const d = Math.sqrt(dx * dx + dy * dy);
  if (Math.abs(d - 0.24) < 0.045) return FG;
  const mx = u - 0.5, my = v - 0.74;
  if (Math.sqrt(mx * mx + my * my) < 0.055) return ACC;
  return BG;
}
function render(size) {
  const ss = 4;
  return png(size, (x, y) => {
    let r = 0, g = 0, b = 0;
    for (let i = 0; i < ss; i++) for (let j = 0; j < ss; j++) {
      const c = shade((x + (i + 0.5) / ss) / size, (y + (j + 0.5) / ss) / size);
      r += c[0]; g += c[1]; b += c[2];
    }
    const n = ss * ss;
    return [Math.round(r / n), Math.round(g / n), Math.round(b / n)];
  });
}
mkdirSync("public", { recursive: true });
writeFileSync("public/icon-192.png", render(192));
writeFileSync("public/icon-512.png", render(512));
writeFileSync("public/apple-touch-icon.png", render(180));
console.log("icons written to public/");
