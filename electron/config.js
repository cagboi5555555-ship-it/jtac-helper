'use strict';

const fs = require('fs');
const path = require('path');
const { TYPES: BRIEF_IDS, DEFAULT_TYPE } = require('./workspace');

// a global shortcut takes its key from every app, so keys games and typing use (letters, digits, space, arrows, symbols) need Ctrl or Alt
const ARROW = /^(?:Left|Right|Up|Down)$/;
const KEY = /^(?:(?:Ctrl|Alt|Shift)\+){0,3}(?:F(?:[1-9]|1[0-9]|2[0-4])|num[0-9]|num(?:add|sub|mult|div|dec)|Insert|Home|End|PageUp|PageDown)$|^(?:Ctrl|Alt)\+(?:(?:Ctrl|Alt|Shift)\+){0,2}(?:[A-Z0-9]|Space|Up|Down|Left|Right|[`=[\];',./\\-])$|^(?:Middle|Mouse4|Mouse5)$/;
const DEFAULTS = {
  version: 1,
  callsigns: { mine: '', aircraft: '' },
  kneeboard: { bounds: null,
    presentation: { readMode: false, textScale: 1, sidebarCollapsed: false } },
  workspace: { activeBrief: DEFAULT_TYPE },
  startWithWindows: false,
  checkUpdates: true,
  setupDone: false,
  role: 'jtac',
  pilot: { jtacs: [], pill: true, alwaysListen: false, onlyMine: true, bufferSec: 3, keepClips: true, recordingsDir: '', keys: { record: '', pick1: 'Left', pick2: 'Right' }, audioApp: '', realtime: false },
  smart: { enabled: false, airframeInCallsign: true, ordnance: ['Hydra 70', '30 mm M230', 'AGM-114'],
    capabilities: ['Laser', 'IR pointer', 'FLIR'], roster: {} }
};

const validBounds = (b) => isObject(b) && ['x', 'y', 'width', 'height'].every((k) => Number.isFinite(b[k])) &&
  b.width >= 300 && b.height >= 300;

const words = (list, max) => (Array.isArray(list) ? list : [])
  .map((v) => String(v ?? '').trim().slice(0, 40)).filter(Boolean).slice(0, max);

function writeDurable(file, text) {
  const fd = fs.openSync(file, 'w');
  try { fs.writeSync(fd, text, null, 'utf8'); fs.fsyncSync(fd); } finally { fs.closeSync(fd); }
}

function isObject(v) {
  return v !== null && typeof v === 'object' && !Array.isArray(v);
}

function merge(base, override) {
  const out = JSON.parse(JSON.stringify(base));
  for (const key of Object.keys(isObject(override) ? override : {})) {
    if (['__proto__', 'prototype', 'constructor'].includes(key)) continue;
    const value = override[key];
    if (isObject(value) && isObject(base[key])) out[key] = merge(base[key], value);
    else if (value !== undefined) out[key] = isObject(value) ? merge({}, value) : JSON.parse(JSON.stringify(value));
  }
  return out;
}

class Config {
  constructor(dir, onError) {
    this.dir = dir;
    this.file = path.join(dir, 'config.json');
    this.data = JSON.parse(JSON.stringify(DEFAULTS));
    this.onError = typeof onError === 'function' ? onError : () => {};
  }

  load() {
    let raw = null;
    try {
      raw = fs.readFileSync(this.file, 'utf8');
    } catch (err) {
      if (err.code !== 'ENOENT') this.readOnly(err.message);
      this.data = JSON.parse(JSON.stringify(DEFAULTS));
      this.validate();
      return this.data;
    }

    try {
      const parsed = JSON.parse(raw.replace(/^﻿/, ''));
      if (!isObject(parsed)) throw new Error('not a settings object');
      this.data = merge(DEFAULTS, parsed);
    } catch (err) {
      const backup = this.file + `.broken-${Date.now()}`;
      try {
        fs.writeFileSync(backup, raw, 'utf8');
      } catch (writeErr) {
        this.readOnly(writeErr.message);
      }
      console.error(`[config] unparseable (${err.message}); kept a copy at ${backup}`);
      this.data = JSON.parse(JSON.stringify(DEFAULTS));
    }
    this.validate();
    return this.data;
  }

  validate() {
    if (!isObject(this.data)) this.data = merge(DEFAULTS, {});
    const d = this.data;
    if (!isObject(d.callsigns)) d.callsigns = merge(DEFAULTS.callsigns, {});
    if (!isObject(d.kneeboard)) d.kneeboard = merge(DEFAULTS.kneeboard, {});
    if (!isObject(d.workspace)) d.workspace = merge(DEFAULTS.workspace, {});
    for (const key of Object.keys(d)) if (!(key in DEFAULTS)) delete d[key];
    d.callsigns.mine = (String(d.callsigns.mine ?? '').trim() || DEFAULTS.callsigns.mine).slice(0, 40);
    d.callsigns.aircraft = (String(d.callsigns.aircraft ?? '').trim()
      || DEFAULTS.callsigns.aircraft).slice(0, 40);
    d.startWithWindows = d.startWithWindows === true;
    d.role = d.role === 'pilot' ? 'pilot' : 'jtac';
    d.checkUpdates = d.checkUpdates !== false;
    d.setupDone = d.setupDone === true;
    const p = isObject(d.pilot) ? d.pilot : {};
    d.pilot = { jtacs: words(p.jtacs, 10).map((v) => v.toUpperCase()), pill: p.pill !== false,
      alwaysListen: p.alwaysListen === true,
      onlyMine: p.onlyMine !== false, bufferSec: [3, 10, 30, 60].includes(p.bufferSec) ? p.bufferSec : 3,  // 15 was the old default: it becomes 3
      keepClips: p.keepClips !== false,
      recordingsDir: typeof p.recordingsDir === 'string' && p.recordingsDir.length < 500 ? p.recordingsDir : '',
      realtime: p.realtime === true,
      audioApp: typeof p.audioApp === 'string' && /^[\w .()+-]{1,80}\.exe$/i.test(p.audioApp) ? p.audioApp : '',
      // the pick keys are only taken while the pill shows a brief, so plain arrows are fine there
      keys: Object.fromEntries(['record', 'pick1', 'pick2'].map((k) => [k, KEY.test(p.keys?.[k]) || (k !== 'record' && ARROW.test(p.keys?.[k])) ? p.keys[k] : ''])) };
    const k = d.pilot.keys;  // one key, one job
    if (k.pick1 === k.record) k.pick1 = '';
    if (k.pick2 === k.record || k.pick2 === k.pick1) k.pick2 = '';
    if (!k.pick1 && !k.pick2) Object.assign(k, { pick1: 'Left', pick2: 'Right' });
    const presentation = isObject(d.kneeboard.presentation) ? d.kneeboard.presentation : {};
    d.kneeboard.presentation = {
      readMode: presentation.readMode === true,
      sidebarCollapsed: presentation.sidebarCollapsed === true,
      textScale: Number.isFinite(presentation.textScale) ? Math.max(0.75, Math.min(2, presentation.textScale)) : 1
    };
    if (!validBounds(d.kneeboard.bounds)) d.kneeboard.bounds = null;

    if (!BRIEF_IDS.includes(d.workspace.activeBrief)) d.workspace.activeBrief = DEFAULT_TYPE;
    const smart = isObject(d.smart) ? d.smart : {};
    const roster = {};
    for (const [name, entry] of Object.entries(isObject(smart.roster) ? smart.roster : {}).slice(-300)) {
      const key = String(name).trim().toUpperCase().slice(0, 40);
      if (!key || !isObject(entry)) continue;
      roster[key] =
        Object.fromEntries(['n', 'o', 'c'].map((k) => [k, String(entry[k] ?? '').slice(0, 300)]));
    }
    d.smart = { enabled: smart.enabled === true, airframeInCallsign: smart.airframeInCallsign !== false,
      ordnance: Array.isArray(smart.ordnance) ? words(smart.ordnance, 30) : [...DEFAULTS.smart.ordnance],
      capabilities: Array.isArray(smart.capabilities) ? words(smart.capabilities, 30) : [...DEFAULTS.smart.capabilities],
      roster };
  }

  readOnly(reason) {
    console.error('[config] unreadable, not saving:', reason);
    this.locked = true;
    this.onError(`Settings could not be read, so changes are not saved: ${reason}`);
  }

  save() {
    this.validate();
    if (this.locked) return true;
    try {
      fs.mkdirSync(this.dir, { recursive: true });
      const tmp = path.join(this.dir, `.config.${process.pid}.tmp`);
      writeDurable(tmp, JSON.stringify(this.data, null, 2));
      fs.renameSync(tmp, this.file);
    } catch (err) {
      console.error('[config] save failed:', err.message);
      this.onError(err.message);
      return false;
    }
    this.onError('');
    return true;
  }

  patch(partial) {
    const previous = this.data;
    this.data = merge(this.data, partial || {});
    this.lastSaveOK = this.save();
    if (!this.lastSaveOK) this.data = previous;
    return this.data;
  }
}

module.exports = { Config, DEFAULTS, writeDurable };
