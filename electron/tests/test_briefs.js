'use strict';
const assert = require('assert');
const { BRIEFS, IDS, BUILTIN, NAMES, rowsFor } = require('../briefs');
const { TYPES } = require('../workspace');

assert.deepStrictEqual(Object.keys(BUILTIN), ['checkIn', 'situation', 'gamePlan', 'casNineLine', 'ccaFiveLine', 'lzBrief', 'lzBriefA', 'lzBriefN', 'frpBrief', 'callForFire', 'medevac']);
assert.deepStrictEqual([...IDS], [...TYPES], 'briefs.js and workspace.js list the same briefs');

const all = new Set();
for (const type of IDS) {
  const brief = BRIEFS[type];
  for (const field of ['id', 'short', 'title', 'group', 'description']) {
    assert.ok(typeof brief[field] === 'string' && brief[field], `${type}.${field} is set`);
  }
  assert.ok(NAMES[type], `${type} has a default card name`);
  assert.ok(rowsFor(type).length > 0, `${type} has rows`);
  for (const row of brief.rows) {
    assert.ok(row.number && row.label && row.placeholder, `${type}.${row.key} has a number, a label and a guide`);
    assert.ok(['text', 'number', 'location'].includes(row.kind), `${type}.${row.key} has a known kind`);
    assert.ok(!all.has(row.key), `row key ${row.key} is used once across briefs`);
    all.add(row.key);
  }
}

assert.deepStrictEqual(rowsFor('lzBrief').map((r) => r.label),
  ['LZ location', 'LZ mark', 'LZ is / hazards', 'Enemy situation', 'Friendly situation', 'Remarks']);
assert.deepStrictEqual(rowsFor('situation').map((r) => r.number).join(''), 'TEFACHR');
assert.strictEqual(BRIEFS.lzBrief.short, 'HLZ BRIEF M');
assert.deepStrictEqual(rowsFor('nope'), []);
console.log('brief definitions passed');
assert.deepStrictEqual(rowsFor('frpBrief').map((r) => r.label),
  ['Identification', 'Approach / departure', 'Site', 'Threats', 'Marking', 'Remarks / restrictions']);
assert.strictEqual(BRIEFS.frpBrief.short, 'FRP brief');
assert.deepStrictEqual(rowsFor('lzBriefA').map((r) => r.label),
  ['HLZ location', 'HLZ marker type', 'Obstacles / hazards', 'Friendly sitrep', 'Enemy sitrep', 'Remarks & restrictions']);
assert.strictEqual(BRIEFS.lzBriefA.short, 'HLZ BRIEF A');
assert.deepStrictEqual(rowsFor('lzBriefN').map((r) => r.label),
  ['HLZ location + name', 'Landing heading / direction', 'Formation', 'Winds', 'Chalk', 'Hazards', 'Enemy (SALTA)']);
assert.deepStrictEqual(rowsFor('callForFire').map((r) => r.number), ['1', '2', '3', '4', '5', '+', '+']);
assert.ok(rowsFor('lzBriefN')[3].placeholder.includes('30 seconds out'), 'winds are called at 30 seconds out');
