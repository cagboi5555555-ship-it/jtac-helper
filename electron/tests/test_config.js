'use strict';
const assert = require('assert');
const { Config, DEFAULTS } = require('../config');

const fresh = () => {
  const cfg = new Config('.');
  cfg.data = JSON.parse(JSON.stringify(DEFAULTS));
  return cfg;
};

const nulls = new Config('.');
nulls.data = { callsigns: null, kneeboard: null, workspace: null };
assert.doesNotThrow(() => nulls.validate());
assert.strictEqual(nulls.data.workspace.activeBrief, 'checkIn');
assert.strictEqual(nulls.data.callsigns.mine, '');
assert.strictEqual(nulls.data.kneeboard.presentation.textScale, 1);

const old = fresh();
old.data.workspace = { activeBrief: 'nineLine' };
old.validate();
assert.strictEqual(old.data.workspace.activeBrief, 'checkIn', 'an unknown brief falls back');

const legacy = fresh();
Object.assign(legacy.data, { hotkeys: { ptt: 'mouse3' }, asr: { model: 'x' }, overlay: { mode: 'overlay' },
  engine: { enabled: true }, audio: {}, flow: {}, logging: {} });
legacy.validate();
assert.deepStrictEqual(Object.keys(legacy.data).sort(), Object.keys(DEFAULTS).sort(),
  'settings from the voice versions are dropped');

const names = fresh();
names.data.callsigns = { mine: '    ', aircraft: '  EAGLE 1-1 ' };
names.validate();
assert.strictEqual(names.data.callsigns.mine, '', 'a callsign of spaces is blank');
assert.strictEqual(names.data.callsigns.aircraft, 'EAGLE 1-1', 'callsigns are trimmed');

const view = fresh();
view.data.kneeboard.presentation = { readMode: 'yes', sidebarCollapsed: true, textScale: 9 };
view.data.kneeboard.bounds = { x: 0, y: 0, width: 10, height: 10 };
view.validate();
assert.deepStrictEqual(view.data.kneeboard.presentation, { readMode: false, sidebarCollapsed: true, textScale: 2 });
assert.strictEqual(view.data.kneeboard.bounds, null, 'a tiny window size is ignored');

const small = fresh();
small.data.kneeboard.bounds = { x: 1440, y: 0, width: 480, height: 1040 };
small.validate();
assert.deepStrictEqual(small.data.kneeboard.bounds, { x: 1440, y: 0, width: 480, height: 1040 }, 'a compact window size is kept');

for (const id of require('../workspace').TYPES) {
  const c = fresh();
  c.data.workspace.activeBrief = id;
  c.validate();
  assert.strictEqual(c.data.workspace.activeBrief, id, `${id} survives a restart`);
}

{
  const fs = require('fs'), os = require('os'), path = require('path');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'jtac-config-'));
  fs.mkdirSync(path.join(dir, 'config.json'));
  let error = '';
  const locked = new Config(dir, (message) => { error = message; });
  locked.load();
  assert.ok(locked.locked && error, 'an unreadable settings file is reported and never saved over');
  assert.strictEqual(locked.patch({ startWithWindows: true }).startWithWindows, true, 'changes still apply for this session');
  assert.ok(fs.statSync(path.join(dir, 'config.json')).isDirectory());

  const other = fs.mkdtempSync(path.join(os.tmpdir(), 'jtac-config-'));
  fs.writeFileSync(path.join(other, 'config.json'), 'null', 'utf8');
  const nul = new Config(other);
  nul.load();
  assert.ok(fs.readdirSync(other).some((f) => f.startsWith('config.json.broken-')), 'a settings file that is not an object is kept aside');
}

{
  const s = fresh();
  assert.strictEqual(s.data.smart.enabled, false, 'smart check-in is off by default');
  s.data.smart = { enabled: true, ordnance: [' Hydra 70 ', '', 7], capabilities: 'x',
    roster: { ' archer 31 ': { n: 'AH-64D', o: 'Hydra 70', c: 1 }, '': { n: 'x' }, bad: 'x' } };
  s.validate();
  assert.deepStrictEqual(s.data.smart.ordnance, ['Hydra 70', '7']);
  assert.deepStrictEqual(s.data.smart.capabilities, DEFAULTS.smart.capabilities, 'a broken list falls back to the defaults');
  assert.deepStrictEqual(s.data.smart.roster, { 'ARCHER 31': { n: 'AH-64D', o: 'Hydra 70', c: '1' } }, 'roster names are cleaned');
  assert.strictEqual(s.data.smart.airframeInCallsign, true);
}

{
  const p = fresh();
  assert.strictEqual(p.data.role, 'jtac', 'everyone starts as a JTAC');
  p.data.role = 'pilot'; p.data.pilot = { jtacs: [' narco ', '', 7, 'x'.repeat(60)] };
  p.validate();
  assert.strictEqual(p.data.role, 'pilot');
  assert.deepStrictEqual(p.data.pilot.jtacs, ['NARCO', '7', 'X'.repeat(40)], 'JTAC callsigns are cleaned');
  p.data.pilot = { pill: 'no', pillAt: 'middle', alwaysListen: 1, bufferSec: 4, engine: 'turbo', keepClips: false };
  p.validate();
  assert.deepStrictEqual(p.data.pilot, { jtacs: [], pill: true, alwaysListen: false, onlyMine: true, bufferSec: 3, keepClips: false, recordingsDir: '', keys: { record: '', pick1: 'Left', pick2: 'Right' }, audioApp: '', realtime: false },
    'bad pilot settings fall back to safe defaults');
  p.data.pilot = { keys: { record: 'Mouse4', pick1: 'Ctrl+Shift+num5', pick2: 'Mouse9' } }; p.validate();
  assert.deepStrictEqual(p.data.pilot.keys, { record: 'Mouse4', pick1: 'Ctrl+Shift+num5', pick2: '' }, 'mouse buttons and combinations are kept, made-up ones dropped');
  p.data.pilot = { keys: { record: 'Alt+PageDown', pick1: 'Alt+/', pick2: 'Ctrl+Mouse4' } }; p.validate();
  assert.deepStrictEqual(p.data.pilot.keys, { record: 'Alt+PageDown', pick1: 'Alt+/', pick2: '' }, 'a mouse button takes no modifier');
  p.data.pilot = { keys: { record: 'W', pick1: 'Space', pick2: 'Up' } }; p.validate();
  assert.deepStrictEqual(p.data.pilot.keys, { record: '', pick1: '', pick2: 'Up' }, 'game and typing keys need Ctrl or Alt, or they would be taken from every app; a plain arrow is fine as a pick key (only taken while the brief shows)');
  p.data.pilot = { keys: { record: 'Left', pick1: '', pick2: '' } }; p.validate();
  assert.deepStrictEqual(p.data.pilot.keys, { record: '', pick1: 'Left', pick2: 'Right' }, 'Record never takes a plain arrow; no pick keys falls back to the arrows');
  p.data.pilot = { keys: { record: 'F9', pick1: 'F9', pick2: 'F10' } }; p.validate();
  assert.deepStrictEqual(p.data.pilot.keys, { record: 'F9', pick1: '', pick2: 'F10' }, 'a key has one job: Record keeps it');
  p.data.pilot = { keys: { record: '', pick1: 'F10', pick2: 'F10' } }; p.validate();
  assert.deepStrictEqual(p.data.pilot.keys, { record: '', pick1: 'F10', pick2: '' }, 'and Pick 1 before Pick 2');
  p.data.pilot = { audioApp: 'ts3client_win64.exe' }; p.validate();
  assert.strictEqual(p.data.pilot.audioApp, 'ts3client_win64.exe', 'an app to listen to');
  p.data.pilot = { audioApp: '..\\evil.bat' }; p.validate();
  assert.strictEqual(p.data.pilot.audioApp, '', 'only a program name');
  assert.strictEqual(p.data.checkUpdates, true, 'update checks are on by default');
  p.data.role = 'admin'; p.validate();
  assert.strictEqual(p.data.role, 'jtac', 'an unknown role falls back to JTAC');
}

console.log('config validation passed');
