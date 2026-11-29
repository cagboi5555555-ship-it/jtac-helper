'use strict';
// The speech sidecar (speech/listen.py; frozen as resources/speech/jtac-speech.exe): JSON lines both ways.
const { spawn } = require('child_process');
const fs = require('fs');
const path = require('path');

function command(root) {
  if (process.env.JTAC_SPEECH_CMD) {
    const [cmd, ...args] = process.env.JTAC_SPEECH_CMD.split('|');
    return { cmd, args };
  }
  const frozen = path.join(process.resourcesPath || '', 'speech', 'jtac-speech.exe');
  if (fs.existsSync(frozen)) return { cmd: frozen, args: [] };
  const python = path.join(root, 'speech', '.venv', 'Scripts', 'python.exe');
  if (fs.existsSync(python)) return { cmd: python, args: [path.join(root, 'speech', 'listen.py')] };
  return null;
}

function start(root, onEvent) {
  const c = command(root);
  if (!c) return null;
  const proc = spawn(c.cmd, c.args, { windowsHide: true, stdio: ['pipe', 'pipe', 'ignore'] });
  let buf = '';
  proc.stdout.setEncoding('utf8');
  proc.stdout.on('data', (d) => {
    buf += d;
    for (let i = buf.indexOf('\n'); i >= 0; i = buf.indexOf('\n')) {
      const line = buf.slice(0, i); buf = buf.slice(i + 1);
      try { onEvent(JSON.parse(line)); } catch { /* a stray line from a library */ }
    }
  });
  let gone = false;
  const exit = () => { if (!gone) { gone = true; onEvent({ event: 'exit' }); } };
  proc.on('exit', exit);
  proc.on('error', exit);
  proc.stdin.on('error', () => {});
  const send = (msg) => { if (!gone && proc.stdin.writable) proc.stdin.write(`${JSON.stringify(msg)}\n`); };
  return { send, stop: () => { send({ cmd: 'quit' }); setTimeout(() => { if (!gone) proc.kill(); }, 1500).unref(); } };
}

module.exports = { start, command };
