'use strict';
// Real clips (faster-whisper large-v3-turbo transcripts, reviewed by ear) plus hand-made edge cases.
const assert = require('assert');
const { parse } = require('../parse');

const ctx = { me: 'BLADE 1-1', jtacs: ['NARCO'] };
const brief = (r, type) => r.briefs.find((b) => b.type === type)?.values || {};

const clips = [
  { name: 'fast controller, danger close',
    heard: 'BLADE 1-1, NARCO. Advisory game plan, type 2 control, bomb on target, quest, high angle, gun, straight. Advisory for 9-line. Lines 1 through 3, NA, elevation, 3-8-0, MSL, enemy squad, says element, grid, victor, charlie, 1-5-0-1-4-1, no mark, east, 50 meters, left, pull back to the bird, follow engagement, advisory for marks. Final, attack direction, north-south, reciprocal, you are danger, close, Julie, Mike. BLADE 1-1.',
    gamePlan: { gp1: 'Type 2', gp2: 'Bomb on target' },
    nine: { n1: 'N/A', n2: 'N/A', n3: 'N/A', n4: '380 MSL', n6: 'Grid VC 150 141', n7: 'No mark', n8: 'East 50 m' },
    remarks: ['DANGER CLOSE, initials J.M.', 'north-south'] },
  { name: 'background radio, lines 4-6 from your capture',
    heard: 'NARCO, visor, game plan. 2 control, bomb on target, quest guns, visor, banana. Lines 1 through 3, NA, lines 4 through 6, from your capture, no mark. West, 100 meters, right pull of the overhead, following engagement, negative remarks.',
    gamePlan: { gp1: 'Type 2', gp2: 'Bomb on target', gp3: 'Guns' },
    nine: { n1: 'N/A', n3: 'N/A', n4: 'From your capture', n6: 'From your capture', n7: 'No mark', n8: 'West 100 m', n9: 'Right pull of the overhead, following engagement' },
    remarks: ['None'] },
  { name: 'gunfire, no factor',
    heard: 'BLADE 1-1. NARCO. Game plan, type 2 control, bomb on target, quest 1 by mark at A2, instantaneous fusing. Advise ready for 9-line. 1-2-3 NA, elevation, 3-3-0 MSL, enemy squats as element, command, suppression, grid, victor charlie, 1-5-3, 1-4-2, no mark, no factor, left pull, lower, following.',
    gamePlan: { gp1: 'Type 2', gp2: 'Bomb on target' },
    nine: { n1: 'N/A', n2: 'N/A', n3: 'N/A', n4: '330 MSL', n6: 'Grid VC 153 142', n7: 'No mark', n8: 'No factor' } }
,
  { name: 'other voices on the net, fast, 1 through 3 without N/A',
    heard: "BLADE 1-1, NARCO. Advisory game plan, type 2 control, bomb on target, quest 2 by mark, 82's, instantaneous fusing. Advisory for 9-line. 1 through 3, elevation, 376, MSL, 2 by enemy, buildings, grid, victor, charlie, 150, 141, alpha series, no mark, west, 400 meters, left pull to the overhead, following engagement. Advisory for marks. Request final attack direction east-west. Intent is to limit collateral to the Bravo series.",
    gamePlan: { gp1: 'Type 2', gp2: 'Bomb on target' },
    nine: { n1: 'N/A', n3: 'N/A', n4: '376 MSL', n6: 'Grid VC 150 141, alpha series', n7: 'No mark', n8: 'West 400 m', n9: 'Left pull to the overhead, following engagement' },
    remarks: ['Request final attack direction east-west', 'Intent is to limit'] },
  { name: 'game plan misheard, pilot reply inside, lines 4-6 from a target point',
    heard: 'BLADE 1-1. NARCO. Advisory again, play. BLADE 1-1. Bomb on target. Pilot discretion to neutralize enemy vehicle. Advisory for 9-line. BLADE 1-1, ready. 1-3-N-A. Lines 4-6. Target point. Index. 1-1. Enemy vehicle. No mark. North. 800 meters. Remain overhead. Follow engagement. Negative remarks.',
    gamePlan: { gp2: 'Bomb on target', gp6: 'Pilot discretion to neutralize enemy vehicle' },
    nine: { n1: 'N/A', n2: 'N/A', n3: 'N/A', n7: 'No mark', n8: 'North 800 m', n9: 'Remain overhead, follow engagement' },
    remarks: ['None'] }
];
for (const c of clips) {
  const r = parse(c.heard, ctx);
  assert.strictEqual(r.jtac, 'NARCO', `${c.name}: JTAC`);
  for (const [k, v] of Object.entries(c.gamePlan)) assert.strictEqual(brief(r, 'gamePlan')[k], v, `${c.name}: ${k}`);
  for (const [k, v] of Object.entries(c.nine)) assert.strictEqual(brief(r, 'casNineLine')[k], v, `${c.name}: ${k}`);
  for (const part of c.remarks || []) assert.ok((brief(r, 'casNineLine').n10 || '').includes(part), `${c.name}: remarks has ${part}, got ${brief(r, 'casNineLine').n10}`);
}
assert.ok(/enemy squad/i.test(brief(parse(clips[0].heard, ctx), 'casNineLine').n5), 'the description is what sits between elevation and grid');
assert.deepStrictEqual(parse(clips[0].heard, ctx).briefs.find((b) => b.type === 'casNineLine').unsure, ['n5'], 'a gap-filled row is marked unsure');
assert.ok(/gun/i.test(brief(parse(clips[0].heard, ctx), 'gamePlan').gp3), 'what was requested lands in ordnance');

// edge cases the clips have not shown yet
const spoken = parse('Hawg 2-1, Voodoo, advise ready for 9-line. Line 1 IP Hammer. Elevation 1 2 5 0 feet. Two trucks. Grid one two three four five six. Laser code 1688. South 800 meters. Egress east to Hammer.', { me: 'HAWG 2-1', jtacs: [] });
assert.strictEqual(spoken.jtac, 'VOODOO', 'an unknown JTAC is taken from after your callsign');
assert.strictEqual(brief(spoken, 'casNineLine').n4, '1250 ft', 'spoken digits and feet');
assert.strictEqual(brief(spoken, 'casNineLine').n6, 'Grid 123 456', 'a grid without letters');
assert.strictEqual(brief(spoken, 'casNineLine').n7, 'Laser code 1688');
assert.strictEqual(brief(spoken, 'casNineLine').n8, 'South 800 m');
assert.ok(/east to hammer/i.test(brief(spoken, 'casNineLine').n9), 'egress keeps where to');
const fixed = (heard) => brief(parse(`BLADE 1-1, NARCO, advise ready for 9-line. ${heard}`, ctx), 'casNineLine');
assert.strictEqual(fixed('Elevation 380 MSL, correction, 420 MSL. Grid 123456.').n4, '420 MSL', 'correction replaces the value just said');
assert.strictEqual(fixed('Elevation 380 MSL. Grid victor charlie 150 141. Correction, line 6, victor charlie 150 151.').n6, 'Grid VC 150 151', 'correction with a line number');
assert.strictEqual(fixed('Grid 111 222, correction, grid 111 333.').n6, 'Grid 111 333', 'a repeated keyword after correction');
assert.strictEqual(fixed('Elevation 380 MSL. Laser code 1688, disregard. No mark.').n7, 'No mark', 'disregard drops what was just said');
assert.strictEqual(fixed('Elevation 380 MSL. Grid 123 456. I say again, grid 123 456.').n6, 'Grid 123 456', 'a repeat changes nothing');
assert.deepStrictEqual(parse('', ctx).briefs, [], 'nothing heard gives nothing, never made-up values');
assert.deepStrictEqual(parse("We'll be right back.", ctx).briefs, [], 'what Whisper makes up over silence fills nothing');
assert.deepStrictEqual(parse('I need one time for the board. I have got one time, you copy.', ctx).briefs, [], 'chatter without a brief fills nothing');
const five = brief(parse(clips[4].heard, ctx), 'casNineLine');
assert.ok(/^target point/i.test(five.n4) && five.n4 === five.n6, `lines 4-6 take what follows them, got ${five.n4}`);
assert.ok(!/blade|ready/i.test(Object.values(five).join(' ')), 'the pilot reply is not in the brief');
assert.strictEqual(brief(parse(clips[0].heard, ctx), 'gamePlan').gp6, undefined, 'type 2 control leaves nothing behind for intent');
// clip 16:58: other aircraft, "gameplay", "1 through 3, alpha 2", x-ray, "power" for four, push, "advise ready for marks"
const voodoo = parse("One flight, voodoo 2 -6, advise ready for, gameplay. Type 3 control, bomb on target, commander's intent is to neutralize a mechanized force within an enemy controlled compound, advise ready for, 9 -line, one through 3, alpha 2, elevation, 3, 3 feet MSL, enemy mechanized force, grid, x -ray, foxtrot, 0, 0, power, 1, 2, 1, no mark, no factor, push, alpha 2, follow engagement, advise ready for, marks. Final attack heading, 1, 8, 0, plus or minus 4, 5.", { me: 'VOODOO 2-6', jtacs: [] });
const vn = brief(voodoo, 'casNineLine'), vg = brief(voodoo, 'gamePlan');
assert.deepStrictEqual([vg.gp1, vg.gp2], ['Type 3', 'Bomb on target']);
assert.ok(/neutralize a mechanized force/i.test(vg.gp6), `intent, got ${vg.gp6}`);
assert.deepStrictEqual([vn.n1, vn.n3, vn.n4, vn.n6, vn.n7, vn.n8], ['Alpha 2', 'Alpha 2', '33 MSL', 'Grid XF 004 121', 'No mark', 'No factor']);
assert.ok(/enemy mechanized force/i.test(vn.n5), `description, got ${vn.n5}`);
assert.ok(/^push, alpha 2/i.test(vn.n9), `push is the egress, got ${vn.n9}`);
assert.strictEqual(vn.n10, 'Final attack heading 180 ± 45');

// clip 17:01: four targets in one 9-line, game plan intent before the hail, Whisper repeating itself at the end
const four = parse('Intent for the following game plan, 9 -line, is to eliminate four targets as a flight. Dissemination of targets will be per flight lead discretion and require readbacks from flight lead only. Advise ready for game plan? Blade 1 -1. Yes, ready. Type 3 control, bomb on target, lowest collateral ordnance. Expect four separate elevations and grids for lines 4 and 6. Advise ready for 9 -line? Blade 1 -1. One through 3, Alpha 2. First target, elevation, 1, 5 feet MSL. Enemy technical, grid, X -ray, Foxtrot, 006 -127. Second target, elevation, 1, 6 feet MSL. Enemy mounted MG on building 202, grid, X -ray, Foxtrot, 005 -126. Third target, enemy BRDM in the open, elevation, 1, 5 feet MSL, grid, X -ray, Foxtrot, 004 -127. Fourth and final target, elevation, 1, 2 feet MSL, MTLB, grid, X -ray, Foxtrot, 005 -127. No mark, no factor, remain Alpha 2, following engagement. Advise ready for marks? Go for Blade 1 -line. Final attack heading, 1 -8 -0, plus or minus 3 -0. Final attack heading, 1 -8 -0, plus or minus 3 -0. Final attack heading, 1 -8 -0, plus or minus 3 -0. I\'ll see you next time.', ctx);
const t = four.briefs.filter((b) => b.type === 'casNineLine');
assert.strictEqual(t.length, 4, 'one brief per target');
assert.deepStrictEqual(t.map((b) => b.values.n4), ['15 MSL', '16 MSL', '15 MSL', '12 MSL']);
assert.deepStrictEqual(t.map((b) => b.values.n6), ['Grid XF 006 127', 'Grid XF 005 126', 'Grid XF 004 127', 'Grid XF 005 127']);
assert.ok(/technical/i.test(t[0].values.n5) && /building 202/i.test(t[1].values.n5) && /brdm/i.test(t[2].values.n5) && /mtlb/i.test(t[3].values.n5), 'each target keeps its own description');
for (const b of t) {
  assert.deepStrictEqual([b.values.n1, b.values.n7, b.values.n8, b.target, b.of], ['Alpha 2', 'No mark', 'No factor', b.target, 4], 'rows said once are shared');
  assert.ok(/^remain alpha 2/i.test(b.values.n9), `remain is the egress, got ${b.values.n9}`);
  assert.ok(/final attack heading 180 ± 30$/i.test(b.values.n10), `remarks said once, got ${b.values.n10}`);
}
const fg = brief(four, 'gamePlan');
assert.deepStrictEqual([fg.gp1, fg.gp2, fg.gp3, fg.gp5], ['Type 3', 'Bomb on target', 'Lowest collateral ordnance', '4 targets']);
assert.ok(/^eliminate 4 targets as a flight/i.test(fg.gp6) && !/advise|ready|blade|yes/i.test(fg.gp6), `intent, got ${fg.gp6}`);
assert.strictEqual(fixed('Elevation 380 MSL. Grid 123 456. Final attack heading 180.').n4, '380 MSL', 'one "final" alone is not a second target');
const asked = parse(clips[0].heard, ctx).briefs.find((b) => b.type === 'casNineLine').options;
assert.deepStrictEqual(asked.n5, ['Enemy squad', 'Enemy squad, says element'], 'a guessed description offers the short and the long reading');
assert.deepStrictEqual(brief(parse(clips[4].heard, ctx), 'casNineLine') && parse(clips[4].heard, ctx).briefs.find((b) => b.type === 'casNineLine').options.n4[0], 'N/A', 'a range filled from what followed can still be N/A');
// real engine output: "9-9" for 9-line, bare "1-3 alpha 2", the JTAC repeating their callsign, Whisper looping at the end
const real = parse("Advise ready for game plan? Blade 1 -1. NARCO. Type 3 control, bomb on target. Advise ready for 9 -9? Blade 1 -1. NARCO. 1 -3, Alpha 2. NARCO. First target, elevation, 1 -5 feet MSL, enemy technical, grid, X -ray, Foxtrot, 006, 127. Second target, elevation, 1 -6 feet MSL, truck, grid, X -ray, Foxtrot, 005, 126. No mark, no factor, remain Alpha 2, follow engagement, advisory for marks. Final attack heading, 1 -8 -0, plus or minus 3 -0. So, now you see, when you can see, what's going on at the top of the top of the top?", ctx);
const rt = real.briefs.filter((b) => b.type === 'casNineLine');
assert.deepStrictEqual(rt.map((b) => [b.values.n1, b.values.n3, b.values.n4]), [['Alpha 2', 'Alpha 2', '15 MSL'], ['Alpha 2', 'Alpha 2', '16 MSL']], 'bare 1-3 with what follows');
assert.ok(rt.every((b) => b.values.n10 === 'Final attack heading 180 ± 30'), `a loop is dropped, got ${rt[0].values.n10}`);
assert.ok(!/narco/i.test(JSON.stringify(real.briefs.map((b) => b.values))), 'the JTAC callsign is not a value');
assert.deepStrictEqual(parse('BLADE 1-1, NARCO. Game plan, type 2, no mark, no mark, no mark, no mark.', ctx).briefs.some((b) => /mark/i.test(JSON.stringify(b.values))), false, 'looping words are dropped');
assert.strictEqual(brief(parse('Visor, again plan, type 2, bomb on target. Advise ready for 9-line. Lines 1 through 3, n/a, no mark.', ctx), 'casNineLine').n7, 'No mark', '"again plan" is the game plan');
assert.strictEqual(fixed('Elevation 380 MSL. Grid 123 456, target point index 1-1.').n1, undefined, 'a 1-1 is not lines 1-3');
assert.ok(/^right pole, overhead/i.test(fixed('Elevation 380 MSL. Grid 123 456. No mark, west, 100 meters, right pole, overhead, follow engagement.').n9), 'right pole is right pull');
// a real Record from a friend (screenshot): the 9-line ran on inside the game plan, unheard "advise ready for 9-line"
const run = parse('BLADE 1-1, NARCO, advise ready for game plan. Type 2, bomb on target, high angle gun strength, otherwise, every game plan, lines 1 through 3 from overhead, 5 -1, MSL, 1 by house, break, xray echo 2 -2, 9, 1 -8 -8. No more, friendlies, north -east, 5 -0 -0. Left -hand, pullback, third overhead, following engagement, no more restrictions', ctx);
const rn = brief(run, 'casNineLine'), rg = brief(run, 'gamePlan');
assert.ok(rn, 'the 9-line is found inside the game plan');
assert.deepStrictEqual([rg.gp1, rg.gp2], ['Type 2', 'Bomb on target']);
assert.ok(!/msl|xray|overhead/i.test(rg.gp6 || ''), `the 9-line is not in the intent, got ${rg.gp6}`);
assert.deepStrictEqual([rn.n1, rn.n4, rn.n6, rn.n7, rn.n8], ['From overhead', '51 MSL', 'Grid XE 229 188', 'No mark', 'North-east 500 m']);
assert.ok(/1 by house/i.test(rn.n5), `description, got ${rn.n5}`);
assert.ok(/^left -?hand, pullback/i.test(rn.n9), `egress, got ${rn.n9}`);
// a friend's real Record (report 2026-11-29 21:03): both hails misheard as "gun pump", "extra echo", "IR sparkle"
const gp = parse('Copy that, just wait a second. RL -4 -2, NARCO, advisor, ready for gun pump. Type 3, bomb on target, high angle gunshot, advisor, ready for gun pump. Lines, 1 -3 -3, from overhead, 5, MSL, one by enemy house, grid, extra echo, 229 -188, marked by IR sparkle, friendlies, northeast, 1 -0 -0 -0 -0, egress, left hand pullback to the overhead, not much restrictions. RL -4 -1 -0 -0 -0 -0 -0 -0 -0 -0.', { me: 'OUTLAW 4-2', jtacs: ['NARCO'] });
const gn = brief(gp, 'casNineLine'), gg = brief(gp, 'gamePlan');
assert.ok(gn, 'misheard hails still give a 9-line');
assert.deepStrictEqual([gg.gp1, gg.gp2], ['Type 3', 'Bomb on target']);
assert.deepStrictEqual([gn.n1, gn.n4, gn.n6, gn.n7], ['From overhead', '5 MSL', 'Grid XE 229 188', 'IR sparkle']);
assert.ok(/enemy house/i.test(gn.n5), `description, got ${gn.n5}`);
assert.ok(/^northeast 10000 m$/i.test(gn.n8), `friendlies, got ${gn.n8}`);
assert.ok(/^egress, left hand pullback/i.test(gn.n9), `egress, got ${gn.n9}`);
const noHail = brief(parse('Type 2, bomb on target. Lines 1 through 3 N/A. Elevation 300 MSL, truck, grid 123 456. No mark.', ctx), 'casNineLine');
assert.deepStrictEqual([noHail.n1, noHail.n4, noHail.n7], ['N/A', '300 MSL', 'No mark'], 'no hail heard at all still gives a 9-line');
assert.deepStrictEqual(parse('Advise when ready, copy.', ctx).briefs.filter((b) => Object.keys(b.values).length), [], 'an advise in chatter fills nothing');
// a friend's Record on 3.3.1 (report 2026-11-29 21:13): "lines 1 for 3", "lines 4 to 6", "niner" for 9-line, no grid word
const fr = brief(parse('OUTLAW 4 -2, NARCO, advise ready for, game plan, type 3, bomb on target, hydras, 10 for the shark, is for sure question, advise ready for, niner, lines 1 for 3, from velvet, lines 4 to 6, index point, hotel, mike, air, friendlies, no factor, egress, left hand pullback, to the overhead, following engagement, no rush, restrictions.', { me: 'OUTLAW 4-2', jtacs: ['NARCO'] }), 'casNineLine');
assert.deepStrictEqual([fr.n1, fr.n3], ['From overhead', 'From overhead'], `'from velvet' is 'from overhead' (the pilot confirmed), got ${fr.n1}`);
assert.ok(/^IP, HM, air$/.test(fr.n4) && fr.n4 === fr.n6, `lines 4 to 6 take IP HM (Hotel Mike 1), got ${fr.n4}`);
assert.strictEqual(fr.n8, 'No factor');
assert.ok(/^egress, left hand pullback/i.test(fr.n9), `egress, got ${fr.n9}`);
assert.ok(!/velvet/i.test(fr.n5 || ''), `lines 1-3 stay out of the description, got ${fr.n5}`);
// the same Record through the real-time engine: "analyzer for game pump", "analyzer for Nana", "line is 4 to 6"
const fr2 = brief(parse('Okay, analyzer for game pump. Outlaw 4 -2, NARCO, analyzer for game pump. Type 3, bomb on target, hydras, temperature of the shark is for short pressure on, analyzer for Nana. Line 1 through 3, bomb on target, line is 4 to 6, index point, hold time, mic, air, friendlies, no factor, egress, left hand pull back to the overhead, following engagement, no rush restrictions.', { me: 'OUTLAW 4-2', jtacs: ['NARCO'] }), 'casNineLine');
assert.ok(/^IP, hold time, mic, air$/.test(fr2.n4), `lines 4 to 6, got ${fr2.n4}`);
assert.strictEqual(fr2.n8, 'No factor');
assert.ok(!/line 1|index/i.test(fr2.n1 || ''), `lines 1-3 keep their own value, got ${fr2.n1}`);
// the usual ways a 9-line is read out (found missing in the audit)
const hawg = { me: 'HAWG 1-1', jtacs: ['VIPER'] };
const num = brief(parse('Hawg 1-1, Viper, advise ready for 9-line. Line 1, IP Hammer. Line 2, 270, offset left. Line 3, 6.5 nautical miles. Line 4, 450 feet. Line 5, two trucks in the open. Line 6, grid NB 123 456. Line 7, laser 1688. Line 8, south 800. Line 9, egress north to Hammer. Remarks, final attack heading 360.', hawg), 'casNineLine');
assert.deepStrictEqual([num.n1, num.n2, num.n3, num.n4, num.n5, num.n6, num.n7, num.n8, num.n9], ['IP hammer', '270, offset left', '6.5 nautical miles', '450 ft', '2 trucks in the open', 'Grid NB 123 456', 'Laser 1688', 'South 800 m', 'Egress north to hammer'], 'line 1 ... line 9');
const bare = brief(parse('Hawg 1-1, Viper, 9-line. One, Hammer. Two, 270 offset left. Three, 6 point 5. Four, 450. Five, two trucks. Six, NB 123 456. Seven, laser 1688. Eight, south 800 meters. Nine, egress north.', hawg), 'casNineLine');
assert.deepStrictEqual([bare.n1, bare.n4, bare.n5, bare.n6, bare.n8, bare.n9], ['Hammer', '450', '2 trucks', 'Grid NB 123 456', 'South 800 m', 'Egress north'], 'one ... nine');
const plain = brief(parse('Hawg 1-1, Viper, advise ready for 9-line. IP Hammer, heading 270, offset left, distance 6.5. Elevation 450 feet, two trucks, grid NB 123 456, laser 1688, friendlies south 800 meters, egress north back to Hammer.', hawg), 'casNineLine');
assert.deepStrictEqual([plain.n1, plain.n2, plain.n3, plain.n4, plain.n5, plain.n6], ['IP Hammer', '270, offset left', '6.5 nm', '450 ft', '2 trucks', 'Grid NB 123 456'], 'IP, heading, distance without line numbers');
assert.strictEqual(fixed('Elevation 380 MSL, 2 trucks. Laser 1688.').n5, '2 trucks', 'the description is not doubled when no grid follows');
assert.strictEqual(fixed('Elevation 380 MSL, truck, grid 123 456. No mark. Final attack heading 180.').n2, undefined, 'an attack heading is not line 2');
assert.strictEqual(bare.n3, '6.5', '6 point 5 is 6.5');
assert.strictEqual(num.n10, 'Final attack heading 360', 'the word remarks is not part of the remarks');
// 5-lines were recognised but never filled (audit)
const fiveOf = (t) => parse(t, hawg).briefs.find((b) => b.type === 'ccaFiveLine')?.values || {};
const f1 = fiveOf('Hawg 1-1, Viper, advise ready for 5-line. Line 1, Viper, type 2, bomb on target. Line 2, my position grid 123 456, marked by strobe. Line 3, target location, from my position bearing 270, 800 meters. Line 4, enemy squad in the treeline, marked by IR pointer. Line 5, danger close, attack north to south.');
assert.deepStrictEqual([f1.c1, f1.c2, f1.c3, f1.c4, f1.c5], ['Type 2, bomb on target', 'My position grid 123 456, marked by strobe', 'From my position bearing 270, 800 meters', 'Enemy squad in the treeline, marked by IR pointer', 'Danger close, attack north to south'], 'numbered 5-line');
const f2 = fiveOf('Hawg 1-1, Viper, advise ready for 5-line. Viper, fire for effect. My position marked by green smoke. Target location bearing 090, 300 meters. Target, two technicals, marked by IR pointer. Remarks, danger close, initials J M.');
assert.ok(/fire for effect/i.test(f2.c1) && /green smoke/i.test(f2.c2) && /bearing 090/i.test(f2.c3) && /technicals/i.test(f2.c4) && /danger close/i.test(f2.c5), `5-line by its words, got ${JSON.stringify(f2)}`);
const rb = brief(parse('Hawg 1-1, Viper, advise ready for 9-line. Lines 1 through 3 N/A. Elevation 380 MSL, truck, grid 123 456. No mark. South 800 meters. Egress left pull. Hawg 1-1, readback, 380 MSL, grid 123 456, south 800.', hawg), 'casNineLine');
assert.strictEqual(rb.n9, 'Egress left pull', `the pilot's readback is not part of the egress, got ${rb.n9}`);
assert.strictEqual(rb.n4, '380 MSL');
assert.strictEqual(fixed('Elevation 380 MSL, truck, grid 123 456. Laser code 1 6 8 8. South 800 meters.').n7, 'Laser code 1688', 'a laser code said digit by digit');
assert.strictEqual(fixed('Elevation 380 MSL, truck, grid 123 456. No mark. Friendlies 800 meters south. Egress east.').n8, 'South 800 m', 'distance before direction');
const gpOf = (t) => brief(parse(t, hawg), 'gamePlan');
const g1 = gpOf('Hawg 1-1, Viper, advise ready for game plan. Type 1 control, bomb on coordinate, 2 by GBU-12, 30 second interval, 2 targets, lead takes north, intent destroy the mortar team.');
assert.deepStrictEqual([g1.gp3, g1.gp4, g1.gp5], ['2 by gbu-12', '30 second interval', '2 targets'], 'ordnance, interval and targets');
assert.ok(!/gbu|interval|2 targets/i.test(g1.gp6) && /mortar team/i.test(g1.gp6), `intent keeps only the intent, got ${g1.gp6}`);
assert.strictEqual(gpOf('Hawg 1-1, Viper, game plan. Type 3, BOT, request guns, 1 target.').gp5, '1 target', 'one target is singular');
assert.strictEqual(brief(parse('Hawg 1-1, Viper, 9-line. Line 1, IP Hammer. Line 2, 270. Line 3, 6 miles. Line 4, 450 feet, correction, 540 feet. Line 5, truck. Line 6, grid 123 456.', hawg), 'casNineLine').n4, '540 ft', 'a correction inside a numbered line');
assert.strictEqual(fixed('Elevation 120 meters, truck, grid 123 456.').n4, '120 m', 'elevation in meters keeps its unit');
assert.strictEqual(fixed('Elevation 300 feet, truck, grid 123 456, no mark, friendlies none.').n8, 'None', 'friendlies none');
const noCall = parse('Copy that, just wait a second. RL -4 -2, NARCO, advisor, ready for gun pump. Type 3, bomb on target, advisor, ready for gun pump. Lines, 1 -3 -3, from overhead, 5, MSL, one by enemy house, grid, extra echo, 229 -188, marked by IR sparkle, egress, left hand pullback to the overhead. RL -4 -1 -0 -0 -0 -0.');
assert.strictEqual(noCall.jtac, 'NARCO', `no callsign set: the JTAC comes after the pilot's callsign, got ${noCall.jtac}`);
assert.ok(!/rl|-0/i.test(brief(noCall, 'casNineLine').n9), `no callsign set: the readback is cut, got ${brief(noCall, 'casNineLine').n9}`);
assert.strictEqual(parse('Viper 1-1, this is Narco, advise ready for 9-line.').jtac, 'NARCO', "'this is' before the JTAC");
assert.strictEqual(parse('Viper 1-1 flight, Narco, advise ready for 9-line.').jtac, 'NARCO', 'flight after the callsign');
assert.strictEqual(parse('Copy, 2 -1, Narco, 9 line.').jtac, 'NARCO', 'copy is not a JTAC');
assert.strictEqual(fixed('Elevation 250 feet, truck, grid 123 456. Friendlies south 1 kilometer.').n8, 'South 1 km', 'a singular unit');
assert.strictEqual(brief(parse('Hawg 1-1, Viper, 9-line. IP Dodge, 090, 5.5. 300 MSL. Mortar team. Grid 123 456. No mark.', hawg), 'casNineLine').n4, '300 MSL', 'heading and distance stay out of the elevation');
{ const w = brief(parse('Hawg 1-1, Viper, 9 line, 1 through 3 N/A, 400 feet MSL, sniper, grid 111 222, mark white phosphorus, friendlies north 300 meters.', hawg), 'casNineLine'); assert.deepStrictEqual([w.n6, w.n7], ['Grid 111 222', 'White phosphorus'], 'mark is the row name'); }
{ const d = brief(parse('Hawg 1-1, Viper, 9-line. IP Dodge, 090, 5.5. 300 MSL. Mortar team. Grid 123 456.', hawg), 'casNineLine'); assert.deepStrictEqual([d.n1, d.n2, d.n3, d.n4], ['IP Dodge', '090', '5.5 nm', '300 MSL'], 'a 9-line without advise ready: IP, heading and distance said bare'); }
assert.strictEqual(brief(parse('Hawg 1-1, Viper, 9-line. IP Dodge, 300 MSL, truck, grid 123 456.', hawg), 'casNineLine').n2, undefined, 'an MSL elevation is not a heading');
{ const b = brief(parse("Hog 1-1, Viper, advise when ready for 9-line. IP Chevy, 1-8-0, 7 nautical miles. Elevation 4-5-0 feet. Single tank. Grid Kilo Lima 4-5-6-7-8-9. Laser, 1-6-8-8. Friendlies 3 kilometers north. Egress back to Chevy.", hawg), 'casNineLine'); assert.deepStrictEqual(["n1","n2","n3"].map((k) => b[k]), ["IP Chevy","180","7 nm"], "heading said digit by digit after the IP"); }
{ const b = brief(parse("Hawg 1-1, Viper, advise ready for 9-line. From Bravo Papa Tango, 2 7 0, 3,000 meters. 120 meters MSL. Infantry in the tree line. 12S VK 345 678. IR pointer. Friendlies west 500. Egress east, angels 12. How copy.", hawg), 'casNineLine'); assert.deepStrictEqual(["n1","n2","n3","n4","n5","n6","n9"].map((k) => b[k]), ["BP Tango","270","3000 m","120 m MSL","Infantry in the treeline","Grid 12S VK 345 678","Egress east, angels 12"], "bravo papa, tree line, MGRS, how copy"); }
{ const b = brief(parse("Hawg 1-1, Viper, advise ready 9-line. Lines 1 to 3, N.A. Line 4, 600 feet. Line 5, two trucks. Line 6, Mike Golf 12345 67890. Line 7, no mark. Line 8, south 2 klicks. Line 9, egress north.", hawg), 'casNineLine'); assert.deepStrictEqual(["n6","n8"].map((k) => b[k]), ["Grid MG 12345 67890","South 2 km"], "klicks, numbered grid with letters"); }
{ const b = brief(parse("Hawg 1-1, Viper, advise ready for 9 line. Elevation 230 feet MSL. Target, a mortar position. Location grid 334 556. Mark, red smoke. Friendlies, 800 meters southwest. Egress, left pull.", hawg), 'casNineLine'); assert.deepStrictEqual(["n5","n6","n7"].map((k) => b[k]), ["A mortar position","Grid 334 556","Red smoke"], "row names said before values, coloured smoke"); }
{ const b = brief(parse("Hawg 1-1, Viper, advise ready for 9-line. Line one, I.P. Hammer. Line two, heading two seven zero. Line three, six point five. Line four, elevation is four five zero feet. Line five, a truck. Line six, the grid is November Bravo one two three four five six. Line seven, no mark. Line eight, friendlies are south eight hundred meters. Line nine, egress is north.", hawg), 'casNineLine'); const want = {"n1":"IP hammer","n2":"270","n3":"6.5","n4":"450 ft","n6":"Grid NB 123 456","n8":"South 800 m","n9":"Egress north"}; assert.deepStrictEqual(Object.keys(want).map((k) => b[k]), Object.values(want), "numbered lines in spoken words"); }
{ const b = brief(parse("Hawg 1-1, Viper, advise ready for 9-line. I-P Hammer, heading 270, distance 6 miles. Elevation 450. Truck. Grid NB 123456. No mark. Friendlies south 800. Egress north to Hammer.", hawg), 'casNineLine'); const want = {"n1":"IP Hammer","n2":"270","n3":"6 nm"}; assert.deepStrictEqual(Object.keys(want).map((k) => b[k]), Object.values(want), "I-P"); }
{ const b = brief(parse("Hawg 1-1, Viper, advise ready for 9-line. Lines 1 through 3 from your current position. Elevation niner zero feet MSL. Two vehicles. Grid 987 654. Mark by smoke. Friendlies west 1.5 kilometers. Egress right turn to the south.", hawg), 'casNineLine'); const want = {"n8":"West 1.5 km","n7":"Smoke"}; assert.deepStrictEqual(Object.keys(want).map((k) => b[k]), Object.values(want), "a distance with a point"); }
{ const b = brief(parse("Hawg 1-1 Viper advise ready for nine line lines one through three not applicable four hundred feet MSL building with a sniper grid five five five six six six no mark friendlies east one kilometer egress west", hawg), 'casNineLine'); const want = {"n4":"400 MSL","n5":"Building with a sniper","n6":"Grid 555 666","n8":"East 1 km"}; assert.deepStrictEqual(Object.keys(want).map((k) => b[k]), Object.values(want), "no punctuation, hundreds in words"); }
assert.strictEqual(fixed('Elevation 350 feet, truck, grid 123 456. No mark. Friendlies 800 meters to the south.').n8, 'South 800 m', 'distance, then to the direction');
{ const b = brief(parse('Hawg 1-1, Viper, advise ready for 9-line. Lines 1 through 3 N/A. Elevation 300 feet MSL. Truck. Grid 123 456. Laser target line 090. Laser code 1688. Friendlies south 600 meters. Egress north. Advise ready for remarks. Final attack heading 180.', hawg), 'casNineLine'); assert.deepStrictEqual([b.n7, b.n10], ['Laser code 1688', 'LTL 090. Final attack heading 180'], 'the laser target line goes to the remarks, not the mark'); }
{ const f = fiveOf("Hawg 1-1, Viper, five line. Warning order, adjust fire. Friendly location, grid 123 456, marked by IR strobe. Target location, 300 meters north of my position. Target description, sniper in the building, marked by IR pointer. Remarks, attack heading east to west."); assert.deepStrictEqual([f.c1, f.c2, f.c3, f.c4, f.c5], ["Adjust fire","Grid 123 456, marked by IR strobe","300 meters north of my position","Sniper in the building, marked by IR pointer","Attack heading east to west"], "a 5-line without advise ready, row names said"); }
{ const f = fiveOf("Hawg 1-1, Viper, 5-line. Fire for effect. From my position, bearing 1-8-0, 400 meters. Enemy team in the treeline. Remarks, egress north."); assert.deepStrictEqual([f.c1, f.c2, f.c3, f.c4, f.c5], ["Fire for effect",undefined,"From my position, bearing 180, 400 meters","Enemy team in the treeline","Egress north"], "from my position is the target location"); }
assert.strictEqual(fiveOf('Hawg 1-1, Viper, advise ready for 5 line. My position the compound. Target 200 meters east. Danger close, my initials Juliet Mike.').c5, 'DANGER CLOSE, initials J.M.', 'my initials');
{ const r = parse('Dustoff 2-1, this is Viper, 9-line medevac request. Line 1, grid 123 456. Line 2, 35.5, Viper. Line 3, 1 Alpha, 1 Bravo. Line 4, none. Line 5, 2 litter. Line 6, no enemy troops. Line 7, smoke. Line 8, US military. Line 9, flat open field.', { me: 'DUSTOFF 2-1', jtacs: ['VIPER'] });
  assert.ok(!r.briefs.some((b) => b.type === 'casNineLine' && Object.keys(b.values).length), 'a MEDEVAC 9-line never fills the CAS 9-line');
  const m = r.briefs.find((b) => b.type === 'medevac').values; assert.deepStrictEqual([m.m1, m.m2, m.m5, m.m9], ['Grid 123 456', '35.5, viper', '2 litter', 'Flat open field'], 'the MEDEVAC lines'); }
{ const b = brief(parse('Hawg 1-1, Viper, advise ready for 9-line. Hammer, 270, 6.5. 450 feet. Two trucks. NB 123 456. Laser 1688. South 800. Egress north to Hammer.', hawg), 'casNineLine');
  assert.deepStrictEqual([b.n1, b.n2, b.n3, b.n4, b.n5, b.n6, b.n7, b.n8], ['IP Hammer', '270', '6.5 nm', '450 ft', '2 trucks', 'Grid NB 123 456', 'Laser 1688', 'South 800 m'], 'a 9-line read as bare values, the usual way'); }
{ const t = 'Hawg 1-1, Viper. Hammer, 270, 6 miles. 450 feet. Truck. 123 456. No mark. South 800. Egress north.';
  assert.strictEqual(parse(t, hawg).briefs.length, 0, 'no brief named and no label: nothing');
  assert.strictEqual(brief(parse(t, { ...hawg, hint: '9-line' }), 'casNineLine').n6, 'Grid 123 456', 'the label the pilot tapped makes it a 9-line'); }
assert.strictEqual(parse('Narco. Advise ready for 9-line. Elevation 380 MSL, truck, grid 123 456.', { me: 'BLADE 1-1' }).jtac, 'NARCO', 'the JTAC is found when the callsign of the pilot is not said');
console.log('parse passed');
