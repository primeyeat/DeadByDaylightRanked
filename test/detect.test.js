const test = require('node:test');
const assert = require('node:assert');
const D = require('../src/detect');

// Deterministic pseudo-random so the test image is the same every run.
function rng(seed) {
  return () => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 2 ** 32);
}

// A crude "skull": bright disc with two dark eyes, on a dark square.
function icon(size) {
  const px = new Uint8Array(size * size);
  const c = size / 2;
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const inHead = Math.hypot(x - c, y - c) < size * 0.42;
      const inEye = Math.hypot(x - c * 0.65, y - c * 0.85) < size * 0.1 || Math.hypot(x - c * 1.35, y - c * 0.85) < size * 0.1;
      px[y * size + x] = inHead && !inEye ? 230 : 25;
    }
  }
  return px;
}

function bgra(w, h, fill) {
  const buf = Buffer.alloc(w * h * 4);
  for (let i = 0; i < w * h; i++) {
    const v = fill(i);
    buf[i * 4] = buf[i * 4 + 1] = buf[i * 4 + 2] = v;
    buf[i * 4 + 3] = 255;
  }
  return buf;
}

function stamp(buf, w, px, size, x0, y0, dim = 1) {
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const i = ((y0 + y) * w + x0 + x) * 4;
      buf[i] = buf[i + 1] = buf[i + 2] = Math.round(px[y * size + x] * dim);
    }
  }
}

const SIZE = 40;
const W = 48;
const H = 520;

function strip(positions, dim) {
  const rand = rng(7);
  const buf = bgra(W, H, () => 40 + Math.floor(rand() * 120)); // busy game background
  for (const y of positions) stamp(buf, W, icon(SIZE), SIZE, 4, y, dim);
  return buf;
}

function count(buf, factor = 1) {
  const tpl = D.prepareTemplate(D.grayFromBGRA(bgra(SIZE, SIZE, (i) => icon(SIZE)[i]), SIZE, SIZE, factor));
  const { hits, best } = D.search(D.grayFromBGRA(buf, W, H, factor), tpl, 0.8);
  return { n: D.pickDistinct(hits, tpl.h * 0.8).length, best };
}

test('counts each icon once', () => {
  assert.equal(count(strip([])).n, 0);
  assert.equal(count(strip([300])).n, 1);
  assert.equal(count(strip([20, 150, 280, 410])).n, 4);
});

test('still matches when the icon is drawn dimmer', () => {
  assert.equal(count(strip([60, 330], 0.6)).n, 2);
});

test('works on shrunk images', () => {
  assert.equal(count(strip([20, 150, 280]), 2).n, 3);
});

test('noise alone scores far below the threshold', () => {
  assert.ok(count(strip([])).best < 0.4);
});

// --- Built-in icons: found anywhere, at an unknown size, over a busy scene ---
const ICONS = require('../src/icons.json');
const SCALES = [0.6, 0.66, 0.72, 0.79, 0.86, 0.94, 1.03, 1.12, 1.22];

// A fake slice of the screen: noisy scene with icons blended in using their transparency.
function scene(w, h, placed, { scale, sceneMax }) {
  const rand = rng(11);
  const data = new Float32Array(w * h);
  for (let i = 0; i < data.length; i++) data[i] = 10 + rand() * sceneMax;
  for (const p of placed) {
    const icon = ICONS.find((i) => i.kind === p.kind);
    const iw = Math.round(icon.w * scale);
    const ih = Math.round(icon.h * scale);
    const gray = D.resize({ data: Float32Array.from(icon.gray), w: icon.w, h: icon.h }, iw, ih);
    const alpha = D.resize({ data: Float32Array.from(icon.alpha), w: icon.w, h: icon.h }, iw, ih);
    for (let y = 0; y < ih; y++) {
      for (let x = 0; x < iw; x++) {
        const a = alpha.data[y * iw + x] / 255;
        const i = (p.y + y) * w + p.x + x;
        data[i] = a * gray.data[y * iw + x] + (1 - a) * data[i];
      }
    }
  }
  return { data, w, h };
}

test('built-in icons are found at an unknown size and told apart', () => {
  const placed = [{ kind: 'mori', x: 60, y: 40 }, { kind: 'sacrificed', x: 55, y: 190 }, { kind: 'sacrificed', x: 55, y: 350 }];
  const { hits } = D.findIcons(scene(210, 648, placed, { scale: 0.9, sceneMax: 70 }), ICONS, { scales: SCALES, coarse: 3, threshold: 0.75 });
  assert.deepEqual(hits.map((h) => h.kind).sort(), ['mori', 'sacrificed', 'sacrificed']);
  for (const h of hits) assert.ok(Math.abs(h.scale - 0.9) < 0.08, `scale ${h.scale}`);
});

test('built-in icons: an empty scene gives no kills', () => {
  const r = D.findIcons(scene(210, 648, [], { scale: 1, sceneMax: 200 }), ICONS, { scales: SCALES, coarse: 3, threshold: 0.75 });
  assert.equal(r.hits.length, 0);
});

test('built-in icons still match over a brighter scene', () => {
  const placed = [{ kind: 'mori', x: 60, y: 100 }, { kind: 'sacrificed', x: 55, y: 300 }];
  const r = D.findIcons(scene(210, 648, placed, { scale: 1.03, sceneMax: 130 }), ICONS, { scales: SCALES, coarse: 3, threshold: 0.75 });
  assert.equal(r.hits.length, 2);
});

test('a blank sample is rejected', () => {
  assert.equal(D.prepareTemplate(D.grayFromBGRA(bgra(20, 20, () => 90), 20, 20)), null);
});
