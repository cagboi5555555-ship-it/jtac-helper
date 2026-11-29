'use strict';
const assert = require('assert');
const briefs = require('../briefs');
const w = require('../workspace');

const builtinIds = [...briefs.IDS];
assert.deepStrictEqual(builtinIds, ['checkIn', 'situation', 'gamePlan', 'casNineLine', 'ccaFiveLine', 'lzBrief', 'lzBriefA', 'lzBriefN', 'frpBrief', 'callForFire', 'medevac']);

const id = briefs.newId('Recon Brief!');
assert.strictEqual(id, 'my-recon-brief-1');
const made = briefs.save({ id, title: 'Recon Brief', rows: [
  { key: '', label: 'Where', kind: 'location', placeholder: 'Grid of the position' },
  { key: '', label: 'What', number: 'W' },
  { key: '', label: '   ' },
  { key: 'nope', label: 'Third' }] });
assert.deepStrictEqual(made.rows.map((r) => [r.key, r.number, r.label, r.kind]),
  [['x1', '1', 'Where', 'location'], ['x2', 'W', 'What', 'text'], ['x3', '3', 'Third', 'text']],
  'new rows get fresh keys, blank rows are dropped, unknown keys are replaced');
assert.strictEqual(briefs.BRIEFS[id].group, 'My briefs');
assert.strictEqual(briefs.BRIEFS[id].custom, true);
assert.ok(briefs.IDS.includes(id) && w.TYPES.includes(id), 'workspace sees the new brief');
assert.strictEqual(w.TITLES[id], 'Recon Brief');
assert.strictEqual(briefs.newId('Recon Brief'), 'my-recon-brief-2', 'ids are never reused');

const resaved = briefs.save({ id, title: 'Recon Brief', seq: made.seq, rows: [
  made.rows[0], { key: '', label: 'Replacement' }] });
assert.deepStrictEqual(resaved.rows.map((r) => r.key), ['x1', 'x4'],
  'a deleted row key is never handed to a new row, so old text cannot come back');

const store = w.fresh();
assert.ok(w.mission(store).cards.some((c) => c.type === id), 'a fresh workspace has a card per brief');
const card = w.addCard(store, id);
assert.strictEqual(card.name, 'Recon Brief 2');
assert.deepStrictEqual(w.edit(card, 'x1', 'Grid 04924'), { ok: true, changed: true });
const dropped = w.dropType(store, id);
assert.strictEqual(dropped.length, 2);
assert.ok(!w.mission(store).cards.some((c) => c.type === id));
assert.ok(w.mission(store).cards.some((c) => c.id === w.mission(store).activeCardId));

const hlz = briefs.save({ id: 'lzBrief', title: 'Helo Landing', short: 'HLZ', rows: [
  { key: 'lz1', label: 'Spot', number: 'A' }, { key: 'lz3', label: 'Hazards' }, { key: '', label: 'Notes' }] });
assert.deepStrictEqual(hlz.rows.map((r) => r.key), ['lz1', 'lz3', 'x1']);
assert.strictEqual(briefs.BRIEFS.lzBrief.edited, true);
assert.strictEqual(briefs.BRIEFS.lzBrief.group, 'Air movement', 'a built-in keeps its group');
assert.strictEqual(w.TITLES.lzBrief, 'Helo Landing');
assert.ok(briefs.drop('lzBrief'));
assert.strictEqual(briefs.BRIEFS.lzBrief.rows.length, 6, 'reset restores the original rows');
assert.strictEqual(w.TITLES.lzBrief, 'HLZ BRIEF M');

assert.strictEqual(briefs.save({ id: 'bad id!', title: 'x', rows: [{ label: 'a' }] }), null);
assert.strictEqual(briefs.save({ id: 'ok-1', title: '', rows: [{ label: 'a' }] }), null, 'a brief needs a name');
assert.strictEqual(briefs.save({ id: 'ok-2', title: 'x', rows: [] }), null, 'a brief needs a row');
const many = briefs.save({ id: 'ok-3', title: 'Many', rows: Array.from({ length: 60 }, (_, i) => ({ label: `r${i}` })) });
assert.strictEqual(many.rows.length, 30, 'rows are capped');

const stored = JSON.parse(JSON.stringify(briefs.stored()));
briefs.apply({});
assert.ok(!briefs.IDS.includes(id), 'apply({}) returns to the built-ins');
briefs.apply(stored);
assert.ok(briefs.IDS.includes(id) && briefs.BRIEFS[id].rows.length === 2, 'what was stored loads back');
briefs.apply('garbage');
assert.deepStrictEqual([...briefs.IDS], builtinIds, 'unreadable data leaves the built-ins');

const lz = briefs.BUILTIN.lzBrief.rows;
const edited = briefs.save({ id: 'lzBrief', title: 'HLZ BRIEF M', seq: briefs.seqOf('lzBrief'), rows: [...lz, { key: '', label: 'Notes' }] });
const notesKey = edited.rows.at(-1).key;
assert.ok(briefs.drop('lzBrief'));
const readded = briefs.save({ id: 'lzBrief', title: 'HLZ BRIEF M', seq: briefs.seqOf('lzBrief'), rows: [...lz, { key: '', label: 'Other' }] });
assert.notStrictEqual(readded.rows.at(-1).key, notesKey, 'a row added after a reset never reuses an old key');
briefs.drop('lzBrief');

console.log('custom briefs passed');
