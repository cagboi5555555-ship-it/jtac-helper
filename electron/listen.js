'use strict';
// Pilot mode: what a recording turns into. The speech engine is not wired in yet, so a stop
// returns SAMPLE (the BLADE 1-1 / NARCO clip); `fill` is the part that stays.
// shortcut: SAMPLE stands in for speech-to-text + parser, replace once enough clips are reviewed.

const LABELS = ['Game plan', '9-line', '5-line', 'Other'];

const SAMPLE = {
  jtac: 'NARCO',
  heard: 'BLADE 1-1, NARCO, advise ready for game plan. Type 2 control, bomb on target, request high angle, guns, ' +
    'strafe. Advise ready for 9-line. 1 through 3 N/A. Elevation 380 MSL. Enemy squad-sized element. Grid VC 150 141. ' +
    'No mark. East 50 meters. Left pull, back to the overhead following engagement. Advise ready for remarks. ' +
    'Final attack direction north-south or reciprocal. You are danger close, Juliet Mike.',
  briefs: [
    { type: 'gamePlan', values: { gp1: 'Type 2', gp2: 'Bomb on target', gp3: 'High angle, guns, strafe' } },
    { type: 'casNineLine', unsure: ['n9'], values: {
      n1: 'N/A', n2: 'N/A', n3: 'N/A', n4: '380 MSL', n5: 'Enemy squad-sized element', n6: 'Grid VC 150 141',
      n7: 'No mark', n8: 'East 50 m', n9: 'Left pull, back to the overhead following engagement',
      n10: 'Final attack direction north-south or reciprocal. DANGER CLOSE, initials J.M.' } }
  ]
};

function fill(workspace, board, result, jtac, stamp) {
  const made = [];
  for (const brief of result.briefs) {
    const card = workspace.addCard(board, brief.type);
    if (!card) continue;
    card.name = `${jtac || result.jtac || 'JTAC'} ${card.name.replace(/ \d+$/, '')} ${stamp}`.slice(0, 60);
    card.context = { ...card.context, mine: jtac || result.jtac || '' };
    for (const [key, value] of Object.entries(brief.values)) workspace.edit(card, key, value);
    card.undoStack = [];
    made.push({ id: card.id, unsure: brief.unsure || [] });
  }
  return made;
}

module.exports = { LABELS, SAMPLE, fill };
