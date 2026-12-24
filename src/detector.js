// Automatic kill detection (desktop app only). Once a second it takes a
// picture of the primary screen and looks for the "dead survivor" icon the
// user sampled from their own game, in the column above and below where the
// sample was taken. It only ever looks at the screen - it never touches the game.

const { desktopCapturer, screen, nativeImage } = require('electron');
const fs = require('fs');
const path = require('path');
const D = require('./detect');

const Reader = require('./reader');
const { classify, TrialObserver } = require('./trials');
const { atomic } = require('./storage');
const INTERVAL_MS = 1000;
const TARGET_TEMPLATE_PX = 64; // larger samples are shrunk to about this size before matching
const REACH = 6; // search this many sample-heights above and below the sample
const SLACK = 4; // and this many pixels left/right

// Built-in Mori and sacrifice icons. Until one has been seen, the survivor
// list is searched for in this part of the screen (fractions of its size), at
// these icon sizes (1 = the size of the supplied icons on a 1080p screen).
const ICONS = require('./icons.json');
const HUD_AREA = { x: 0, y: 0.25, width: 0.11, height: 0.6 };
const ICON_SCALES = [0.6, 0.66, 0.72, 0.79, 0.86, 0.94, 1.03, 1.12, 1.22];
const LOCK_MARGIN = 10; // once found, search this many pixels either side of that column

module.exports = function createDetector(server, captureFixture) {
  const FILE = path.join(server.DATA_DIR, 'detector.json');
  // lock: where and how big the built-in icons turned out to be on this screen.
  let config = {
    enabled: true,
    builtin: true,
    threshold: 0.75,
    samples: [],
    lock: null,
    autoMatch: true,
    autoProfile: true,
    gameOnly: true,
  };
  try {
    config = { ...config, ...JSON.parse(fs.readFileSync(FILE, 'utf8')) };
  } catch {}

  let prepared = [];
  let snapshot = null;
  let snapshotAt = 0;
  let status = { seen: 0, best: 0, note: 'Starting' };
  const observer = new TrialObserver(server);
  const reader = new Reader();
  let revision = 0;
  let busy = false;

  function save() {
    atomic(FILE, JSON.stringify(config));
  }

  function prepare() {
    prepared = config.samples
      .map((s) => {
        const img = nativeImage.createFromBuffer(Buffer.from(s.png, 'base64'));
        const { width, height } = img.getSize();
        const factor = Math.max(
          1,
          Math.round(Math.max(width, height) / (s.type && s.type !== 'dead' ? 160 : TARGET_TEMPLATE_PX)),
        );
        const tpl = D.prepareTemplate(D.grayFromBGRA(img.toBitmap(), width, height, factor));
        return { ...s, factor, tpl };
      })
      .filter((s) => s.tpl);
  }
  prepare();

  async function capture() {
    if (captureFixture) return captureFixture();
    const display = screen.getPrimaryDisplay();
    const thumbnailSize = {
      width: Math.round(display.size.width * display.scaleFactor),
      height: Math.round(display.size.height * display.scaleFactor),
    };
    const sources = await desktopCapturer.getSources({ types: ['screen'], thumbnailSize });
    const source = sources.find((s) => s.display_id === String(display.id)) || sources[0];
    if (!source || source.thumbnail.isEmpty()) throw new Error('Could not capture the screen.');
    return source.thumbnail;
  }

  function findBuiltin(image) {
    const { width, height } = image.getSize();
    if (config.lock && (config.lock.w !== width || config.lock.h !== height)) config.lock = null;
    const lock = config.lock;
    const area = {
      x: Math.round(HUD_AREA.x * width),
      y: Math.round(HUD_AREA.y * height),
      width: Math.round(HUD_AREA.width * width),
      height: Math.round(HUD_AREA.height * height),
    };
    if (lock) {
      const half = (Math.max(...ICONS.map((i) => i.w)) * lock.scale) / 2 + LOCK_MARGIN;
      area.x = Math.max(0, Math.round(lock.x - half));
      area.width = Math.min(width - area.x, Math.round(half * 2));
    }
    const gray = D.grayFromBGRA(image.crop(area).toBitmap(), area.width, area.height);
    const found = D.findIcons(gray, ICONS, {
      scales: lock ? [lock.scale] : ICON_SCALES.map((s) => (s * height) / 1080),
      coarse: lock ? 2 : Math.max(2, Math.round(height / 360)),
      threshold: config.threshold,
    });
    const hits = found.hits.map((h) => ({ ...h, x: h.x + area.x, y: h.y + area.y }));
    if (!lock && hits.length) {
      const top = hits.reduce((a, b) => (b.score > a.score ? b : a));
      config.lock = { w: width, h: height, x: top.x, scale: top.scale };
      save();
    }
    return { hits, best: found.best };
  }

  function countDead(image, scanBuiltin) {
    const { width, height } = image.getSize();
    const hits = [];
    let best = 0;
    let wrongSize = 0;
    const marks = {};
    if (scanBuiltin) {
      const found = findBuiltin(image);
      hits.push(...found.hits);
      best = found.best;
    }
    for (const s of prepared) {
      if (s.screen.w !== width || s.screen.h !== height) {
        wrongSize += 1;
        continue;
      }
      if (s.type && s.type !== 'dead') {
        const area = { x: s.rect.x, y: s.rect.y, width: s.rect.w, height: s.rect.h };
        const patch = D.grayFromBGRA(image.crop(area).toBitmap(), area.width, area.height, s.factor);
        const hit = D.search(patch, s.tpl, config.threshold);
        if (hit.hits.length) marks[s.type] = s.type === 'profile' ? s.profileId : true;
        continue;
      }
      // Start the strip a whole number of shrunk pixels away from the sample,
      // so the sample's own position lines up exactly after shrinking.
      const back = (want, room) => Math.floor(Math.min(want, room) / s.factor) * s.factor;
      const top = s.rect.y - back(REACH * s.rect.h, s.rect.y);
      const bottom = Math.min(height, s.rect.y + s.rect.h + REACH * s.rect.h);
      const left = s.rect.x - back(Math.ceil(SLACK / s.factor) * s.factor, s.rect.x);
      const right = Math.min(width, s.rect.x + s.rect.w + SLACK);
      const strip = { x: left, y: top, width: right - left, height: bottom - top };
      const gray = D.grayFromBGRA(image.crop(strip).toBitmap(), strip.width, strip.height, s.factor);
      const found = D.search(gray, s.tpl, config.threshold);
      best = Math.max(best, found.best);
      // Hits are kept by their centre so own samples and built-in icons can be compared.
      for (const h of found.hits)
        hits.push({
          x: strip.x + h.x * s.factor + s.rect.w / 2,
          y: strip.y + h.y * s.factor + s.rect.h / 2,
          h: s.rect.h,
          score: h.score,
          kind: s.kind || 'unknown',
        });
    }
    // A hand-cropped icon can be smaller and offset from the matching built-in.
    // Merge overlapping readings before displaying the four survivor slots.
    const distinct = [];
    for (const hit of hits.sort((a, b) => b.score - a.score)) {
      const overlap = distinct.find(
        (other) =>
          Math.abs(other.y - hit.y) < Math.max(other.h, hit.h) * 0.5 &&
          Math.abs(other.x - hit.x) < Math.max(other.h, hit.h) * 0.7,
      );
      if (!overlap) distinct.push(hit);
      else if (overlap.kind === 'unknown') overlap.kind = hit.kind;
    }
    const kinds = distinct
      .slice(0, 4)
      .sort((a, b) => a.y - b.y)
      .map((h) => h.kind);
    return { seen: kinds.length, kinds, best, wrongSize, marks };
  }

  async function tick() {
    if (busy) return;
    busy = true;
    const rev = revision;
    try {
      const v = server.view();
      const pause = (note) => {
        observer.reset();
        status = { seen: 0, best: 0, note };
      };
      if (!config.enabled) return pause('Switched off');
      if (v.active.mode !== 'killer') return pause('Paused · select a killer');
      if (v.trial.review)
        return pause(
          v.trial.recovered
            ? 'Pending count from the previous version'
            : 'Review the result and finish manually',
        );
      if (config.gameOnly && !(await reader.gameFocused()))
        return pause('Waiting for Dead by Daylight to be in focus');
      const image = await capture();
      const result = countDead(image, config.builtin);
      let signals = {};
      let warning = '';
      if (config.autoMatch || (config.autoProfile && v.trial.phase !== 'live')) {
        try {
          const small = image.resize({ width: Math.min(1600, image.getSize().width), quality: 'good' });
          const { width, height } = small.getSize();
          const lines = await reader.lines(small.toPNG());
          signals = classify(lines, width, height, v.profiles);
        } catch (e) {
          warning = ' · OCR unavailable · ' + e.message;
        }
      }
      if (rev !== revision || (config.gameOnly && !(await reader.gameFocused())))
        return pause('Waiting for game');
      Object.assign(signals, result.marks);
      if (!v.profiles.some((p) => p.id === signals.profile && p.mode === 'killer')) signals.profile = null;
      if (signals.hud && result.marks.hud) signals.lobby = false;
      const note = observer.observe(v, { ...signals, kinds: result.kinds }, config);
      status = {
        seen: result.seen,
        best: Math.round(result.best * 100) / 100,
        note: note + warning + (result.wrongSize ? ' · Retake samples after resizing' : ''),
      };
    } catch (err) {
      observer.reset();
      status = { seen: 0, best: 0, note: err.message };
    } finally {
      busy = false;
    }
  }

  async function takeSnapshot(delayMs = 0) {
    if (delayMs) await new Promise((r) => setTimeout(r, Math.min(10000, delayMs)));
    snapshot = await capture();
    snapshotAt = Date.now();
    const at = snapshotAt;
    setTimeout(() => {
      if (at === snapshotAt) snapshot = null;
    }, 300000).unref();
    return getStatus();
  }

  function getStatus() {
    return {
      enabled: config.enabled,
      autoMatch: config.autoMatch,
      autoProfile: config.autoProfile,
      gameOnly: config.gameOnly,
      builtin: config.builtin,
      locked: Boolean(config.lock),
      threshold: config.threshold,
      samples: config.samples.map((s) => ({
        id: s.id,
        type: s.type || 'dead',
        kind: s.kind,
        profileId: s.profileId,
        png: `data:image/png;base64,${s.png}`,
      })),
      snapshot: snapshot ? { ...snapshot.getSize(), at: snapshotAt } : null,
      ...status,
    };
  }

  server.addRoute('GET', '/api/detector/status', (req, res) => {
    res.writeHead(200, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
    res.end(JSON.stringify(getStatus()));
  });
  server.addRoute('GET', '/api/detector/snapshot.png', (req, res) => {
    if (!snapshot) return void res.writeHead(404).end();
    res.writeHead(200, { 'Content-Type': 'image/png', 'Cache-Control': 'no-store' });
    res.end(snapshot.toPNG());
  });
  server.addRoute('POST', '/api/detector/snapshot', (b) => takeSnapshot(Number(b.delayMs) || 0));
  server.addRoute('POST', '/api/detector/config', (b) => {
    revision++;
    observer.reset();
    for (const key of ['autoMatch', 'autoProfile', 'gameOnly']) if (key in b) config[key] = Boolean(b[key]);
    if (b.enabled !== undefined) config.enabled = Boolean(b.enabled);
    if (b.builtin !== undefined) config.builtin = Boolean(b.builtin);
    if (b.forgetPosition) config.lock = null;
    if (b.threshold !== undefined) {
      const t = Number(b.threshold);
      if (!(t >= 0.5 && t <= 0.99)) server.fail('Match strictness must be between 0.5 and 0.99.');
      config.threshold = t;
    }
    save();
    return getStatus();
  });
  server.addRoute('POST', '/api/detector/sample', (b) => {
    if (!snapshot) server.fail('Take a snapshot first.');
    const size = snapshot.getSize();
    const rect = { x: Math.round(b.x), y: Math.round(b.y), w: Math.round(b.w), h: Math.round(b.h) };
    if (![rect.x, rect.y, rect.w, rect.h].every(Number.isFinite))
      server.fail('Draw a box on the snapshot first.');
    if (rect.w < 12 || rect.h < 12) server.fail('The box is too small - draw it around the whole icon.');
    if (rect.x < 0 || rect.y < 0 || rect.x + rect.w > size.width || rect.y + rect.h > size.height)
      server.fail('The box is outside the snapshot.');
    const crop = snapshot.crop({ x: rect.x, y: rect.y, width: rect.w, height: rect.h });
    const factor = Math.max(1, Math.round(Math.max(rect.w, rect.h) / TARGET_TEMPLATE_PX));
    if (!D.prepareTemplate(D.grayFromBGRA(crop.toBitmap(), rect.w, rect.h, factor)))
      server.fail('That area is blank - draw the box around the icon.');
    const type = b.type || 'dead';
    const kind = ['mori', 'sacrificed'].includes(b.kind) ? b.kind : 'unknown';
    if (!['dead', 'profile', 'hud', 'end'].includes(type)) server.fail('Unknown sample type');
    const profileId = type === 'profile' ? server.view().active.id : null;
    if (profileId === 'solo') server.fail('Select a killer profile first');
    if (rect.w * rect.h > 500000) server.fail('Select just the icon or short label.');
    config.samples.push({
      id: `s${Date.now().toString(36)}`,
      type,
      kind,
      profileId,
      rect,
      screen: { w: size.width, h: size.height },
      png: crop.toPNG().toString('base64'),
    });
    save();
    prepare();
    return getStatus();
  });
  server.addRoute('POST', '/api/detector/sample/delete', (b) => {
    config.samples = config.samples.filter((s) => s.id !== b.id);
    save();
    prepare();
    return getStatus();
  });

  const timer = captureFixture ? null : setInterval(tick, INTERVAL_MS);
  return {
    takeSnapshot,
    tick,
    getStatus,
    close() {
      clearInterval(timer);
      revision++;
      reader.close();
    },
  };
};
