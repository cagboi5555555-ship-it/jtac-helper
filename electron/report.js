'use strict';
// "Send a problem": one zip on the Desktop with what is needed to find a bug, small enough to drop into Discord.
const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFile } = require('child_process');

// 16 kHz mono 16-bit (averaged, so speech stays clear): an 80 s brief drops from 15 MB to 2.6 MB
function shrinkWav(buf) {
  if (buf.length < 44 || buf.toString('ascii', 0, 4) !== 'RIFF') return buf;
  let p = 12, fmt = -1, data = null;
  while (p + 8 <= buf.length) {
    const id = buf.toString('ascii', p, p + 4), size = buf.readUInt32LE(p + 4);
    if (id === 'fmt ') fmt = p + 8;
    if (id === 'data') { data = [p + 8, Math.min(size, buf.length - p - 8)]; break; }
    p += 8 + size + (size & 1);
  }
  if (fmt < 0 || !data || buf.readUInt16LE(fmt + 14) !== 16) return buf;
  const ch = buf.readUInt16LE(fmt + 2), rate = buf.readUInt32LE(fmt + 4), frames = Math.floor(data[1] / (2 * ch));
  if (rate <= 16000) return buf;
  const step = rate / 16000, n = Math.floor(frames / step), out = Buffer.alloc(44 + n * 2);
  for (let i = 0; i < n; i += 1) {
    const f0 = Math.floor(i * step), f1 = Math.max(f0 + 1, Math.floor((i + 1) * step));
    let sum = 0;
    for (let f = f0; f < f1; f += 1) for (let c = 0; c < ch; c += 1) sum += buf.readInt16LE(data[0] + (f * ch + c) * 2);
    out.writeInt16LE(Math.round(sum / ((f1 - f0) * ch)), 44 + i * 2);
  }
  out.write('RIFF', 0); out.writeUInt32LE(36 + n * 2, 4); out.write('WAVEfmt ', 8); out.writeUInt32LE(16, 16);
  out.writeUInt16LE(1, 20); out.writeUInt16LE(1, 22); out.writeUInt32LE(16000, 24); out.writeUInt32LE(32000, 28);
  out.writeUInt16LE(2, 32); out.writeUInt16LE(16, 34); out.write('data', 36); out.writeUInt32LE(n * 2, 40);
  return out;
}

// game audio is recorded before the volume knob, so real briefs peak near 0.6 % and play back silent: lift to ~90 %
function loud(buf) {
  if (buf.length < 44 || buf.toString('ascii', 0, 4) !== 'RIFF') return buf;
  let p = 12, data = null, bits = 0;
  while (p + 8 <= buf.length) {
    const id = buf.toString('ascii', p, p + 4), size = buf.readUInt32LE(p + 4);
    if (id === 'fmt ') bits = buf.readUInt16LE(p + 22);
    if (id === 'data') { data = [p + 8, Math.min(size, buf.length - p - 8)]; break; }
    p += 8 + size + (size & 1);
  }
  if (!data || bits !== 16) return buf;
  let peak = 0;
  for (let i = data[0]; i + 1 < data[0] + data[1]; i += 2) peak = Math.max(peak, Math.abs(buf.readInt16LE(i)));
  if (!peak || peak > 16000) return buf;
  const gain = Math.min(29000 / peak, 200), out = Buffer.from(buf);
  for (let i = data[0]; i + 1 < data[0] + data[1]; i += 2) out.writeInt16LE(Math.max(-32768, Math.min(32767, Math.round(buf.readInt16LE(i) * gain))), i);
  return out;
}

const quote = (s) => `'${String(s).replace(/'/g, "''")}'`;

// dataDir: the app's data folder; recordings: wav paths to include; out: the folder the zip goes to
function make({ dataDir, version, recordings = [], out, extra = '' }) {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'jtac-report-'));
  const stamp = new Date().toISOString().slice(0, 16).replace(/[T:]/g, '-');
  const zip = path.join(out, `JTAC Helper report ${stamp}.zip`);
  fs.writeFileSync(path.join(tmp, 'pc.txt'), [
    `JTAC Helper ${version}`, `Windows ${os.release()}`, `Memory ${(os.totalmem() / 2 ** 30).toFixed(1)} GB`,
    `Processor ${os.cpus()[0]?.model || '?'} (${os.cpus().length} threads)`, extra
  ].join('\n'));
  const log = path.join(dataDir, 'app.log');
  if (fs.existsSync(log)) fs.writeFileSync(path.join(tmp, 'app.log'), fs.readFileSync(log, 'utf8').split('\n').slice(-3000).join('\n'));
  for (const name of ['config.json']) if (fs.existsSync(path.join(dataDir, name))) fs.copyFileSync(path.join(dataDir, name), path.join(tmp, name));
  for (const wav of recordings) {
    if (!fs.existsSync(wav)) continue;
    fs.writeFileSync(path.join(tmp, path.basename(wav)), loud(shrinkWav(fs.readFileSync(wav))));
    for (const ext of ['.heard.json', '.review.json']) {
      const side = wav.replace(/\.wav$/i, ext);
      if (fs.existsSync(side)) fs.copyFileSync(side, path.join(tmp, path.basename(side)));
    }
  }
  const script = `Get-CimInstance Win32_VideoController | ForEach-Object Name | Out-File -Encoding utf8 ${quote(path.join(tmp, 'graphics.txt'))}; ` +
    `Compress-Archive -Path ${quote(path.join(tmp, '*'))} -DestinationPath ${quote(zip)} -Force`;
  return new Promise((resolve, reject) => {
    execFile('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', script], { windowsHide: true, timeout: 60000 }, (err) => {
      fs.rmSync(tmp, { recursive: true, force: true });
      if (err || !fs.existsSync(zip)) reject(err || new Error('no zip')); else resolve(zip);
    });
  });
}

module.exports = { make, shrinkWav, loud };
