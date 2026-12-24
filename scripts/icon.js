// Generate multi-size Windows icon bitmaps from the in-app badge.
const fs = require('node:fs');
const path = require('node:path');
const outer = [
  [22, 1],
  [43, 14],
  [35, 33],
  [22, 47],
  [9, 33],
  [1, 14],
  [12, 21],
  [22, 34],
  [32, 21],
  [22, 12],
  [13, 18],
  [7, 12],
];
const center = [
  [22, 16],
  [28, 22],
  [22, 29],
  [16, 22],
];
function contains(points, x, y) {
  let yes = false;
  for (let i = 0, j = points.length - 1; i < points.length; j = i++) {
    const [a, b] = points[i],
      [c, d] = points[j];
    if (b > y !== d > y && x < ((c - a) * (y - b)) / (d - b) + a) yes = !yes;
  }
  return yes;
}
const sizes = [16, 24, 32, 48, 64, 128];
const header = Buffer.alloc(6 + 16 * sizes.length);
header.writeUInt16LE(1, 2);
header.writeUInt16LE(sizes.length, 4);
let offset = header.length;
const images = sizes.map((s, i) => {
  const data = Buffer.alloc(40 + s * s * 4 + Math.ceil(s / 32) * 4 * s);
  const pos = 6 + 16 * i;
  header[pos] = s;
  header[pos + 1] = s;
  header.writeUInt16LE(1, pos + 4);
  header.writeUInt16LE(32, pos + 6);
  header.writeUInt32LE(data.length, pos + 8);
  header.writeUInt32LE(offset, pos + 12);
  offset += data.length;
  data.writeUInt32LE(40, 0);
  data.writeUInt32LE(s, 4);
  data.writeUInt32LE(s * 2, 8);
  data.writeUInt16LE(1, 12);
  data.writeUInt16LE(32, 14);
  for (let y = 0; y < s; y++)
    for (let x = 0; x < s; x++) {
      let count = 0,
        light = false;
      for (let n = 0; n < 16; n++) {
        const px = ((x + ((n % 4) + 0.5) / 4) * 48) / s - 2,
          py = ((y + (Math.floor(n / 4) + 0.5) / 4) * 48) / s;
        if (contains(center, px, py)) {
          count++;
          light = true;
        } else if (contains(outer, px, py)) count++;
      }
      const p = 40 + ((s - 1 - y) * s + x) * 4;
      data[p] = light ? 165 : 94;
      data[p + 1] = light ? 181 : 83;
      data[p + 2] = 255;
      data[p + 3] = Math.round((count * 255) / 16);
      if (!count) data[40 + s * s * 4 + (s - y - 1) * Math.ceil(s / 32) * 4 + (x >> 3)] |= 128 >> (x % 8);
    }
  return data;
});
fs.writeFileSync(path.join(__dirname, '../assets/tracker.ico'), Buffer.concat([header, ...images]));
