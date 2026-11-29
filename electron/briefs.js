'use strict';
const row = (key, number, label, placeholder = '', kind = 'text') => ({ key, number, label, placeholder, kind });

const BUILTIN = {
  checkIn: {
    id: 'checkIn', short: 'Check-in', title: 'Aircraft check-in', group: 'Close air support',
    description: 'Copy the aircraft’s MNPOPCA check-in',
    hail: '{aircraft}, {controller}, send your check-in.',
    rows: [
      row('ci1', 'M', 'Mission number', 'ATO mission number, or as fragged', 'number'),
      row('ci2', 'N', 'Number and type', 'e.g. 2 × F-16'),
      row('ci3', 'P', 'Position and altitude', 'e.g. 20 nm north of Ford, block 20-21'),
      row('ci4', 'O', 'Ordnance', 'Weapons, laser codes, fuzing'),
      row('ci5', 'P', 'Playtime', 'Time on station, e.g. 25 min or 1+30'),
      row('ci6', 'C', 'Capabilities', 'FAC(A), sensors, VDL code, Link 16, SITREP'),
      row('ci7', 'A', 'Abort code', 'Briefed code, or none')
    ]
  },
  situation: {
    id: 'situation', short: 'Sit update', title: 'Situation update', group: 'Close air support',
    description: 'The TEFACHR situation update',
    hail: '{aircraft}, {controller}, situation update.',
    rows: [
      row('sit1', 'T', 'Threat', 'As briefed, or what has changed; time of last SAFIRE'),
      row('sit2', 'E', 'Enemy situation', 'Size, number, activity, protection'),
      row('sit3', 'F', 'Friendly situation', 'Size, number, activity, protection; friendly grids to avoid'),
      row('sit4', 'A', 'Artillery / indirect fire', 'Assets, location, callsign, frequency, status'),
      row('sit5', 'C', 'Clearance authority', 'Who holds brief, mark and control authority'),
      row('sit6', 'H', 'Hazards', 'Weather, towers, wires, minimum safe altitude'),
      row('sit7', 'R', 'Remarks & restrictions', 'Ordnance restrictions, your capabilities, calls required')
    ]
  },
  gamePlan: {
    id: 'gamePlan', short: 'Game plan', title: 'Game plan', group: 'Close air support',
    description: 'Type of control and method of attack, sent before the 9-line or 5-line',
    hail: '{aircraft}, {controller}, advise ready for game plan.',
    rows: [
      row('gp1', '1', 'Type of control', 'Type 1 · Type 2 · Type 3'),
      row('gp2', '2', 'Method of attack', 'Bomb on target (BOT) · bomb on coordinate (BOC)'),
      row('gp3', '3', 'Ordnance / effects', 'Weapons, fuze, profile; e.g. guns, high angle'),
      row('gp4', '4', 'Interval / sequence', 'Spacing and order; e.g. 30 s, lead then -2'),
      row('gp5', '5', 'Targets', 'How many, who hits what; e.g. 2: -1 Alpha, -2 Bravo'),
      row('gp6', 'R', 'Intent / remarks', 'Commander’s intent, anything else')
    ]
  },
  casNineLine: {
    id: 'casNineLine', short: '9-line', title: 'CAS 9-line', group: 'Close air support',
    description: 'Type 1–3 attack brief for fixed- and rotary-wing CAS',
    hail: '{aircraft}, {controller}, 9-line.',
    rows: [
      row('n1', '1', 'IP / BP', 'e.g. IP HAMMER, or BP GOLF'),
      row('n2', '2', 'Heading / offset', 'Magnetic, IP/BP to target, e.g. 270, offset left'),
      row('n3', '3', 'Distance', 'IP to target in nm, or BP to target in m'),
      row('n4', '4', 'Target elevation', 'Feet MSL'),
      row('n5', '5', 'Target description', 'What it is, how many, posture'),
      row('n6', '6', 'Target location', 'Grid, lat/long, or reference point', 'location'),
      row('n7', '7', 'Mark type / terminal guidance', 'Laser + code, WP, IR pointer, or none'),
      row('n8', '8', 'Friendlies', 'Direction and distance from the target, e.g. South 800 m'),
      row('n9', '9', 'Egress', 'Direction, altitude, and where to'),
      row('n10', 'R', 'Remarks & restrictions', 'FAH, laser-to-target line, danger close, TOT, ACAs, threats')
    ]
  },
  ccaFiveLine: {
    id: 'ccaFiveLine', short: '5-line', title: 'CCA 5-line', group: 'Close air support',
    description: 'Close combat attack brief for attack helicopters; CCA is not CAS',
    hail: '{aircraft}, {controller}, 5-line.',
    rows: [
      row('c1', '1', 'Observer / warning order', 'Type of control, method of attack, ordnance'),
      row('c2', '2', 'Friendly location / mark', 'My position ___, marked by ___'),
      row('c3', '3', 'Target location', 'Bearing and range, reference point, or grid', 'location'),
      row('c4', '4', 'Target description / mark', 'Target ___, marked by ___'),
      row('c5', '5', 'Remarks / restrictions', 'Attack direction, ACAs, danger close, TOT')
    ]
  },
  lzBrief: {
    id: 'lzBrief', short: 'HLZ BRIEF M', title: 'HLZ BRIEF M', group: 'Air movement',
    description: 'Mozano’s brief for bringing a helicopter into a landing zone',
    hail: '{aircraft}, {controller}, HLZ brief.',
    rows: [
      row('lz1', '1', 'LZ location', 'LZ grid location', 'location'),
      row('lz2', '2', 'LZ mark', 'A panels · B pyro · C smoke · D other'),
      row('lz3', '3', 'LZ is / hazards', 'Flat or sloped to the N/E/S/W; powerlines, trees, buildings'),
      row('lz4', '4', 'Enemy situation', 'N no enemy · P possible · E enemy present · X escort required; P and up: direction, distance, type'),
      row('lz5', '5', 'Friendly situation', 'Direction, distance, type'),
      row('lz6', '6', 'Remarks', 'Say when inbound, ingress / egress, souls on board, no readback required')
    ]
  },
  lzBriefA: {
    id: 'lzBriefA', short: 'HLZ BRIEF A', title: 'HLZ BRIEF A', group: 'Air movement',
    description: 'Axe’s brief for bringing a helicopter into a landing zone',
    hail: '{aircraft}, {controller}, HLZ brief.',
    rows: [
      row('ax1', '1', 'HLZ location', 'HLZ name and grid; offset from a known point if the grid is hard to find', 'location'),
      row('ax2', '2', 'HLZ marker type', 'What the pilot will see: smoke (colour on request), IR strobe, panels, chemlight, lights'),
      row('ax3', '3', 'Obstacles / hazards', 'Wires, towers, trees, slope, dust or brownout, loose debris; direction from the HLZ'),
      row('ax4', '4', 'Friendly sitrep', 'Where friendlies are from the HLZ (direction, distance), how they are marked, security posture'),
      row('ax5', '5', 'Enemy sitrep', 'GREEN no enemy (N) · ORANGE enemy expected or possible (P) · RED enemy present (E, X if escort needed); then direction, distance, type'),
      row('ax6', '6', 'Remarks & restrictions', 'Ingress and egress directions, landing heading, wind, time on the ground, restrictions')
    ]
  },

  lzBriefN: {
    id: 'lzBriefN', short: 'HLZ BRIEF N', title: 'HLZ BRIEF N', group: 'Air movement',
    description: 'Nick’s brief for bringing a helicopter into a landing zone',
    hail: '{aircraft}, {controller}, HLZ brief.',
    rows: [
      row('nk1', '1', 'HLZ location + name', 'Name, grid / elevation, size (feet), marked by', 'location'),
      row('nk2', '2', 'Landing heading / direction', 'Approach from, depart to'),
      row('nk3', '3', 'Formation', 'Trail, echelon L/R, online'),
      row('nk4', '4', 'Winds', 'Dir / speed; call it when the pilot says 30 seconds out'),
      row('nk5', '5', 'Chalk', 'Chalk, PAX #, door load, marking'),
      row('nk6', '6', 'Hazards', 'Obstructions, terrain (brownout, pinnacle, etc)'),
      row('nk7', '6', 'Enemy (SALTA)', 'GREEN no enemy · ORANGE enemy expected · RED enemy contact; then SALTA')
    ]
  },

  frpBrief: {
    id: 'frpBrief', short: 'FRP brief', title: 'FRP brief', group: 'Air movement',
    description: 'Fast rope point: site, threats and marking',
    hail: '{aircraft}, {controller}, FRP brief.',
    rows: [
      row('fr1', '1', 'Identification', 'FRP name and grid', 'location'),
      row('fr2', '2', 'Approach / departure', 'Approach direction, departure direction, preferred aircraft heading and position'),
      row('fr3', '3', 'Site', 'Ground beneath the aircraft, clearance around the point, rooftop / open area / roadway, obstacles to the hover'),
      row('fr4', '4', 'Threats', 'Enemy activity, known weapons, air-defense threat, friendly locations'),
      row('fr5', '5', 'Marking', 'Smoke, IR, lights, panels, other agreed marking'),
      row('fr6', '6', 'Remarks / restrictions', 'Number of personnel, aircraft limitations, wind and weather, approach / hover restrictions, special considerations')
    ]
  },

  callForFire: {
    id: 'callForFire', short: 'Call for fire', title: 'Call for fire', group: 'Fires',
    description: 'Artillery or mortar fire mission; send lines 1–3, then 4–5',
    hail: '{aircraft}, this is {controller}, fire mission, over.',
    rows: [
      row('ff1', '1', 'Warning order', 'Adjust fire (grid unsure) · fire for effect (sure of grid) · suppress · immediate suppression'),
      row('ff2', '2', 'Target location', 'Grid (8 digits best) · polar: direction in mils + distance · shift from a known point', 'location'),
      row('ff3', '3', 'Target description', 'What, how many, in the open or dug in; e.g. 6 infantry in the open'),
      row('ff4', '4', 'Method of engagement', 'Danger close if friendlies within 600 m · HE / smoke / illum · fuze'),
      row('ff5', '5', 'Method of fire and control', 'When ready (default) · at my command · time on target'),
      row('ff6', '+', 'Adjust', 'Direction in mils first · correct as you see it: left / right, add / drop · bracket 400, 200, 100, 50, then fire for effect'),
      row('ff7', '+', 'End of mission', 'End of mission, then what happened; e.g. 4 enemy down, target destroyed')
    ]
  },

  medevac: {
    id: 'medevac', short: 'MEDEVAC', title: 'MEDEVAC 9-line', group: 'Medical',
    description: '9-line MEDEVAC request (ATP 4-02.2); MIST follows the 9-line',
    hail: 'This is {controller}, MEDEVAC request.',
    rows: [
      row('m1', '1', 'Pickup location', 'Grid or description of the pickup site', 'location'),
      row('m2', '2', 'Frequency / callsign / suffix', 'Frequency at the pickup site, callsign, suffix'),
      row('m3', '3', 'Patients by precedence', 'A urgent · B urgent-surgical · C priority · D routine · E convenience'),
      row('m4', '4', 'Special equipment', 'A none · B hoist · C extraction · D ventilator'),
      row('m5', '5', 'Patients by type', 'L litter · A ambulatory'),
      row('m6', '6', 'Security of pickup site', 'N no enemy · P possible · E enemy · X armed escort'),
      row('m7', '7', 'Method of marking', 'A panels · B pyro · C smoke · D none · E other'),
      row('m8', '8', 'Nationality / status', 'A US mil · B US civ · C non-US mil · D non-US civ · E EPW'),
      row('m9', '9', 'CBRN contamination', 'C chemical · B biological · R radiological · N nuclear'),
      row('m10', '+', 'MIST, sent after the 9-line', 'Mechanism · injuries · signs · treatment')
    ]
  }
};

const CARD_NAMES = {
  checkIn: 'Aircraft check-in', situation: 'Situation update', gamePlan: 'Game plan', casNineLine: '9-line target', ccaFiveLine: '5-line target',
  lzBrief: 'HLZ BRIEF M', lzBriefA: 'HLZ BRIEF A', lzBriefN: 'HLZ BRIEF N', frpBrief: 'FRP brief', callForFire: 'Call for fire', medevac: 'MEDEVAC'
};
const KINDS = ['text', 'number', 'location'];
const MAX_ROWS = 30;
const MAX_BRIEFS = 40;

const BRIEFS = {};
const IDS = [];
const NAMES = {};
let custom = {};
const retired = {};

const text = (value, max) => (typeof value === 'string' ? value.trim().slice(0, max) : '');

function sanitizeRows(rawRows, base, seq) {
  const used = new Set();
  const rows = [];
  let next = seq;
  for (const raw of Array.isArray(rawRows) ? rawRows.slice(0, MAX_ROWS) : []) {
    if (!raw || typeof raw !== 'object') continue;
    const label = text(raw.label, 60);
    if (!label) continue;
    let key = typeof raw.key === 'string' && /^[A-Za-z][\w-]{0,19}$/.test(raw.key) ? raw.key : '';
    if (key && (used.has(key) || (!base?.some((r) => r.key === key) && !/^x\d+$/.test(key)))) key = '';
    if (!key) do { next += 1; key = `x${next}`; } while (used.has(key));
    used.add(key);
    const number = text(raw.number, 4) || String(rows.length + 1);
    rows.push({ key, number, label, placeholder: text(raw.placeholder, 160),
      kind: KINDS.includes(raw.kind) ? raw.kind : 'text' });
    const n = /^x(\d+)$/.exec(key);
    if (n) next = Math.max(next, Number(n[1]));
  }
  return { rows, seq: next };
}

function sanitize(raw) {
  const out = {};
  const briefs = raw && typeof raw === 'object' && raw.briefs && typeof raw.briefs === 'object' ? raw.briefs : {};
  for (const [id, def] of Object.entries(briefs).slice(0, MAX_BRIEFS)) {
    if (!/^[\w-]{1,60}$/.test(id) || !def || typeof def !== 'object') continue;
    const base = BUILTIN[id];
    const title = text(def.title, 60);
    if (!title) continue;
    const { rows, seq } = sanitizeRows(def.rows, base?.rows, Number.isSafeInteger(def.seq) ? def.seq : 0);
    if (!rows.length) continue;
    out[id] = { id, title, short: text(def.short, 14) || title.slice(0, 14),
      description: text(def.description, 120), hail: text(def.hail, 200), rows, seq };
  }
  return out;
}

function apply(raw) {
  custom = sanitize(raw);
  for (const key of Object.keys(BRIEFS)) delete BRIEFS[key];
  for (const key of Object.keys(NAMES)) delete NAMES[key];
  IDS.length = 0;
  for (const [id, base] of Object.entries(BUILTIN)) {
    const mine = custom[id];
    BRIEFS[id] = mine ? { ...base, title: mine.title, short: mine.short, hail: mine.hail,
      description: mine.description || base.description, rows: mine.rows, edited: true } : base;
    NAMES[id] = mine && mine.title !== base.title ? mine.title : CARD_NAMES[id];
  }
  for (const [id, mine] of Object.entries(custom)) {
    if (BUILTIN[id]) continue;
    BRIEFS[id] = { ...mine, group: 'My briefs', custom: true };
    NAMES[id] = mine.title;
  }
  IDS.push(...Object.keys(BRIEFS));
}

function save(def) {
  const next = { ...custom, [def.id]: def };
  const clean = sanitize({ briefs: next });
  if (!clean[def.id]) return null;
  apply({ briefs: clean });
  return custom[def.id];
}

function drop(id) {
  if (!custom[id]) return false;
  if (BUILTIN[id]) retired[id] = custom[id].seq;
  const next = { ...custom };
  delete next[id];
  apply({ briefs: next });
  return true;
}

function newId(title) {
  const slug = text(title, 30).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '') || 'brief';
  let n = 1;
  while (BRIEFS[`my-${slug}-${n}`]) n += 1;
  return `my-${slug}-${n}`;
}

const seqOf = (id) => Math.max(custom[id]?.seq || 0, retired[id] || 0);

const stored = () => ({ version: 1, briefs: custom });

apply({});

function rowsFor(id) {
  return BRIEFS[id] ? BRIEFS[id].rows : [];
}

module.exports = { BRIEFS, IDS, NAMES, BUILTIN, rowsFor, apply, save, drop, seqOf, newId, stored };
