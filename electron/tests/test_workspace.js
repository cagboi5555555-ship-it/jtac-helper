'use strict';
const assert = require('assert');
const w = require('../workspace');
const { rowsFor } = require('../briefs');
const valid = (type, key) => rowsFor(type).some((r) => r.key === key);

const store = w.fresh();
assert.deepStrictEqual(w.TYPES, ['checkIn', 'situation', 'gamePlan', 'casNineLine', 'ccaFiveLine', 'lzBrief', 'lzBriefA', 'lzBriefN', 'frpBrief', 'callForFire', 'medevac']);
assert.deepStrictEqual(w.mission(store).cards.map((c) => c.type), w.TYPES);
assert.strictEqual(w.card(store).type, 'checkIn');

const medevac = w.mission(store).cards.find((c) => c.type === 'medevac');
medevac.writes = [{ key: 'm3', value: '2A Urgent' }];
const copied = w.addCard(store, 'medevac', medevac);
assert.strictEqual(copied.id, 'medevac-2');
assert.strictEqual(w.card(store).id, copied.id, 'a new card becomes the active one');
assert.strictEqual(w.valueOf(copied, 'm3'), '2A Urgent', 'duplicate carries the values');
assert.ok(w.removeCard(store, 'medevac-2'));
assert.strictEqual(w.mission(store).cards.filter((c) => c.type === 'medevac').length, 1);
assert.strictEqual(w.addCard(store, 'nineLine'), null, 'a removed brief type cannot be created');

const lone = w.fresh();
for (const c of [...w.mission(lone).cards]) w.removeCard(lone, c.id);
assert.strictEqual(w.mission(lone).cards.length, 1);
assert.strictEqual(w.card(lone).type, 'checkIn');

const saved = {
  version: 2, activeMissionId: 'mission-1',
  knownTypes: ['checkIn', 'situation', 'gamePlan', 'casNineLine', 'ccaFiveLine', 'lzBrief', 'lzBriefA', 'lzBriefN', 'callForFire', 'medevac'],
  missions: [{ id: 'mission-1', name: 'Current mission', activeCardId: 'nineLine-1', cards: [
    { id: 'checkIn-1', type: 'checkIn', name: 'Aircraft check-in 1', writes: [{ key: 'ci1', value: '1541' }] },
    { id: 'nineLine-1', type: 'nineLine', name: 'CAS target 1',
      writes: [{ key: 'l13', value: '1 through 3, from the overhead.', preset: true }] },
    { id: 'ccaFiveLine-1', type: 'ccaFiveLine', name: 'Rotary target 1', writes: [] },
    { id: 'extraction-1', type: 'extraction', name: 'Extraction 1', writes: [] },
    { id: 'medevac-1', type: 'medevac', name: 'MEDEVAC 1',
      writes: [{ key: 'm1', value: 'Grid 40249', preset: false }, { key: 'l6', value: 'stray' }] }
  ] }]
};
const restored = w.restore(saved, valid);
const cards = w.mission(restored).cards;
assert.deepStrictEqual(cards.map((c) => c.type), ['checkIn', 'ccaFiveLine', 'medevac', 'frpBrief'],
  'removed brief types are dropped, and a new built-in brief is added once');
assert.strictEqual(w.card(restored).id, 'checkIn-1', 'adding cards does not move the active card');
const again = w.restore(JSON.parse(JSON.stringify(restored)), valid);
w.removeCard(again, 'frpBrief-1');
const reloaded = w.restore(JSON.parse(JSON.stringify(again)), valid);
assert.ok(!w.mission(reloaded).cards.some((c) => c.type === 'frpBrief'), 'a card deleted afterwards stays deleted');
assert.strictEqual(w.valueOf(cards[0], 'ci1'), '1541');
assert.deepStrictEqual(cards[2].writes, [{ key: 'm1', value: 'Grid 40249' }],
  'a row the brief does not have is dropped, and the old preset flag is not carried');

assert.strictEqual(w.restore({ version: 2, activeMissionId: 'x', missions: [] }, valid), null);
assert.strictEqual(w.restore({ version: 3, missions: saved.missions }, valid), null,
  'an unrecognised workspace is reported, never silently replaced');

const card = w.mission(w.fresh()).cards.find((c) => c.type === 'ccaFiveLine');
assert.deepStrictEqual(w.edit(card, 'c3', 'Northwest 200'), { ok: true, changed: true });
assert.deepStrictEqual(w.edit(card, 'c3', 'Northwest 200'), { ok: true, changed: false }, 'the same text is not a change');
assert.ok(w.undo(card));
assert.strictEqual(w.valueOf(card, 'c3'), '');
assert.ok(w.redo(card));
assert.strictEqual(w.valueOf(card, 'c3'), 'Northwest 200');
assert.deepStrictEqual(w.edit(card, 'c3', ''), { ok: true, changed: true });
assert.strictEqual(w.valueOf(card, 'c3'), '', 'clearing a field by hand is an undoable edit');

assert.ok(w.undo(card));
assert.deepStrictEqual(w.edit(card, 'c3', 'East 300'), { ok: true, changed: true });
assert.strictEqual(w.redo(card), false, 'a new edit clears redo');

const copyStore = w.fresh();
const copy = w.addCard(copyStore, 'ccaFiveLine', card);
assert.strictEqual(w.valueOf(copy, 'c3'), 'East 300');
assert.strictEqual(w.undo(copy), false, 'undo on a fresh copy does nothing');
assert.strictEqual(w.valueOf(copy, 'c3'), 'East 300', 'undo never deletes copied values');

const stamped = w.mission(w.fresh()).cards.find((c) => c.type === 'checkIn');
assert.deepStrictEqual(w.edit(stamped, 'ci5', '1+30', '1315'), { ok: true, changed: true });
stamped.context = { aircraft: 'ARCHER 31', cas: true };
const back = w.restore(JSON.parse(JSON.stringify({ version: 2, activeMissionId: 'mission-1',
  missions: [{ id: 'mission-1', name: 'M', activeCardId: stamped.id, cards: [stamped] }] })), () => true);
assert.deepStrictEqual(w.card(back).writes, [{ key: 'ci5', value: '1+30', at: '1315' }], 'the write time survives a restart');
assert.deepStrictEqual(w.card(back).context, { aircraft: 'ARCHER 31', cas: true }, 'the CAS mark survives a restart');

assert.strictEqual(w.playtimeEnd('1+30', '1315'), '1445');
assert.strictEqual(w.playtimeEnd('25 min', '1315'), '1340');
assert.strictEqual(w.playtimeEnd('1:00', '2330'), '0030', 'playtime crosses midnight');
assert.strictEqual(w.playtimeEnd('until bingo', '1315'), '', 'text without a time gives nothing');
assert.strictEqual(w.playtimeEnd('1+30', undefined), '', 'no written time gives nothing');

const dup = w.fresh(), blankCard = w.mission(dup).cards.find((c) => c.type === 'checkIn');
blankCard.context = { aircraft: '', blank: true };
assert.ok(!('blank' in w.addCard(dup, 'checkIn', blankCard).context), 'a copy of the always-there check-in is a normal check-in');
const named = w.fresh();
w.addCard(named, 'checkIn'); w.addCard(named, 'checkIn'); w.removeCard(named, 'checkIn-2'); w.addCard(named, 'checkIn');
assert.deepStrictEqual(w.mission(named).cards.filter((c) => c.type === 'checkIn').map((c) => c.name),
  ['Aircraft check-in 1', 'Aircraft check-in 3', 'Aircraft check-in 2'], 'card names are never used twice');

console.log('workspace state passed');
