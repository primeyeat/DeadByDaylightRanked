// Render a controlled scene in a hidden Electron window. Exercise the real
// Windows OCR engine, detector, live event stream, dashboard and overlay.
const { app, BrowserWindow } = require('electron');
const assert = require('node:assert/strict');
const fs = require('node:fs'),
  path = require('node:path'),
  os = require('node:os');
const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'trial-ui-'));
process.env.DBD_RANKED_DATA = directory;
process.env.DBD_RANKED_PORT = '18473';
app.setPath('userData', directory);
const server = require('../src/server');
const createDetector = require('../src/detector');
const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const errors = [];
function windowFor(w, h) {
  const window = new BrowserWindow({
    width: w,
    height: h,
    useContentSize: true,
    show: false,
    webPreferences: { backgroundThrottling: false, offscreen: true },
  });
  window.webContents.on('paint', () => {});
  window.webContents.on('console-message', (details) => {
    if (details.level === 'error') errors.push(details.message);
  });
  return window.webContents;
}
app.commandLine.appendSwitch('force-device-scale-factor', '1');
app
  .whenReady()
  .then(async () => {
    console.log('Test files:', directory);
    fs.writeFileSync(path.join(directory, 'detector.json'), JSON.stringify({ gameOnly: false }));
    const { url } = await server.start();
    const first = server.actions.addKiller({ name: 'The Ghoul', tier: 3, pp: 90 }).active;
    const second = server.actions.addKiller({ name: 'The Nurse', tier: 1 }).active;
    const scene = windowFor(1600, 900);
    let frame;
    const detector = createDetector(server, () => frame);
    async function twice(html) {
      const source =
        '<body style="margin:0;background:#18161a;color:white;font:700 48px Segoe UI">' + html + '</body>';
      await scene.loadURL('data:text/html;charset=utf-8,' + encodeURIComponent(source));
      await wait(160);
      frame = await scene.capturePage();
      await detector.tick();
      await detector.tick();
      console.log(
        detector.getStatus().note,
        server.view().active.name,
        server.view().trial.phase,
        server.view().liveKills,
      );
    }
    const panel = windowFor(1060, 835);
    const overlay = windowFor(368, 235);
    await panel.loadURL(url);
    await overlay.loadURL(url + '/overlay');
    const js = (code) => panel.executeJavaScript(code);
    const save = async (w, name) => {
      await wait(900);
      fs.writeFileSync(path.join(directory, name + '.png'), (await w.capturePage()).toPNG());
    };
    await twice('<div style="padding:80px">THE GHOUL</div><div style="text-align:right">READY</div>');
    assert.equal(server.view().active.id, first.id);
    const names = ['AmberBravo', 'JadePlayer', 'BlueShadow', 'GreenWolf']
      .map(
        (name, i) =>
          '<div style="position:absolute;left:122px;top:' +
          (310 + i * 93) +
          'px;font-size:19px">' +
          name +
          '</div>',
      )
      .join('');
    await twice(names);
    assert.equal(server.view().trial.phase, 'live');
    const icons = ['mori', 'sacrificed', 'sacrificed', 'mori']
      .map((kind, i) => {
        const data = fs
          .readFileSync(path.join(__dirname, '../assets/icons/' + kind + '.png'))
          .toString('base64');
        const width = kind === 'mori' ? 40 : 46;
        return (
          '<img src="data:image/png;base64,' +
          data +
          '" style="position:absolute;left:' +
          (82 - width / 2) +
          'px;top:' +
          (297 + i * 93) +
          'px;width:' +
          width +
          'px">'
        );
      })
      .join('');
    await twice(names + icons);
    assert.equal(server.view().liveKills, 4);
    assert.deepEqual(server.view().trial.kinds, ['mori', 'sacrificed', 'sacrificed', 'mori']);
    await save(panel, 'panel');
    await twice('<div style="padding:100px">MATCH RESULT<br>MERCILESS KILLER</div>');
    assert.equal(server.view().last.change, 'promoted');
    await save(overlay, 'result');
    assert.equal(
      await overlay.executeJavaScript("getComputedStyle(document.getElementById('result')).opacity"),
      '1',
    );
    await js("document.querySelector('[data-tab=stats]').click()");
    await save(panel, 'stats');
    assert.equal(await js("document.querySelectorAll('#fullHistory tr').length"), 1);
    await twice('<div style="padding:100px">SCOREBOARD</div>');
    assert.equal(server.view().active.history.length, 1);
    await twice('<div style="padding:80px">THE NURSE</div>');
    assert.equal(server.view().active.id, second.id);
    await twice(names);
    await twice('<div style="padding:100px">SPIELERGEBNIS</div>');
    assert.equal(server.view().last.kills, 0);
    assert.equal(server.view().last.profileId, second.id);
    await js(
      "document.querySelector('[data-tab=settings]').click(); document.getElementById('scale').value='130'; document.getElementById('apply').click()",
    );
    await wait(400);
    assert.equal(server.view().overlay.scale, 1.3);
    // Teach a fixed-position results heading that is outside the OCR vocabulary.
    await twice('<div style="padding:80px">CUSTOM TEST HEADING</div>');
    await detector.takeSnapshot();
    const sample = await fetch(url + '/api/detector/sample', {
      method: 'POST',
      body: JSON.stringify({ x: 75, y: 70, w: 620, h: 90, type: 'end' }),
    });
    assert.equal(sample.status, 200);
    server.actions.begin();
    server.actions.setKills(2);
    await detector.tick();
    await detector.tick();
    assert.equal(server.view().last.kills, 2);
    await js("document.querySelector('[data-tab=detection]').click()");
    await wait(1200);
    assert.equal(
      await js("document.getElementById('detShot').width>0 && !!document.querySelector('.sample')"),
      true,
    );
    await js("document.querySelector('.sample button').click()");
    await wait(250);
    assert.equal(detector.getStatus().samples.length, 0);
    assert.deepEqual(errors, []);
    detector.close();
    console.log('Desktop checks passed');
    app.exit(0);
  })
  .catch((err) => {
    console.error(err, errors);
    app.exit(1);
  });
