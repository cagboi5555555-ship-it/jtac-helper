'use strict';
// Turns what the speech engine heard into brief values. Pure: no Electron, no files.
// Built from reviewed real clips (tests/fixtures); every rule there has a clip behind it.

const NUMBERS = { zero: 0, oh: 0, one: 1, two: 2, three: 3, tree: 3, four: 4, fower: 4, five: 5, fife: 5,
  six: 6, seven: 7, eight: 8, ait: 8, nine: 9, niner: 9 };
const LETTERS = { alpha: 'A', alfa: 'A', bravo: 'B', charlie: 'C', delta: 'D', echo: 'E', foxtrot: 'F', golf: 'G',
  hotel: 'H', india: 'I', juliet: 'J', juliett: 'J', julie: 'J', kilo: 'K', lima: 'L', mike: 'M', november: 'N',
  oscar: 'O', papa: 'P', quebec: 'Q', romeo: 'R', sierra: 'S', tango: 'T', uniform: 'U', victor: 'V',
  whiskey: 'W', xray: 'X', yankee: 'Y', zulu: 'Z' };
const LETTER = `(?:${Object.keys(LETTERS).join('|')}|(?!(?:of|at|is|in|on|to|by)\\b)[a-z]{1,2})`;
const DIR = '(?:north|south|east|west)';

const key = (s) => String(s || '').toLowerCase().replace(/[^a-z0-9]/g, '');
const cap = (s) => s.charAt(0).toUpperCase() + s.slice(1);
const tidy = (s, stops) => cap(s.replace(/\s*\|\s*/g, ', ').replace(stops ? /\s*,\s*/g : /\s*,\s*|(?<!\d)\.(?!\d)\s*/g, ', ').replace(/(?:,\s*){2,}/g, ', ').replace(/^[\s,.]+|[\s,.]+$/g, '').replace(/\s+/g, ' '));
const digits = (s) => s.replace(/\D/g, '');

// Whisper looping on noise: the same words three times running ("of the top of the top of the top")
const LOOP = /\b([a-z][\w']*[\s,]+[a-z][\w']*[\s,]+[a-z][\w']*)[\s,]+\1\b|\b([a-z][\w']*(?:[\s,]+[a-z][\w']*)?)(?:[\s,]+\2\b){2,}/;
function normalise(text) {
  return ` ${String(text || '').toLowerCase()} `
    .replace(/\b(zero|oh|one|two|three|tree|four|fower|five|fife|six|seven|eight|ait|nine|niner)\b/g, (w) => NUMBERS[w])
    .replace(/n\/a|\bn\.a\.?|\bn\s*-\s*a\b|\bna\b/g, 'n/a')
    .replace(/\b(?:again|game|gun)[\s,.-]*(?:pla[yn]|pump)\b/g, 'game plan')
    .replace(/\banaly[sz]er\b/g, 'advise ready')
    .replace(/(\d)\s*point\s*(\d)/g, (_m, a, b) => `${a}.${b}`)
    .replace(/\bx[\s-]*ray\b/g, 'xray')
    .replace(new RegExp(`\\bextra(?=[\\s,.]+(?:${Object.keys(LETTERS).join('|')})\\b)`, 'g'), 'xray')
    .replace(/\bno more\b(?![\s,.]*(?:restrictions|remarks))/g, 'no mark')
    .replace(/(?<=\d[\s,.-]*)power(?=[\s,.-]*\d)/g, '4')
    .replace(/\?/g, '.')
    .replace(/\b(?:i'?ll see you (?:next time|in the next one)|we'?ll be right back|thank you(?: very much)?|thanks? (?:you )?for watching|please subscribe)\b[.!]?/g, ' ')
    .replace(/([^.!]{8,}[.!])(?:\s*\1)+/g, (_m, s) => s)
    .split(/(?<=[.!])\s+/).filter((s) => !LOOP.test(s)).join(' ')
    .replace(/\s+/g, ' ');
}

// Where each brief starts: "advise ready for 9-line" and its mishearings ("advisory", "visor", "banana").
const MARKER = /\b(?:advis\w*|visor)\b[\s,.]*(?:ready[\s,.]*)?(?:for[\s,.]*)?([a-z0-9-]+(?:[\s-]*(?:line|plan|update))?)?|\b(game[\s-]?plan)\b|\b(negative remarks|remarks)\b/g;
function sectionOf(name, previous) {
  const n = key(name);
  if (/gameplan|plan$/.test(n)) return 'gamePlan';
  if (/^(9|nine)line/.test(n)) return 'casNineLine';
  if (/^(5|five)line/.test(n)) return 'ccaFiveLine';
  if (/remarks?$|^marks$/.test(n)) return 'remarks';
  return previous === 'intro' ? 'gamePlan' : previous === 'gamePlan' ? 'casNineLine' : previous === 'casNineLine' ? 'remarks' : null;
}
function sections(text) {
  const out = [{ type: 'intro', from: 0 }];
  for (const m of text.matchAll(MARKER)) {
    const type = sectionOf(m[1] || m[2] || m[3], out[out.length - 1].type);
    if (!type || type === out[out.length - 1].type) continue;
    out[out.length - 1].to = m.index;
    out.push({ type, from: m[3] ? m.index : m.index + m[0].length });
  }
  out[out.length - 1].to = text.length;
  return out.map((s) => ({ type: s.type, text: text.slice(s.from, s.to) }));
}

function gamePlan(text) {
  const v = {};
  const type = /\btype[\s,.]*([123])(?:[\s,.]*control)?\b|\b([123])[\s,.]*control\b/.exec(text);
  if (type) v.gp1 = `Type ${type[1] || type[2]}`;
  const method = /\bbomb[\s,.]*on[\s,.]*(target|coordinate)s?\b|\b(bot|boc)\b/.exec(text);
  if (method) v.gp2 = method[2] ? method[2].toUpperCase() : `Bomb on ${method[1]}`;
  const ask = /\b(?:re)?quest\b[\s,.]*(.+?)(?=$|\b(?:advis|visor|interval|sequence))/.exec(text);
  if (ask) v.gp3 = tidy(ask[1]);
  const ordnance = !ask && (/\b((?:(?!bomb|target|type|control)[a-z]+[\s,.]+){0,3}(?:ordnance|munitions?))\b/.exec(text) || /\b(\d+[\s,.]*(?:by|x)[\s,.]*[a-z][a-z0-9-]*)/.exec(text));
  if (ordnance) v.gp3 = tidy(ordnance[1]);
  const interval = /\b(\d+[\s-]*seconds?(?:[\s,.]*interval)?|interval[^,.]*|sequence[^,.]*)/.exec(text);
  if (interval) v.gp4 = tidy(interval[1]);
  const targets = /\b(\d+)[\s,.]*targets?\b/.exec(text);
  if (targets) v.gp5 = `${targets[1]} target${targets[1] === '1' ? '' : 's'}`;
  // whatever else was said in the game plan is the intent ("pilot discretion to neutralize enemy vehicle")
  let rest = text;
  for (const m of [type, method, ask, ordnance, interval]) if (m) rest = rest.replace(m[0], ' ');
  if (targets) rest = rest.replace(new RegExp(`(^|,)\\s*${targets[0]}\\s*(?=[,.]|$)`), '$1');
  rest = tidy(rest.replace(/\b(?:advis\w*|visor)\b[\s,.]*(?:ready[\s,.]*)?(?:for[\s,.]*)?game plan/g, ' ')
    .replace(/^[\s,.]*(?:9[\s-]*line[\s,.]*)?(?:is[\s,.]+)?(?:to[\s,.]+)?/, ''));
  if (/[a-z]{3}/i.test(rest) && Object.keys(v).length) v.gp6 = rest;  // talk with no game plan field in it is not an intent
  return v;
}

// One 9-line (or one target of it): typed fields first, then the gaps between them.
const FIELDS = [
  ['rangeBare', /\b(?:lines?[\s,.]*)?([1-9])[\s,.]*(?:through|thru)[\s,.]*([1-9])\b|\blines?(?:[\s,.]+is)?[\s,.]*([1-9])[\s,.]*(?:-|to|for|four)[\s,.]*([1-9])\b|\b(1)[\s]*-[\s]*(3)\b(?![\s-]*\d)/g],
  ['range', /\b(?:lines?[\s,.]*)?([1-9])[\s,.]*(?:through|thru|to|-)[\s,.]*([1-9])(?:[\s,.-]*([1-9]))?[\s,.-]*(n\/a|not applicable|from your (?:capture|camera)[^,.]*)/g],
  ['n1', /\b(ip|bp|initial point|battle position)[\s,.]+((?!heading|offset|distance)[a-z0-9]+)/g],
  ['n2', /(?<!attack[\s,.]*)\bheading[\s,.]*(\d{3})\b(?:[\s,.]*(?:magnetic|degrees))?(?:[\s,.]*offset[\s,.]*(left|right))?/g],
  ['n3', /\bdistance[\s,.]*(\d+(?:[.,]\d+|[\s,.]*point[\s,.]*\d+)?)[\s,.]*(nautical miles|miles|nm|kilometers|km|meters|m)?\b/g],
  ['n4', /\b(?:elevation|elev)[\s,.]*(\d(?:[\s,.-]*\d)*)[\s,.]*(feet|ft|meters|metres)?[\s,.]*(msl|hae)?(?=[\s,.]|$)/g],
  ['n4', /\b(\d(?:[\s,.-]*\d)*)[\s,.]*(feet|ft)?[\s,.]*(msl)\b/g],
  ['n6', new RegExp(`\\b((?:${Object.keys(LETTERS).join('|')})[\\s,.]+(?:${Object.keys(LETTERS).join('|')})[\\s,.]+)((?:\\d[\\s,.-]*){6,12})`, 'g')],
  ['n6', new RegExp(`\\b(?:grid|coordinates?)[\\s,.]*((?:${LETTER}[\\s,.]+){0,2})((?:\\d[\\s,.-]*){4,12})`, 'g')],
  ['n7', /\b(no mark|laser(?:[\s,.]*code)?[\s,.]*\d(?:[\s,.-]*\d){3}|laser|smoke|ir[\s,.]*(?:pointer|sparkle)|sparkle|ir|white phosphorus|wp)\b/g],
  ['n8', new RegExp(`\\b(${DIR}(?:[\\s-]*${DIR})?)[\\s,.]*(\\d(?:[\\s-]*\\d)*)[\\s,.]*(meters|metres|m|kilometers|km)?\\b|\\b(no factor|none)\\b`, 'g')],
  ['n8b', new RegExp(`\\b(\\d(?:[\\s-]*\\d)*)[\\s,.]*(meters|metres|m|kilometers|km)[\\s,.]*(${DIR}(?:[\\s-]*${DIR})?)\\b`, 'g')],
  ['n9', /\b((?:left|right)[\s,.-]*(?:hand[\s,.]*)?(?:pull|pole|poll)\w*|egress|pull|remain|push)\b/g]
];
// "correction" re-says a value: give it its keyword again so the later value wins.
// "disregard" drops what was just said. Without a line number, it is the closest field before.
const KEYWORD = /\b(elevation|grid|laser|mark|egress|pull)\b/g;
const LINE_WORD = { 4: 'elevation', 6: 'grid', 9: 'egress' };
function corrections(text) {
  let out = text.replace(/\bcorrection\b[\s,.]*(?:line[\s,.]*(\d)\b)?/g, (_m, line, at, all) => {
    const before = [...all.slice(0, at).matchAll(KEYWORD)].pop()?.[1];
    return ` ${line ? LINE_WORD[line] || '' : before || ''} `;
  });
  out = out.replace(/(\b(?:elevation|grid|laser|mark|egress|pull)\b(?:(?!\b(?:elevation|grid|laser|mark|egress|pull)\b)[\s\S])*?)\bdisregard\b/g, ' ');
  return out;
}

// "Line 1, IP Hammer. Line 2, 270 offset left ..." or "1, Hammer. 2, 270 ...": each value goes straight to its line
function numbered(text, five = false) {
  const ascending = (ms) => ms.filter((m, i) => !i || +m[1] > +ms[i - 1][1]).length === ms.length;
  let marks = [...text.matchAll(/\bline[\s,.:]*([1-9])\b(?![\s,.-]*(?:through|thru|to|for|four|-)[\s,.]*[1-9])[\s,.:]*/g)];
  if (marks.length < 3 || !ascending(marks)) marks = [...text.matchAll(/(?:^|[.;!?]\s+)([1-9])[\s,.:]+(?=[a-z0-9])/g)];
  if (marks.length < (marks[0]?.[0].includes('line') ? 3 : 4) || !ascending(marks)) return null;
  const v = {};
  marks.forEach((m, i) => {
    // "line 4, 450 feet, correction, 540 feet": what follows the last correction in a line is its value
    const n = +m[1], typedLine = five ? 0 : n, said = text.slice(m.index + m[0].length, marks[i + 1]?.index ?? text.length).split(/\bcorrection\b[\s,.]*/).pop();
    if (five && n > 5) return;
    const typed = five ? null : n === 4 ? FIELDS.find((f) => f[0] === 'n4')[1] : n === 6 ? FIELDS.filter((f) => f[0] === 'n6')[1][1] : n === 8 ? FIELDS.find((f) => f[0] === 'n8')[1] : null;
    const probe = n === 4 ? `elevation ${said}` : n === 6 ? `grid ${said}` : said;
    const hit = typed && [...probe.matchAll(new RegExp(typed.source, 'g'))].pop();  // a correction in the line: the last value wins
    let value = tidy(said);
    if (/^(n\/a|not applicable)\b/i.test(value)) value = 'N/A';
    else if (hit && n === 4) value = `${digits(hit[1])}${hit[3] ? ` ${hit[3].toUpperCase()}` : hit[2] ? ' ft' : ''}`;
    else if (hit && n === 6) { const l = hit[1].split(/[\s,.]+/).filter(Boolean).map((w) => LETTERS[w] || w.toUpperCase()).join(''), d = digits(hit[2]); value = `Grid ${l ? `${l} ` : ''}${d.slice(0, d.length / 2)} ${d.slice(d.length / 2)}`; }
    else if (hit && n === 8 && !hit[4]) value = `${cap(hit[1].replace(/[\s-]+/g, '-'))} ${digits(hit[2])} ${/^k/.test(hit[3] || '') ? 'km' : 'm'}`;
    else if (typedLine === 7) value = value.replace(/\bir\b/gi, 'IR');
    else if (typedLine === 1) value = value.replace(/\b(?:ip|bp)\b/gi, (w) => w.toUpperCase());
    if (five) value = value.replace(/\bir\b/gi, 'IR');
    if (value) v[`${five ? 'c' : 'n'}${n}`] = value;
  });
  return { values: v, unsure: [], options: {} };
}

function nineLine(raw) {
  const listed = numbered(raw);
  if (listed) return listed;
  let text = corrections(raw).replace(/\bfriendl(?:y|ies)\b|\bmarked[\s,.]*(?:by|with)\b/g, ' ');  // the row's name, said before its value
  // after the egress, the pilot's callsign starts a readback: none of it is the brief
  const egress = new RegExp(FIELDS.find((f) => f[0] === 'n9')[1].source).exec(text);
  if (egress && text.indexOf('|', egress.index) > 0) text = text.slice(0, text.indexOf('|', egress.index));
  const v = {}, spans = [], unsure = [], options = {};
  for (const [field, re] of FIELDS) {
    for (const m of text.matchAll(re)) {
      if (field === 'rangeBare') {
        const from = +(m[1] || m[3] || m[5]), to = +(m[2] || m[4] || m[6]);
        for (let n = from; n <= to; n += 1) v[`n${n}`] = v[`n${n}`] || 'N/A';
        spans.push({ field, from: m.index, to: m.index + m[0].length, lines: [from, to] });
        continue;
      } else if (field === 'range') {
        const value = m[4] === 'n/a' || m[4] === 'not applicable' ? 'N/A' : 'From your capture';
        for (let n = +m[1]; n <= +(m[3] || m[2]); n += 1) v[`n${n}`] = value;
      } else if (field === 'n1') v.n1 = `${/^(?:bp|battle)/.test(m[1]) ? 'BP' : 'IP'} ${cap(m[2])}`;
      else if (field === 'n2') v.n2 = `${m[1]}${m[2] ? `, offset ${m[2]}` : ''}`;
      else if (field === 'n3') v.n3 = `${m[1].replace(/[\s,]*point[\s,]*/, '.').replace(',', '.')} ${!m[2] || /mile|nm/.test(m[2]) ? 'nm' : /^k/.test(m[2]) ? 'km' : 'm'}`;
      else if (field === 'n4') v.n4 = `${digits(m[1])}${m[3] ? ` ${m[3].toUpperCase()}` : m[2] ? (/^m/.test(m[2]) ? ' m' : ' ft') : ''}`;
      else if (field === 'n6') {
        const letters = m[1].split(/[\s,.]+/).filter(Boolean).map((w) => LETTERS[w] || w.toUpperCase()).join('');
        const d = digits(m[2]);
        v.n6 = `Grid ${letters ? `${letters} ` : ''}${d.slice(0, d.length / 2)} ${d.slice(d.length / 2)}`;
      } else if (field === 'n7') v.n7 = cap(m[1]).replace(/\bir\b/gi, 'IR').replace(/(\d)[\s,.-]+(?=\d)/g, '$1');
      else if (field === 'n8') { if (!m[4] && !m[3] && v.n8) continue; v.n8 = m[4] ? cap(m[4]) : `${cap(m[1].replace(/[\s-]+/g, '-'))} ${digits(m[2])} ${/^k/.test(m[3] || '') ? 'km' : 'm'}`; }
      else if (field === 'n8b') { if (v.n8) continue; v.n8 = `${cap(m[3].replace(/[\s-]+/g, '-'))} ${digits(m[1])} ${/^k/.test(m[2]) ? 'km' : 'm'}`; spans.push({ field: 'n8', from: m.index, to: m.index + m[0].length }); continue; }
      else if (field === 'n9') {
        const end = text.indexOf('|', m.index) < 0 ? text.length : text.indexOf('|', m.index);  // the egress ends where the pilot starts a readback
        v.n9 = tidy(text.slice(m.index, end)); spans.push({ field, from: m.index, to: end }); break;
      }
      spans.push({ field, from: m.index, to: m.index + m[0].length });
    }
  }
  spans.sort((a, b) => a.from - b.from);
  // the description is whatever was said between the elevation and the grid
  const after4 = spans.find((s) => s.field === 'n4'), before6 = spans.find((s) => s.field === 'n6');
  if (!v.n5) {
    const from = after4 ? after4.to : Math.max(0, ...spans.filter((s) => /^range/.test(s.field)).map((s) => s.to));
    const end = before6 ? before6.from : (spans.find((s) => s.from > from)?.from ?? text.length);
    const gap = tidy(text.slice(from, end));
    if (gap) { v.n5 = gap; unsure.push('n5'); if (gap.includes(',')) options.n5 = [tidy(gap.split(',')[0]), gap]; spans.push({ field: 'n5', from, to: end }); spans.sort((a, b) => a.from - b.from); }
  }
  if (!v.n5 && spans[0]?.field === 'n4') {
    const gap = tidy(text.slice(0, spans[0].from));
    if (/[a-z]{3}/i.test(gap)) { v.n5 = gap; unsure.push('n5'); }
  }
  // anything else said between two rows belongs to the row before it ("grid VC 150 141, alpha series")
  for (let i = 0; i < spans.length; i += 1) {
    const a = spans[i], b = spans[i + 1] || { field: 'end', from: text.length };
    if (b.field === 'end' && !a.lines) continue;
    const gap = tidy(text.slice(a.to, b.from)).replace(/^-?\s*(n\/a|not applicable)$/i, '');
    if (!/[a-z]/i.test(gap) || (a.field === b.field && !a.lines)) continue;
    // "lines 4-6, target point index 1-1": what follows a bare range is the value of those lines
    if (a.lines) {
      const said = cap(gap.replace(/^-\s*\d\b[\s,]*/, ''));
      for (let n = a.lines[0]; n <= a.lines[1]; n += 1) if (v[`n${n}`] === 'N/A') { v[`n${n}`] = said; options[`n${n}`] = ['N/A', said]; if (!unsure.includes(`n${n}`)) unsure.push(`n${n}`); }
      continue;
    }
    if (/^range/.test(a.field) || !v[a.field]) continue;
    const before = v[a.field];
    v[a.field] = `${before}, ${gap.charAt(0).toLowerCase()}${gap.slice(1)}`;
    options[a.field] = [before, v[a.field]];
    if (!unsure.includes(a.field)) unsure.push(a.field);
  }
  return { values: v, unsure, options };
}

// CCA 5-line: 1 warning order, 2 friendly position / mark, 3 target location, 4 target description / mark, 5 remarks
const FIVE_ROWS = [['c2', /\b(?:my|friendly|our)[\s,.]*(?:position|location)\b/], ['c3', /\btarget[\s,.]*location\b|\bbearing\b|\bfrom[\s,.]*my[\s,.]*(?:position|mark)\b/],
  ['c4', /\btarget(?![\s,.]*location)\b|\benemy\b/], ['c5', /\b(?:remarks|restrictions|danger[\s,.]*close)\b/]];
function fiveLine(text) {
  const listed = numbered(text, true);
  if (listed) return listed;
  const v = {}, at = [];
  for (const [key, re] of FIVE_ROWS) { const m = re.exec(text); if (m) at.push({ key, from: m.index }); }
  at.sort((a, b) => a.from - b.from);
  const c1 = tidy(text.slice(0, at[0]?.from ?? text.length));
  if (/[a-z]{3}/i.test(c1)) v.c1 = c1;
  at.forEach((a, i) => { const said = tidy(text.slice(a.from, at[i + 1]?.from ?? text.length)); if (said && !v[a.key]) v[a.key] = said.replace(/\bir\b/gi, 'IR'); });
  return { values: v, unsure: [], options: {} };
}

const ORDINAL = /\b(?:first|second|third|fourth|fifth|sixth|1st|2nd|3rd|4th|5th|6th|next|final|last)(?:[\s,.]*(?:and[\s,.]*)?(?:final|last))?[\s,.]*target\b/g;
const OWN = ['n4', 'n5', 'n6'];
function targets(text) {
  const cuts = [...text.matchAll(ORDINAL)];
  if (cuts.length < 2) return [nineLine(text)];
  const each = cuts.map((m, i) => nineLine(`${i ? '' : text.slice(0, m.index)} ${text.slice(m.index + m[0].length, cuts[i + 1]?.index ?? text.length)}`));
  const shared = {}, sharedUnsure = [], sharedOptions = {};
  for (const k of new Set(each.flatMap((e) => Object.keys(e.values)))) {
    const said = new Set(each.map((e) => e.values[k]).filter(Boolean));
    if (OWN.includes(k) || said.size !== 1) continue;
    shared[k] = [...said][0];
    if (each.some((e) => e.unsure.includes(k))) sharedUnsure.push(k);
    const asked = each.find((e) => e.options[k]);
    if (asked) sharedOptions[k] = asked.options[k];
  }
  return each.map((e, i) => ({ values: { ...shared, ...e.values }, unsure: [...new Set([...e.unsure, ...sharedUnsure])],
    options: { ...(i ? {} : sharedOptions), ...Object.fromEntries(Object.entries(e.options).filter(([k]) => !(k in shared))) } }));
}

function remarks(text, me) {
  if (/negative remarks/.test(text) && !text.replace(/negative remarks/, '').replace(/[\s,.]/g, '')) return 'None';
  let out = text.replace(/negative remarks/, '').replace(/^[\s,.]*remarks\b[\s,.]*/, '').replace(/plus or minus/g, '±').replace(/\b\d(?:[\s,-]+\d)+\b/g, (m) => digits(m));
  const dc = new RegExp(`\\b(?:you are[\\s,.]*)?danger[\\s,.]*close\\b[\\s,.]*(?:initials[\\s,.]*)?((?:${Object.keys(LETTERS).join('|')})(?:[\\s,.]+(?:${Object.keys(LETTERS).join('|')}))?)?`).exec(out);
  let tail = '';
  if (dc) {
    const initials = (dc[1] || '').split(/[\s,.]+/).filter(Boolean).map((w) => `${LETTERS[w]}.`).join('');
    tail = `DANGER CLOSE${initials ? `, initials ${initials}` : ''}`;
    out = out.slice(0, dc.index) + out.slice(dc.index + dc[0].length);
  }
  // the pilot's readback after remarks starts with their own callsign
  const own = me ? new RegExp(`\\b${me.toLowerCase().replace(/[^a-z0-9]+/g, '[\\s,.-]*')}\\b[\\s\\S]*$`) : null;
  const rest = tidy(own ? out.replace(own, '') : out, true).replace(/,/g, '').replace(/\.\s+([a-z])/g, (_m, c) => `. ${c.toUpperCase()}`);
  return [rest, tail].filter(Boolean).join('. ');
}

function parse(heard, { me = '', jtacs = [] } = {}) {
  const text = normalise(heard);
  const result = { jtac: '', briefs: [] };
  const parts = sections(text);
  const intro = parts[0].text;
  result.jtac = jtacs.find((j) => key(intro).includes(key(j))) || '';
  if (!result.jtac) {
    const afterMe = me ? intro.slice(intro.indexOf(me.toLowerCase().split(' ')[0]) + me.length) : intro;
    const word = /^[\s,.\d-]*([a-z][a-z0-9 -]{1,20}?)(?=[,.]|$)/.exec(afterMe);
    if (word) result.jtac = word[1].trim().toUpperCase();
  }
  // the pilot's own words inside a brief ("BLADE 1-1, ready") are not part of it
  const mine = me ? new RegExp(`\\b${me.toLowerCase().replace(/[^a-z0-9]+/g, '[\\s,.-]*')}\\b[\\s,.]*(?:yes[\\s,.]*)?(?:ready|copy|go ahead|send it)?`, 'g') : null;
  // and the JTAC saying their own callsign again ("BLADE 1-1, NARCO, 1-3 alpha 2") is not a value either
  const theirs = jtacs.length ? new RegExp(`\\b(?:${jtacs.map((j) => j.toLowerCase().replace(/[^a-z0-9]+/g, '[\\s,.-]*')).join('|')})\\b`, 'g') : null;
  const body = (t) => { let out = mine ? t.replace(mine, ' | ') : t; if (theirs) out = out.replace(theirs, ' '); return out; };
  const NINE_START = /\b(?:lines?[\s,.]*[1-9][\s,.]*(?:through|thru|-|to)[\s,.]*[1-9]|[1-9][\s,.]*(?:through|thru)[\s,.]*[1-9]|elevation|grid)\b|\b\d(?:[\s,.-]*\d)*[\s,.]*(?:feet|ft)?[\s,.]*msl\b|(?:^|[.;!?]\s+)(?:line[\s,.:]*)?1[\s,.:]+(?=[a-z])/;
  if (!parts.some((p) => p.type === 'casNineLine')) {
    const i = parts.findIndex((p) => (p.type === 'gamePlan' || p.type === 'intro') && NINE_START.test(p.text));
    if (i >= 0) {
      const at = NINE_START.exec(parts[i].text), before = parts[i].text.slice(0, at.index);
      const plan = parts[i].type === 'gamePlan' || /\btype[\s,.]*[123]\b|\bbomb[\s,.]*on\b/.test(before);
      parts.splice(i, 1, { type: plan ? 'gamePlan' : 'intro', text: before }, { type: 'casNineLine', text: parts[i].text.slice(at.index) });
    }
  }
  let nines = [];
  for (const part of parts) {
    if (part.type === 'gamePlan') result.briefs.push({ type: 'gamePlan', values: gamePlan(body(part.text)), unsure: [] });
    else if (part.type === 'casNineLine') {
      nines = targets(body(part.text)).map((t, i, all) => ({ type: 'casNineLine', ...t, ...(all.length > 1 ? { target: i + 1, of: all.length } : {}) }));
      result.briefs.push(...nines);
    } else if (part.type === 'ccaFiveLine') {
      nines = [{ type: 'ccaFiveLine', ...fiveLine(body(part.text)) }];
      result.briefs.push(...nines);
    } else if (part.type === 'remarks') for (const nine of nines) nine.values[nine.type === 'ccaFiveLine' ? 'c5' : 'n10'] = remarks(part.text, me);
  }
  return result;
}

module.exports = { parse, normalise };
