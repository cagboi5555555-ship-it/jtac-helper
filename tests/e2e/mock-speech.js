'use strict';
// Stands in for speech/listen.py in the acceptance test: "hears" the sample transcript on every stop.
const { SAMPLE_HEARD } = require('../../electron/listen');
const say = (msg) => process.stdout.write(`${JSON.stringify(msg)}\n`);
say({ event: 'ready', device: 'mock' });
let buf = '';
process.stdin.setEncoding('utf8');
process.stdin.on('data', (d) => {
  buf += d;
  for (let i = buf.indexOf('\n'); i >= 0; i = buf.indexOf('\n')) {
    const msg = JSON.parse(buf.slice(0, i)); buf = buf.slice(i + 1);
    if (msg.cmd === 'start') say({ event: 'recording' });
    if (msg.cmd === 'stop') setTimeout(() => say({ event: 'heard', heard: SAMPLE_HEARD, words: [], seconds: 30, file: '', hint: msg.hint || '' }), 50);
    if (msg.cmd === 'quit') process.exit(0);
  }
});
