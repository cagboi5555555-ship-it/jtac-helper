'use strict';
const assert = require('assert');
const w = require('../workspace');
const { SAMPLE, fill } = require('../listen');

const board = w.fresh();
const made = fill(w, board, SAMPLE, 'NARCO', '1402');
const cards = made.map((m) => w.mission(board).cards.find((c) => c.id === m.id));
assert.deepStrictEqual(cards.map((c) => c.type), ['gamePlan', 'casNineLine'], 'a recording makes a game plan and a 9-line');
assert.strictEqual(cards[1].name, 'NARCO 9-line target 1402', 'cards are named after the JTAC and the time');
assert.strictEqual(w.valueOf(cards[1], 'n6'), 'Grid VC 150 141');
assert.strictEqual(cards[1].context.mine, 'NARCO', 'the JTAC fills the controller callsign');
assert.deepStrictEqual(made[1].unsure, ['n9'], 'unsure rows come back for marking');
assert.ok(!cards[0].undoStack.length, 'a filled card starts with a clean undo history');
console.log('listen passed');
