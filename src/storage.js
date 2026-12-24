const fs = require('node:fs');
const path = require('node:path');
const project = path.join(__dirname, '..', 'data');
const home =
  process.env.DBD_RANKED_DATA ||
  (process.env.APPDATA ? path.join(process.env.APPDATA, 'DBD Ranked Tracker', 'data') : project);
const backups = path.join(home, 'backups');
const statePath = path.join(home, 'state.json');

function atomic(file, data) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file + '.tmp', data, { flush: true });
  fs.renameSync(file + '.tmp', file);
}

// The installed build and the development shell share the same writable save.
// Never ship a player's saves with the executable or import them over a newer save.
function migrate() {
  if (process.env.DBD_RANKED_DATA || home === project || fs.existsSync(statePath)) return;
  let source = project;
  if (process.resourcesPath && !process.defaultApp) {
    const root = path.resolve(path.dirname(process.execPath), '../..');
    const manifest = path.join(root, 'package.json');
    if (!fs.existsSync(manifest) || JSON.parse(fs.readFileSync(manifest)).name !== 'dbd-ranked-tracker')
      return;
    source = path.join(root, 'data');
  }
  if (!fs.existsSync(path.join(source, 'state.json'))) return;
  for (const name of ['detector.json', 'overlay-window.json', 'state.json']) {
    const src = path.join(source, name);
    if (fs.existsSync(src) && !fs.existsSync(path.join(home, name)))
      atomic(path.join(home, name), fs.readFileSync(src));
  }
}

function backup() {
  if (!fs.existsSync(statePath)) return;
  const data = fs.readFileSync(statePath);
  const filename = 'progress-' + new Date().toISOString().replaceAll(':', '-') + '.json';
  atomic(path.join(backups, filename), data);
  const files = fs
    .readdirSync(backups)
    .filter((f) => /^progress-.*\.json$/.test(f))
    .sort();
  for (const f of files.slice(0, -50)) fs.unlinkSync(path.join(backups, f));
}

module.exports = { home, backups, statePath, atomic, migrate, backup };
