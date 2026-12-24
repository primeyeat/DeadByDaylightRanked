const { spawn } = require('node:child_process');
const path = require('node:path');
const readline = require('node:readline');

class Reader {
  // The detector serializes calls. A timeout destroys the pipe so a late
  // result cannot be mistaken for the answer to the following request.
  request(input) {
    if (!this.child) {
      const child = (this.child = spawn(path.join(__dirname, '../native/ScreenReader.exe'), [], {
        windowsHide: true,
        stdio: ['pipe', 'pipe', 'ignore'],
      }));
      const stop = (err) => {
        if (this.child !== child) return;
        this.child = null;
        if (this.pending) this.pending(err instanceof Error ? err : new Error('Screen reader closed'));
      };
      child.once('error', stop);
      child.stdin.on('error', stop);
      child.once('exit', stop);
      readline.createInterface({ input: child.stdout }).on('line', (line) => {
        if (this.child === child && this.pending) this.pending(null, line);
      });
    }
    return new Promise((resolve, reject) => {
      if (this.pending) return reject(new Error('Screen reader busy'));
      const timer = setTimeout(() => {
        this.close();
        this.pending(new Error('Screen reader timed out'));
      }, 8000);
      this.pending = (err, line) => {
        clearTimeout(timer);
        this.pending = null;
        if (err) reject(err);
        else if (line.startsWith('ERR ')) reject(new Error(line.slice(4)));
        else resolve(line);
      };
      this.child.stdin.write(input + '\n');
    });
  }
  async gameFocused() {
    return (await this.request('?')) === '1';
  }
  async lines(png) {
    const text = await this.request(png.toString('base64'));
    return text
      .split('\t')
      .filter(Boolean)
      .map((row) => {
        const [x, y, h, ...words] = row.split(',');
        return { x: +x, y: +y, h: +h, text: words.join(',') };
      });
  }
  close() {
    this.child?.kill();
    this.child = null;
  }
}
module.exports = Reader;
