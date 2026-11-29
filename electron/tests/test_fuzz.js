'use strict';
const assert = require('assert');
const w = require('../workspace');
const { Config } = require('../config');

let seed = 12345;
const rand = () => { seed = (seed * 1103515245 + 12345) % 2147483648; return seed / 2147483648; };
const pick = (list) => list[Math.floor(rand() * list.length)];
const junk = (depth = 0) => {
  const kind = Math.floor(rand() * (depth > 2 ? 6 : 8));
  if (kind === 0) return null;
  if (kind === 1) return rand() * 1e6 - 5e5;
  if (kind === 2) return pick(['', 'HAWK 21', 'arr', 'dep', 'INBOUND', 's1', '__proto__', 'x'.repeat(500), '27']);
  if (kind === 3) return rand() > 0.5;
  if (kind === 4) return undefined;
  if (kind === 5) return NaN;
  if (kind === 6) return Array.from({ length: Math.floor(rand() * 4) }, () => junk(depth + 1));
  const o = {};
  for (let i = 0; i < 4; i += 1) o[pick(['id', 'kind', 'stage', 'callsign', 'strips', 'field', 'runway', 'status', 'seq', 'type', 'version', 'missions', 'cards', 'writes', 'key', 'value', 'context'])] = junk(depth + 1);
  return o;
};

// Workspace: restore never throws on junk, and returns null or a usable workspace.
const valid = () => true;
for (let i = 0; i < 5000; i += 1) {
  const raw = rand() < 0.3 ? { version: 2, activeMissionId: junk(), missions: [junk(), { cards: [junk(), junk()] }] } : junk();
  const restored = w.restore(raw, valid);
  if (restored) {
    assert.ok(w.card(restored), 'a restored workspace always has an active card');
    assert.deepStrictEqual(w.restore(JSON.parse(JSON.stringify(restored)), valid).missions.map((m) => m.cards.length),
      restored.missions.map((m) => m.cards.length), 'restoring twice keeps the same cards');
  }
}

// Config: validate never throws and always produces the known keys.
for (let i = 0; i < 5000; i += 1) {
  const c = new Config('.');
  c.data = junk();
  c.validate();
  assert.deepStrictEqual(Object.keys(c.data).sort(), ['callsigns', 'checkUpdates', 'kneeboard', 'pilot', 'role', 'setupDone', 'smart', 'startWithWindows', 'version', 'workspace']
    .filter((k) => k !== 'version' || 'version' in c.data).sort());
  assert.strictEqual(typeof c.data.smart.enabled, 'boolean');
}
// Parser: any heard text, however broken, never throws and never invents a brief without a marker or a 9-line row.
const { parse } = require('../parse');
const words = ['advise', 'ready', 'for', '9-line', 'game', 'plan', 'grid', 'victor', 'elevation', 'correction', 'disregard', 'line', '4', 'through', 'n/a', 'remarks', 'danger', 'close', ',', '.', 'mike', '1', '5', 'msl', 'pull', 'left', 'blade', '1-1', '', 'x'.repeat(300)];
for (let i = 0; i < 5000; i += 1) {
  const heard = Array.from({ length: Math.floor(rand() * 60) }, () => pick(words)).join(' ');
  const r = parse(heard, { me: 'BLADE 1-1', jtacs: ['NARCO'] });
  assert.ok(Array.isArray(r.briefs) && typeof r.jtac === 'string');
  if (!/advis|game|plan|remarks|grid|elevation|msl|through/.test(heard)) assert.strictEqual(r.briefs.length, 0, 'no marker and no 9-line row, no brief');
}
console.log('fuzz passed');
