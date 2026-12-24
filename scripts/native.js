const path = require('node:path');
const { execFileSync } = require('node:child_process');
const root = path.join(__dirname, '..');
const win = process.env.WINDIR;
const net = path.join(win, 'Microsoft.NET/Framework64/v4.0.30319');
const metadata = path.join(win, 'System32/WinMetadata');
execFileSync(
  path.join(net, 'csc.exe'),
  [
    '/nologo',
    '/target:exe',
    '/platform:x64',
    '/out:native\\ScreenReader.exe',
    ...['System.Runtime', 'System.Runtime.WindowsRuntime'].map(
      (name) => '/r:' + path.join(net, name + '.dll'),
    ),
    ...['Foundation', 'Media', 'Graphics', 'Storage', 'Globalization'].map(
      (name) => '/r:' + path.join(metadata, 'Windows.' + name + '.winmd'),
    ),
    'native\\ScreenReader.cs',
  ],
  { cwd: root, stdio: 'inherit' },
);
