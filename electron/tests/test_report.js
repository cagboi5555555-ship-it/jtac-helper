'use strict';
const assert = require('assert');
const { shrinkWav } = require('../report');
const rate = 48000, frames = rate * 2, src = Buffer.alloc(44 + frames * 4);
src.write('RIFF', 0); src.writeUInt32LE(36 + frames * 4, 4); src.write('WAVEfmt ', 8); src.writeUInt32LE(16, 16); src.writeUInt16LE(1, 20);
src.writeUInt16LE(2, 22); src.writeUInt32LE(rate, 24); src.writeUInt32LE(rate * 4, 28); src.writeUInt16LE(4, 32); src.writeUInt16LE(16, 34);
src.write('data', 36); src.writeUInt32LE(frames * 4, 40);
for (let f = 0; f < frames; f += 1) { const v = Math.round(8000 * Math.sin(f / 20)); src.writeInt16LE(v, 44 + f * 4); src.writeInt16LE(v, 46 + f * 4); }
const out = shrinkWav(src);
assert.strictEqual(out.readUInt32LE(24), 16000, '16 kHz');
assert.strictEqual(out.readUInt16LE(22), 1, 'mono');
assert.strictEqual((out.length - 44) / 2, 32000, 'the same two seconds');
assert.ok(out.length < src.length / 5, 'about six times smaller');
assert.ok(Math.max(...Array.from({ length: 1000 }, (_, i) => Math.abs(out.readInt16LE(44 + i * 2)))) > 4000, 'the sound is still there');
assert.strictEqual(shrinkWav(Buffer.from('not a wav')).toString(), 'not a wav', 'anything else is left alone');
const { loud } = require('../report');
const quiet = Buffer.from(out); for (let i = 44; i + 1 < quiet.length; i += 2) quiet.writeInt16LE(Math.round(quiet.readInt16LE(i) / 40), i);
const lifted = loud(quiet); let peak = 0; for (let i = 44; i + 1 < lifted.length; i += 2) peak = Math.max(peak, Math.abs(lifted.readInt16LE(i)));
assert.ok(peak > 25000 && peak <= 32767, `a quiet recording is lifted, peak ${peak}`);
assert.ok(loud(lifted) === lifted, 'a loud one is left alone');  // never assert.strictEqual on buffers: its diff of 64 KB ate 24 GB
console.log('report passed');
