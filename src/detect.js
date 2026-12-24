// Template matching for the "dead survivor" HUD icon. Pure maths, no Electron:
// grayscale images are compared with normalised cross-correlation, which
// ignores overall brightness and scores 1.0 for an identical patch.

// BGRA bitmap -> grayscale, shrunk by an integer factor (box average).
function grayFromBGRA(buf, width, height, factor = 1) {
  const w = Math.floor(width / factor);
  const h = Math.floor(height / factor);
  const data = new Float32Array(w * h);
  const area = factor * factor;
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      let sum = 0;
      for (let dy = 0; dy < factor; dy++) {
        let i = ((y * factor + dy) * width + x * factor) * 4;
        for (let dx = 0; dx < factor; dx++, i += 4) sum += 0.114 * buf[i] + 0.587 * buf[i + 1] + 0.299 * buf[i + 2];
      }
      data[y * w + x] = sum / area;
    }
  }
  return { data, w, h };
}

const MIN_STD = 5; // below this a patch is treated as blank

// Returns null when the sample has too little contrast to be recognisable.
function prepareTemplate(gray) {
  const n = gray.data.length;
  let mean = 0;
  for (let i = 0; i < n; i++) mean += gray.data[i];
  mean /= n;
  const centered = new Float32Array(n);
  let energy = 0;
  for (let i = 0; i < n; i++) {
    centered[i] = gray.data[i] - mean;
    energy += centered[i] * centered[i];
  }
  if (energy / n < MIN_STD * MIN_STD) return null;
  return { centered, norm: Math.sqrt(energy), w: gray.w, h: gray.h };
}

// Slides the template over the image. Returns every position scoring at
// least `threshold`, plus the best score seen anywhere.
// `bounds` ({ x0, y0, x1, y1 }, inclusive) limits the positions that are tried.
function search(image, tpl, threshold, bounds) {
  const hits = [];
  let best = 0;
  const n = tpl.w * tpl.h;
  const minEnergy = n * MIN_STD * MIN_STD;
  const x0 = Math.max(0, bounds ? bounds.x0 : 0);
  const y0 = Math.max(0, bounds ? bounds.y0 : 0);
  const x1 = Math.min(image.w - tpl.w, bounds ? bounds.x1 : Infinity);
  const y1 = Math.min(image.h - tpl.h, bounds ? bounds.y1 : Infinity);
  for (let y = y0; y <= y1; y++) {
    for (let x = x0; x <= x1; x++) {
      let sum = 0;
      let sumSq = 0;
      let cross = 0;
      for (let ty = 0; ty < tpl.h; ty++) {
        let i = (y + ty) * image.w + x;
        let t = ty * tpl.w;
        for (let tx = 0; tx < tpl.w; tx++, i++, t++) {
          const v = image.data[i];
          sum += v;
          sumSq += v * v;
          cross += v * tpl.centered[t];
        }
      }
      const energy = sumSq - (sum * sum) / n;
      if (energy < minEnergy) continue;
      const score = cross / (tpl.norm * Math.sqrt(energy));
      if (score > best) best = score;
      if (score >= threshold) hits.push({ x, y, score });
    }
  }
  return { hits, best };
}

// Neighbouring positions all score high around one icon; keep one per icon.
function pickDistinct(hits, minDistance) {
  const kept = [];
  for (const hit of [...hits].sort((a, b) => b.score - a.score)) {
    if (kept.every((k) => Math.abs(k.y - hit.y) >= minDistance || Math.abs(k.x - hit.x) >= minDistance)) kept.push(hit);
  }
  return kept;
}

// Resize a grayscale image to any size. Shrinking averages the pixels each
// new pixel covers; enlarging repeats pixels.
function resize(src, w, h) {
  const data = new Float32Array(w * h);
  const rx = src.w / w;
  const ry = src.h / h;
  for (let y = 0; y < h; y++) {
    const ya = y * ry;
    const yb = Math.min(src.h, (y + 1) * ry);
    for (let x = 0; x < w; x++) {
      const xa = x * rx;
      const xb = Math.min(src.w, (x + 1) * rx);
      let sum = 0;
      let weight = 0;
      for (let sy = Math.floor(ya); sy < yb; sy++) {
        const wy = Math.min(sy + 1, yb) - Math.max(sy, ya);
        for (let sx = Math.floor(xa); sx < xb; sx++) {
          const wgt = wy * (Math.min(sx + 1, xb) - Math.max(sx, xa));
          sum += src.data[sy * src.w + sx] * wgt;
          weight += wgt;
        }
      }
      data[y * w + x] = sum / weight;
    }
  }
  return { data, w, h };
}

// The game draws its icons light on top of the (mostly dark) match. Flatten a
// transparent icon onto a dark backdrop so it can be compared with the screen.
const BACKDROP = 25;
function iconOverDark(icon) {
  const data = new Float32Array(icon.w * icon.h);
  for (let i = 0; i < data.length; i++) data[i] = (icon.alpha[i] * icon.gray[i] + (255 - icon.alpha[i]) * BACKDROP) / 255;
  return { data, w: icon.w, h: icon.h };
}

const templateCache = new WeakMap();
function iconTemplate(icon, w, h) {
  let cache = templateCache.get(icon);
  if (!cache) templateCache.set(icon, (cache = { flat: iconOverDark(icon), sized: new Map() }));
  const key = `${w}x${h}`;
  if (!cache.sized.has(key)) cache.sized.set(key, prepareTemplate(resize(cache.flat, w, h)));
  return cache.sized.get(key);
}

const MAX_CANDIDATES = 30;

// Finds known icons anywhere in `full`, at any of the given sizes.
// A quick pass on a shrunk copy proposes places; each is then checked at full
// resolution. Hits are returned by their centre: { x, y, h, score, scale, kind }.
function findIcons(full, icons, { scales, coarse, threshold }) {
  const small = coarse > 1 ? resize(full, Math.floor(full.w / coarse), Math.floor(full.h / coarse)) : full;
  let candidates = [];
  let coarseBest = 0;
  for (const icon of icons) {
    for (const scale of scales) {
      const w = Math.round((icon.w * scale) / coarse);
      const h = Math.round((icon.h * scale) / coarse);
      if (w < 6 || h < 6 || w > small.w || h > small.h) continue;
      const tpl = iconTemplate(icon, w, h);
      if (!tpl) continue;
      const found = search(small, tpl, threshold - 0.15);
      coarseBest = Math.max(coarseBest, found.best);
      for (const hit of pickDistinct(found.hits, h * 0.6)) candidates.push({ icon, scale, x: hit.x * coarse, y: hit.y * coarse, score: hit.score });
    }
  }
  candidates = candidates.sort((a, b) => b.score - a.score).slice(0, MAX_CANDIDATES);

  const hits = [];
  let best = 0;
  for (const c of candidates) {
    const w = Math.round(c.icon.w * c.scale);
    const h = Math.round(c.icon.h * c.scale);
    const tpl = iconTemplate(c.icon, w, h);
    if (!tpl) continue;
    const reach = coarse + 1;
    const found = search(full, tpl, threshold, { x0: c.x - reach, y0: c.y - reach, x1: c.x + reach, y1: c.y + reach });
    best = Math.max(best, found.best);
    const top = found.hits.sort((a, b) => b.score - a.score)[0];
    if (top) hits.push({ x: top.x + w / 2, y: top.y + h / 2, h, score: top.score, scale: c.scale, kind: c.icon.kind });
  }
  const minHeight = hits.length ? Math.min(...hits.map((h) => h.h)) : 0;
  return { hits: pickDistinct(hits, minHeight * 0.6), best: candidates.length ? best : coarseBest };
}

module.exports = { grayFromBGRA, prepareTemplate, search, pickDistinct, resize, iconOverDark, findIcons };
