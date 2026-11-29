'use strict';
// Pilot mode: turns what was heard into cards. SAMPLE_HEARD is a real transcript (BLADE 1-1 / NARCO),
// used by the tests and the mock speech engine.
const { parse } = require('./parse');

const LABELS = ['Game plan', '9-line', '5-line', 'Other'];

const SAMPLE_HEARD = 'BLADE 1-1, NARCO. Advisory game plan, type 2 control, bomb on target, quest, high angle, gun, straight. ' +
  'Advisory for 9-line. Lines 1 through 3, NA, elevation, 3-8-0, MSL, enemy squad, says element, grid, victor, charlie, ' +
  '1-5-0-1-4-1, no mark, east, 50 meters, left, pull back to the bird, follow engagement, advisory for marks. Final, attack ' +
  'direction, north-south, reciprocal, you are danger, close, Julie, Mike. BLADE 1-1.';

function fill(workspace, board, result, jtac, stamp) {
  const made = [];
  const who = result.jtac || jtac || 'JTAC';
  const plan = result.briefs.find((b) => b.type === 'gamePlan' && Object.keys(b.values).length);
  let attacks = result.briefs.filter((b) => b.type === 'casNineLine' || b.type === 'ccaFiveLine');
  if (plan && !attacks.length) { attacks = [{ type: 'casNineLine', values: {}, unsure: [] }]; result.briefs.push(attacks[0]); }
  if (plan) for (const a of attacks) a.values = { ...plan.values, ...a.values };
  let set = '';
  for (const brief of result.briefs.filter((b) => !(b === plan && attacks.length))) {
    if (!Object.keys(brief.values).length) continue;
    const card = workspace.addCard(board, brief.type);
    if (!card) continue;
    card.name = `${who} · ${stamp}${brief.target ? ` · ${brief.target}/${brief.of}` : ''}`;
    card.context = { ...card.context, mine: who };
    if (brief.target) { set = set || card.id; Object.assign(card.context, { set, target: brief.target }); }
    for (const [key, value] of Object.entries(brief.values)) workspace.edit(card, key, value);
    card.undoStack = [];
    made.push({ id: card.id, unsure: brief.unsure || [], options: brief.options || {} });
  }
  return made;
}

module.exports = { LABELS, SAMPLE_HEARD, parse, fill };
