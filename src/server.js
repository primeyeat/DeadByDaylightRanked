// Local tracker: keeps the state, applies the rank maths and serves the
// overlay + control panel on http://127.0.0.1:4573.

const http = require('http');
const fs = require('fs');
const path = require('path');
const R = require('./ranks');
const storage = require('./storage');
const { report, summarize } = require('./stats');
const { randomUUID } = require('node:crypto');
const sessionStart = Date.now();
storage.migrate();

const PORT = Number(process.env.DBD_RANKED_PORT) || 4573;
const DATA_DIR = storage.home;
const STATE_FILE = storage.statePath;
const PUBLIC_DIR = path.join(__dirname, '..', 'public');

function freshState() {
  return {
    activeId: 'solo',
    liveKills: 0,
    last: null,
    profiles: [{ id: 'solo', name: 'Survivor (Solo)', mode: 'solo', pp: 0, wins: 0, losses: 0, history: [] }],
  };
}

function loadState() {
  if (!fs.existsSync(STATE_FILE)) return freshState();
  try {
    return JSON.parse(fs.readFileSync(STATE_FILE, 'utf8'));
  } catch (err) {
    // Never overwrite a save we could not read: set it aside and start fresh.
    const backup = STATE_FILE.replace(/\.json$/, `.unreadable-${Date.now()}.json`);
    fs.renameSync(STATE_FILE, backup);
    console.error(`Could not read ${STATE_FILE} (${err.message}). Moved it to ${backup}.`);
    return freshState();
  }
}

function newTrial(phase = 'waiting') {
  return {
    id: randomUUID(),
    phase,
    started: phase === 'live' ? Date.now() : null,
    override: false,
    kinds: [],
  };
}
let state = loadState();
if (!state.trial) {
  state.trial = newTrial(state.liveKills ? 'live' : 'waiting');
  // Pre-v2 saves had a counter but no observable match boundary.
  if (state.liveKills) Object.assign(state.trial, { review: true, override: true, recovered: true });
}
state.overlay ??= { scale: 1, opacity: 0.94 };
let saved = JSON.stringify(state);
let onOverlay = () => {};
if (fs.existsSync(STATE_FILE)) storage.backup();
const clients = new Set();

function save(backup) {
  try {
    if (backup) storage.backup();
    const data = JSON.stringify(state);
    storage.atomic(STATE_FILE, data);
    saved = data;
  } catch (e) {
    state = JSON.parse(saved);
    throw e;
  }
}

function activeProfile() {
  return state.profiles.find((p) => p.id === state.activeId) || state.profiles[0];
}

function summary(p) {
  return {
    id: p.id,
    name: p.name,
    alias: p.alias || '',
    mode: p.mode,
    tier: p.tier ?? null,
    pp: p.pp,
    wins: p.wins,
    losses: p.losses,
    rank: R.rankInfo(p.pp),
  };
}

function view() {
  const p = activeProfile();
  const out = {
    active: { ...summary(p), history: p.history.slice(-20).reverse() },
    liveKills: state.liveKills,
    trial: state.trial,
    overlay: state.overlay,
    session: summarize(p.history.filter((m) => m.ts >= sessionStart)),
    last: state.last,
    profiles: state.profiles.map(summary),
    tiers: R.TIERS,
  };
  if (p.mode === 'killer') {
    out.ranges = R.killerRanges(p.tier, p.pp).map(R.formatRange);
  } else {
    const r = R.soloRanges(p.pp);
    out.ranges = {
      escape: R.formatRange(r.escape),
      death: R.formatRange(r.death),
      soloDeath: `−${r.death.min}`,
    };
  }
  return out;
}

function commit(backup = false) {
  save(backup);
  const payload = `data: ${JSON.stringify(view())}\n\n`;
  for (const res of clients) res.write(payload);
  return view();
}

function fail(message) {
  const err = new Error(message);
  err.status = 400;
  throw err;
}

function resetTrial(phase) {
  state.liveKills = 0;
  state.trial = newTrial(phase);
}
function checkTrial(id) {
  if (id && id !== state.trial.id) fail('That trial has already changed.');
}
const actions = {
  begin() {
    if (activeProfile().mode !== 'killer') fail('Select a killer first.');
    if (state.trial.phase === 'live') return view();
    resetTrial('live');
    return commit();
  },
  discard() {
    resetTrial('finished');
    state.trial.discarded = true;
    return commit();
  },
  resume() {
    state.trial.override = false;
    state.trial.review = false;
    state.trial.recovered = false;
    return commit();
  },
  detected(id, kinds) {
    checkTrial(id);
    if (
      state.trial.phase !== 'live' ||
      state.trial.override ||
      kinds.length < state.liveKills ||
      kinds.length > 4
    )
      return;
    if (state.liveKills === kinds.length && state.trial.kinds.join() === kinds.join()) return;
    state.liveKills = kinds.length;
    state.trial.kinds = kinds;
    return commit();
  },
  appearance({ scale, opacity }) {
    if (!(scale >= 0.65 && scale <= 1.6 && opacity >= 0.25 && opacity <= 1))
      fail('Invalid overlay settings.');
    state.overlay = { scale: Number(scale), opacity: Number(opacity) };
    const v = commit();
    onOverlay(v.overlay);
    return v;
  },
  addKills(delta) {
    if (activeProfile().mode !== 'killer') return view();
    if (delta < 0 && !state.liveKills) return view();
    return actions.setKills(Math.max(0, Math.min(4, state.liveKills + delta)));
  },
  setKills(kills) {
    if (activeProfile().mode !== 'killer') fail('Select a killer first.');
    if (!Number.isInteger(kills) || kills < 0 || kills > 4) fail('Kills must be a whole number from 0 to 4.');
    if (state.trial.phase !== 'live') resetTrial('live');
    state.trial.override = true;
    state.trial.kinds = Array.from({ length: kills }, (_, i) => state.trial.kinds[i] || 'manual');
    state.liveKills = kills;
    return commit();
  },
  // Killer: finish({ kills }) or finish() to use the live count.
  // Solo:   finish({ outcome: 'escape' | 'death' | 'solo_death' }).
  finish(arg = {}, automatic = false) {
    const p = activeProfile();
    checkTrial(arg.trialId);
    let delta;
    let result;
    if (p.mode === 'killer') {
      if (state.trial.phase === 'finished') fail('Match already closed. Start a new match first.');
      if (automatic && state.trial.phase !== 'live') fail('No live match.');
      const kills = arg.kills ?? state.liveKills;
      if (!Number.isInteger(kills) || kills < 0 || kills > 4)
        fail('Kills must be a whole number from 0 to 4.');
      delta = R.roll(R.killerRange(p.tier, p.pp, kills));
      result = {
        kills,
        kinds: state.trial.kinds.slice(0, kills),
        automatic,
        corrected: state.trial.override,
      };
    } else {
      const r = R.soloRanges(p.pp);
      if (arg.outcome === 'escape') delta = R.roll(r.escape);
      else if (arg.outcome === 'death') delta = R.roll(r.death);
      else if (arg.outcome === 'solo_death') delta = -r.death.min;
      else fail('Outcome must be escape, death or solo_death.');
      result = { outcome: arg.outcome };
    }
    const ppBefore = p.pp;
    p.pp = Math.max(0, ppBefore + delta);
    const win = delta > 0;
    if (win) p.wins += 1;
    else p.losses += 1;
    const step = R.ladderStep(p.pp) - R.ladderStep(ppBefore);
    const entry = { ts: Date.now(), ...result, delta: p.pp - ppBefore, ppBefore, ppAfter: p.pp, win };
    p.history.push(entry);
    state.last = {
      ...entry,
      profileId: p.id,
      name: p.name,
      before: R.rankInfo(ppBefore),
      after: R.rankInfo(p.pp),
      change: step > 0 ? 'promoted' : step < 0 ? 'demoted' : null,
    };
    resetTrial(p.mode === 'killer' ? 'finished' : 'waiting');
    return commit(true);
  },
  undo() {
    const p = activeProfile();
    const entry = p.history.pop();
    if (!entry) fail('Nothing to undo for this profile.');
    p.pp = entry.ppBefore;
    if (entry.win) p.wins -= 1;
    else p.losses -= 1;
    state.last = null;
    if (p.mode === 'killer' && state.trial.phase !== 'live') {
      resetTrial('live');
      state.trial.override = true;
      state.liveKills = entry.kills;
      state.trial.kinds = entry.kinds || [];
      state.trial.review = true;
    }
    return commit(true);
  },
  select(id) {
    if (!state.profiles.some((p) => p.id === id)) fail('Unknown profile.');
    if (id === state.activeId) return view();
    state.activeId = id;
    resetTrial();
    return commit();
  },
  addKiller({ name, tier, pp = 0 }) {
    name = String(name || '')
      .trim()
      .slice(0, 40);
    tier = Number(tier);
    pp = Math.floor(Number(pp));
    if (!name) fail('Give the killer a name.');
    if (state.profiles.some((p) => p.name.toLowerCase() === name.toLowerCase()))
      fail('This profile already exists.');
    if (!R.TIERS.includes(tier)) fail('Tier must be 1-9.');
    if (!Number.isFinite(pp) || pp < 0) fail('PP must be 0 or more.');
    const id = randomUUID();
    state.profiles.push({ id, name, mode: 'killer', tier, pp, wins: 0, losses: 0, history: [] });
    state.activeId = id;
    resetTrial();
    return commit();
  },
  updateProfile({ id, tier, pp, alias }) {
    const p = state.profiles.find((x) => x.id === id);
    if (!p) fail('Unknown profile.');
    if (tier !== undefined && p.mode === 'killer') {
      tier = Number(tier);
      if (!R.TIERS.includes(tier)) fail('Tier must be 1-9.');
    }
    if (pp !== undefined) {
      pp = Math.floor(Number(pp));
      if (!Number.isFinite(pp) || pp < 0) fail('PP must be 0 or more.');
      p.pp = pp;
    }
    if (tier !== undefined && p.mode === 'killer') p.tier = tier;
    if (alias !== undefined) p.alias = String(alias).trim().slice(0, 60);
    return commit(true);
  },
  deleteProfile(id) {
    if (id === 'solo') fail('The survivor profile cannot be deleted.');
    const i = state.profiles.findIndex((p) => p.id === id);
    if (i < 0) fail('Unknown profile.');
    state.profiles.splice(i, 1);
    if (state.activeId === id) {
      state.activeId = state.profiles[0].id;
      resetTrial();
    }
    if (state.last?.profileId === id) state.last = null;
    return commit(true);
  },
};

const routes = {
  '/api/begin': () => actions.begin(),
  '/api/discard': () => actions.discard(),
  '/api/resume': () => actions.resume(),
  '/api/appearance': (b) => actions.appearance(b),
  '/api/kills': (b) =>
    b.set !== undefined ? actions.setKills(b.set) : actions.addKills(Number(b.delta) || 0),
  '/api/finish': (b) => actions.finish(b),
  '/api/undo': () => actions.undo(),
  '/api/select': (b) => actions.select(b.id),
  '/api/profile/add': (b) => actions.addKiller(b),
  '/api/profile/update': (b) => actions.updateProfile(b),
  '/api/profile/delete': (b) => actions.deleteProfile(b.id),
};

const pages = { '/': 'control.html', '/overlay': 'overlay.html' };
const assets = { '/mori.png': 'mori.png', '/sacrificed.png': 'sacrificed.png' };

// Extra endpoints added by the desktop app (screen detection).
// POST handlers take the JSON body and return JSON; GET handlers write the response themselves.
const getRoutes = {};
function addRoute(method, pathname, handler) {
  (method === 'GET' ? getRoutes : routes)[pathname] = handler;
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    let raw = '';
    req.on('data', (c) => {
      raw += c;
      if (raw.length > 1e5) reject(Object.assign(new Error('Body too large'), { status: 413 }));
    });
    req.on('end', () => {
      if (!raw) return resolve({});
      try {
        resolve(JSON.parse(raw));
      } catch {
        reject(Object.assign(new Error('Body must be JSON'), { status: 400 }));
      }
    });
    req.on('error', reject);
  });
}

async function handle(req, res) {
  const url = new URL(req.url, 'http://localhost');
  const json = (status, body) => {
    res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
    res.end(JSON.stringify(body));
  };
  try {
    const host = req.headers.host;
    if (
      !['localhost:' + PORT, '127.0.0.1:' + PORT].includes(host) ||
      (req.headers.origin && req.headers.origin !== 'http://' + host)
    )
      return json(403, { error: 'Local requests only' });
    if (req.method === 'GET' && Object.hasOwn(assets, url.pathname)) {
      res.writeHead(200, { 'Content-Type': 'image/png' });
      return res.end(fs.readFileSync(path.join(PUBLIC_DIR, '../assets/icons', assets[url.pathname])));
    }
    if (req.method === 'GET' && url.pathname === '/api/stats') {
      return json(
        200,
        report(state.profiles, url.searchParams.get('id') || state.activeId, url.searchParams.get('range')),
      );
    }
    if (req.method === 'GET' && Object.hasOwn(pages, url.pathname)) {
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' });
      return res.end(fs.readFileSync(path.join(PUBLIC_DIR, pages[url.pathname])));
    }
    if (req.method === 'GET' && url.pathname === '/api/state') return json(200, view());
    if (req.method === 'GET' && url.pathname === '/api/events') {
      res.writeHead(200, {
        'Content-Type': 'text/event-stream',
        'Cache-Control': 'no-store',
        Connection: 'keep-alive',
      });
      res.write(`data: ${JSON.stringify(view())}\n\n`);
      clients.add(res);
      req.on('close', () => clients.delete(res));
      return;
    }
    if (req.method === 'GET' && Object.hasOwn(getRoutes, url.pathname))
      return await getRoutes[url.pathname](req, res);
    if (req.method === 'POST' && Object.hasOwn(routes, url.pathname))
      return json(200, await routes[url.pathname](await readBody(req)));
    json(404, { error: 'Not found' });
  } catch (err) {
    if (!err.status) console.error(err);
    json(err.status || 500, { error: err.message });
  }
}

function start() {
  return new Promise((resolve, reject) => {
    const server = http.createServer(handle);
    server.on('error', reject);
    // Loopback only: nothing outside this PC can reach the tracker.
    server.listen(PORT, '127.0.0.1', () => resolve({ server, port: PORT, url: `http://127.0.0.1:${PORT}` }));
  });
}

module.exports = {
  start,
  actions,
  view,
  addRoute,
  fail,
  DATA_DIR,
  onAppearance(fn) {
    onOverlay = fn;
  },
};
module.exports.backup = () => {
  save(false);
  storage.backup();
};

if (require.main === module) {
  start().then(
    ({ url }) =>
      console.log(`DBD Ranked tracker running.\n  Control panel: ${url}/\n  Overlay:       ${url}/overlay`),
    (err) => {
      console.error(
        err.code === 'EADDRINUSE' ? `Port ${PORT} is already in use - is the tracker already running?` : err,
      );
      process.exit(1);
    },
  );
}
