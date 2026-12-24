const fs = require('node:fs');
const path = require('node:path');
const R = require('resedit');
require('./native');
require('./icon');
const root = path.join(__dirname, '..');
const name = 'DBD Ranked Tracker';
const folder = path.join(root, 'dist', name);
const runtime = path.join(root, 'node_modules/electron/dist');
const pkg = require('../package.json');
const app = path.join(folder, 'resources/app');
if (process.platform !== 'win32' || process.arch !== 'x64') throw Error('Run the build on x64 Windows.');
fs.mkdirSync(app, { recursive: true });
for (const f of fs.readdirSync(runtime)) {
  if (!['electron.exe', 'resources'].includes(f))
    fs.cpSync(path.join(runtime, f), path.join(folder, f), { recursive: true });
}
for (const f of ['main.js', 'public', 'src', 'assets', 'native/ScreenReader.exe']) {
  fs.cpSync(path.join(root, f), path.join(app, f), { recursive: true });
}
fs.writeFileSync(
  path.join(app, 'package.json'),
  JSON.stringify({
    name: pkg.name,
    version: pkg.version,
    productName: name,
    main: 'main.js',
  }),
);
if (fs.existsSync(path.join(root, 'README.md')))
  fs.copyFileSync(path.join(root, 'README.md'), path.join(folder, 'README.md'));
const exe = R.NtExecutable.from(fs.readFileSync(path.join(runtime, 'electron.exe')), { ignoreCert: true });
const res = R.NtExecutableResource.from(exe);
const icons = R.Data.IconFile.from(fs.readFileSync(path.join(root, 'assets/tracker.ico')));
for (const group of R.Resource.IconGroupEntry.fromEntries(res.entries))
  R.Resource.IconGroupEntry.replaceIconsForResource(
    res.entries,
    group.id,
    group.lang,
    icons.icons.map((i) => i.data),
  );
for (const vi of R.Resource.VersionInfo.fromEntries(res.entries)) {
  vi.setStringValues(
    { lang: 1033, codepage: 1200 },
    {
      FileDescription: name,
      ProductName: name,
      OriginalFilename: name + '.exe',
      InternalName: pkg.name,
      CompanyName: '',
      LegalCopyright: '',
    },
  );
  const version = pkg.version.split('.').map(Number);
  vi.setFileVersion(...version, 0, 1033);
  vi.setProductVersion(...version, 0, 1033);
  vi.outputToResourceEntries(res.entries);
}
res.outputResource(exe);
fs.writeFileSync(path.join(folder, name + '.exe'), Buffer.from(exe.generate()));
console.log('Windows build ready in ' + folder);
