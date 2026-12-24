const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs'),
  path = require('node:path'),
  os = require('node:os');
const { TrialObserver, classify } = require('../src/trials');
const { summarize, report } = require('../src/stats');
function setup() {
  process.env.DBD_RANKED_DATA = fs.mkdtempSync(path.join(os.tmpdir(), 'trial-test-'));
  for (const name of ['server', 'storage']) delete require.cache[require.resolve('../src/' + name)];
  const server = require('../src/server');
  const { actions: a, view } = server;
  const observer = new TrialObserver(server);
  a.addKiller({ name: 'The Ghoul', tier: 3, pp: 92 });
  const read = (f, config = {}) =>
    observer.observe(view(), { kinds: [], ...f }, { autoMatch: true, autoProfile: true, ...config });
  const twice = (f, c) => {
    read(f, c);
    read(f, c);
  };
  return { a, view, read, twice, server, observer };
}
const kills = { kinds: ['mori', 'sacrificed', 'mori'] };
const end = { end: true };

test('stable kill count starts a trial, multiple results and hotkeys only score once', () => {
  const { a, view, read, twice, server } = setup();
  read(kills);
  assert.equal(view().liveKills, 0);
  read(kills);
  assert.equal(view().liveKills, 3);
  const old = view().trial.id;
  read(end);
  read({});
  assert.equal(view().active.history.length, 0);
  twice(end);
  assert.equal(view().last.change, 'promoted');
  assert.equal(view().last.automatic, true);
  assert.deepEqual(view().last.kinds, kills.kinds);
  assert.equal(view().liveKills, 0);
  assert.throws(() => a.finish(), /closed/);
  twice(end);
  assert.equal(view().active.history.length, 1);
  assert.equal(view().session.wins, 1);
  const dir = path.join(server.DATA_DIR, 'backups');
  assert.equal(JSON.parse(fs.readFileSync(path.join(dir, fs.readdirSync(dir)[0]))).liveKills, 3);
  a.begin();
  assert.throws(() => a.finish({ trialId: old }), /already changed/);
});
test('manual finish waits for old HUD to clear, new zero-kill match records a loss', () => {
  const { a, view, twice } = setup();
  twice(kills);
  a.finish();
  twice(kills);
  twice(end);
  assert.equal(view().active.history.length, 1);
  twice({});
  twice({ hud: true });
  assert.equal(view().trial.phase, 'live');
  twice(end);
  assert.equal(view().last.kills, 0);
  assert.equal(view().last.change, 'demoted');
  assert.equal(view().active.losses, 1);
});
test('corrections persist, undo restores for review, result cannot immediately redo itself', () => {
  const { a, view, twice } = setup();
  twice(kills);
  a.addKills(-1);
  twice(kills);
  assert.equal(view().liveKills, 2);
  twice(end);
  assert.equal(view().last.kills, 2);
  a.undo();
  twice(end);
  assert.equal(view().active.pp, 92);
  assert.equal(view().active.history.length, 0);
  assert.equal(view().liveKills, 2);
  a.setKills(4);
  a.finish();
  assert.equal(view().last.kills, 4);
});
test('resume count, disable auto-scoring and ignore late frames', () => {
  const { a, view, twice, observer } = setup();
  a.setKills(0);
  a.resume();
  twice(kills);
  assert.equal(view().liveKills, 3);
  twice(end, { autoMatch: false });
  assert.equal(view().active.history.length, 0);
  const pending = view();
  a.discard();
  assert.equal(observer.observe(pending, end, { autoMatch: true }), 'Match changed');
  assert.equal(view().liveKills, 0);
});
test('requires a unique saved killer and two readings, locks during the match', () => {
  const { a, view, twice, read } = setup();
  const ghoul = view().active.id;
  a.updateProfile({ id: ghoul, alias: 'Der Ghul' });
  const nurse = a.addKiller({ name: 'The Nurse', tier: 1 }).active.id;
  const label = (text) => ({ x: 40, y: 70, h: 28, text });
  const parse = (...lines) => classify(lines.map(label), 1600, 900, view().profiles);
  assert.equal(parse('The Nurse', 'The Ghoul').profile, null);
  assert.equal(parse('NurseFan').profile, null);
  assert.equal(parse('MERCILESS KILLER').end, true);
  const found = parse('DER GHUL', 'BEREIT');
  assert.equal(found.profile, ghoul);
  read(found);
  assert.equal(view().active.id, nurse);
  read(found);
  assert.equal(view().active.id, ghoul);
  a.begin();
  twice(parse('THE NURSE'));
  assert.equal(view().active.id, ghoul);
});
test('history ranges use local days and keep old games, rates, streaks and leader', () => {
  const now = +new Date(2026, 1, 16, 12);
  const rows = Array.from({ length: 28 }, (_, i) => ({
    ts: now - (27 - i) * 86400000,
    win: i % 4 !== 0,
    delta: i % 4 ? 10 : -7,
    kills: i % 4 ? 4 : 0,
  }));
  const profiles = [
    { name: 'One', id: 1, mode: 'killer', history: rows },
    { name: 'Two', id: 2, mode: 'killer', history: rows.slice(-3) },
  ];
  assert.equal(report(profiles, 1, 'day', now).games, 1);
  assert.equal(report(profiles, 1, 'week', now).games, 7);
  const all = report(profiles, 1, 'all', now);
  assert.equal(all.rows.length, 28);
  assert.equal(all.net, 161);
  assert.equal(all.avg, 3);
  assert.equal(all.four, 0.75);
  assert.equal(all.bestWin, 3);
  assert.equal(all.bestLoss, 1);
  assert.equal(all.run, 3);
  assert.equal(all.leader.name, 'Two');
  assert.equal(summarize([]).avg, null);
});

test('legacy pending counter needs review and cannot auto-score in the next trial', () => {
  const { server, a } = setup();
  a.finish({ kills: 4 });
  const file = path.join(server.DATA_DIR, 'state.json');
  const old = JSON.parse(fs.readFileSync(file));
  delete old.trial;
  old.liveKills = 1;
  fs.writeFileSync(file, JSON.stringify(old));
  delete require.cache[require.resolve('../src/server')];
  const migrated = require('../src/server');
  const observer = new TrialObserver(migrated);
  assert.equal(migrated.view().trial.recovered, true);
  for (const frame of [kills, kills, end, end])
    observer.observe(migrated.view(), { kinds: [], ...frame }, { autoMatch: true });
  assert.equal(migrated.view().liveKills, 1);
  assert.equal(migrated.view().active.history.length, 1);
  migrated.actions.discard();
  assert.equal(migrated.view().active.pp, old.last.ppAfter);
  assert.equal(migrated.view().liveKills, 0);
});
