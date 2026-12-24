// Desktop shell: an always-on-top, click-through overlay window plus a
// control panel window and global hotkeys. All logic lives in src/server.js.

const { app, BrowserWindow, globalShortcut, screen, dialog, Tray, Menu, shell } = require('electron');
const fs = require('fs');
const path = require('path');
// An isolated startup check for the packaged app. Never register shortcuts,
// change login items or take desktop pictures during this check.
const checking = process.argv.includes('--check-install');
if (checking) {
  const tmp = fs.mkdtempSync(path.join(app.getPath('temp'), 'tracker-check-'));
  app.setPath('userData', tmp);
  process.env.APPDATA = tmp;
  delete process.env.DBD_RANKED_DATA;
  process.env.DBD_RANKED_PORT = '18475';
}
const storage = require('./src/storage');
const server = require('./src/server');
const createDetector = require('./src/detector');

const { start, actions } = server;

const BOUNDS_FILE = path.join(storage.home, 'overlay-window.json');
const icon = path.join(__dirname, 'assets/tracker.ico');
const overlaySize = (scale) => ({ width: Math.ceil(368 * scale), height: Math.ceil(235 * scale) });
let tray;
function showPanel() {
  if (control && !control.isDestroyed()) {
    control.restore();
    control.show();
    control.focus();
  }
}

let overlay;
let control;
let moveMode = false;
let detector;

function savedPosition(size) {
  try {
    const { x, y } = JSON.parse(fs.readFileSync(BOUNDS_FILE, 'utf8'));
    // Ignore a saved spot that is no longer on any connected screen.
    const onScreen = screen
      .getAllDisplays()
      .some(
        (d) =>
          x >= d.bounds.x &&
          x + size.width <= d.bounds.x + d.bounds.width &&
          y >= d.bounds.y &&
          y + size.height <= d.bounds.y + d.bounds.height,
      );
    if (onScreen) return { x, y };
  } catch {}
  return topRight(size);
}
function topRight(size) {
  const area = screen.getPrimaryDisplay().workArea;
  return { x: area.x + area.width - size.width - 16, y: area.y + 16 };
}

function setMoveMode(on) {
  moveMode = on;
  if (on) overlay.showInactive();
  overlay.setIgnoreMouseEvents(!on);
  overlay.webContents.executeJavaScript(`document.body.classList.toggle('move', ${on})`);
  if (!on) {
    const [x, y] = overlay.getPosition();
    fs.mkdirSync(path.dirname(BOUNDS_FILE), { recursive: true });
    fs.writeFileSync(BOUNDS_FILE, JSON.stringify({ x, y }));
  }
}

// Hotkey actions can throw (e.g. undo with no matches); that is not an error worth a crash.
const safe = (fn) => () => {
  try {
    fn();
  } catch (err) {
    if (!err.status) console.error(err);
  }
};

const HOTKEYS = {
  'Control+Shift+Up': () => actions.addKills(1),
  'Control+Shift+Down': () => actions.addKills(-1),
  'Control+Shift+Enter': () => actions.finish(),
  'Control+Shift+Backspace': () => actions.undo(),
  'Control+Shift+H': () => (overlay.isVisible() ? overlay.hide() : overlay.showInactive()),
  'Control+Shift+F8': () => setMoveMode(!moveMode),
  'Control+Shift+F9': () => detector.takeSnapshot().catch((err) => console.error(err)),
};

if (!app.requestSingleInstanceLock()) app.quit();
else
  app.whenReady().then(async () => {
    app.on('second-instance', showPanel);
    app.setAppUserModelId('DBDRanked.Tracker');
    let url;
    try {
      ({ url } = await start());
    } catch (err) {
      if (checking) {
        console.error(err);
        return app.exit(1);
      }
      dialog.showErrorBox(
        'DBD Ranked Tracker',
        err.code === 'EADDRINUSE' ? 'The tracker is already running (its port is in use).' : String(err),
      );
      return app.quit();
    }

    detector = createDetector(
      server,
      checking
        ? () => {
            throw Error('No capture in installation check');
          }
        : undefined,
    );

    const size = overlaySize(server.view().overlay.scale);
    overlay = new BrowserWindow({
      show: !checking,
      ...size,
      ...savedPosition(size),
      transparent: true,
      frame: false,
      resizable: false,
      skipTaskbar: true,
      focusable: false,
      hasShadow: false,
      alwaysOnTop: true,
    });
    overlay.setAlwaysOnTop(true, 'screen-saver');
    overlay.setIgnoreMouseEvents(true);
    overlay.loadURL(`${url}/overlay`);

    const area = screen.getPrimaryDisplay().workArea;
    control = new BrowserWindow({
      width: Math.min(area.width, 1080),
      height: Math.min(area.height, 885),
      minWidth: 535,
      minHeight: 520,
      show: !checking && !process.argv.includes('--tray'),
      icon,
      backgroundColor: '#101014',
      autoHideMenuBar: true,
      title: 'DBD Ranked Tracker',
    });
    control.on('minimize', () => control.hide());
    control.on('closed', () => app.quit());
    for (const window of [control, overlay]) {
      window.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
      window.webContents.on('will-navigate', (e) => e.preventDefault());
    }
    tray = new Tray(icon);
    tray.setToolTip('DBD Ranked Tracker');
    tray.on('double-click', showPanel);
    tray.setContextMenu(
      Menu.buildFromTemplate([
        { label: 'Open tracker', click: showPanel },
        { label: 'Show / hide overlay', click: HOTKEYS['Control+Shift+H'] },
        { label: 'Move / lock overlay', click: HOTKEYS['Control+Shift+F8'] },
        { type: 'separator' },
        { label: 'Quit', click: () => app.quit() },
      ]),
    );
    server.onAppearance(({ scale }) => {
      const size = overlaySize(scale);
      overlay.setBounds({ ...size, ...savedPosition(size) });
    });

    const failed = checking
      ? []
      : Object.entries(HOTKEYS)
          .filter(([keys, fn]) => !globalShortcut.register(keys, safe(fn)))
          .map(([keys]) => keys);
    if (failed.length)
      console.warn(`Could not register hotkeys (in use by another program): ${failed.join(', ')}`);
    const login = {
      path: process.execPath,
      args: app.isPackaged ? ['--tray'] : [app.getAppPath(), '--tray'],
    };
    server.addRoute('GET', '/api/desktop', (_req, res) => {
      res.writeHead(200, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
      res.end(
        JSON.stringify({ startup: app.getLoginItemSettings(login).openAtLogin, moving: moveMode, failed }),
      );
    });
    server.addRoute('POST', '/api/desktop', async (b) => {
      switch (b.name) {
        case 'startup':
          app.setLoginItemSettings({ ...login, openAtLogin: b.enabled === true });
          break;
        case 'tray':
          control.hide();
          break;
        case 'move':
          setMoveMode(!moveMode);
          break;
        case 'resetPosition': {
          const { x, y } = topRight(overlaySize(server.view().overlay.scale));
          overlay.setPosition(x, y);
          setMoveMode(false);
          overlay.showInactive();
          break;
        }
        case 'hide':
          HOTKEYS['Control+Shift+H']();
          break;
        case 'backup':
          server.backup();
          break;
        case 'folder': {
          fs.mkdirSync(storage.backups, { recursive: true });
          const err = await shell.openPath(storage.backups);
          if (err) server.fail(err);
          break;
        }
        default:
          server.fail('Unknown desktop action.');
      }
      return { ok: true };
    });
    await control.loadURL(`${url}/`);
    if (checking) {
      try {
        const Reader = require('./src/reader');
        const probe = new Reader();
        await probe.gameFocused();
        probe.close();
        await new Promise((resolve) => setTimeout(resolve, 750));
        const rendered = await control.webContents.executeJavaScript(
          "document.getElementById('rank').textContent",
        );
        const original = server.view();
        if (rendered !== original.active.rank.name) throw Error('Control panel missed the initial state');
        actions.appearance({ scale: 1.4, opacity: 0.65 });
        if (overlay.getBounds().width !== overlaySize(1.4).width) throw Error('Overlay resize failed');
        if (tray.isDestroyed()) throw Error('Tray unavailable');
        server.backup();
        const { games, net } = await (await fetch(url + '/api/stats')).json();
        const desktop = await (await fetch(url + '/api/desktop')).json();
        console.log(
          JSON.stringify({
            rendered,
            games,
            net,
            pending: original.liveKills,
            desktop,
            backups: fs.readdirSync(storage.backups).length,
          }),
        );
        app.quit();
      } catch (err) {
        console.error(err);
        app.exit(1);
      }
    }
  });

app.on('will-quit', () => {
  detector?.close();
  tray?.destroy();
  globalShortcut.unregisterAll();
});
app.on('window-all-closed', () => app.quit());
