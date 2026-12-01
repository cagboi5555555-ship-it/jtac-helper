'use strict';

const { app, ipcMain, screen, clipboard, shell, dialog, globalShortcut } = require('electron');
const fs = require('fs');
const path = require('path');

const boardlib = require('./board');
const workspace = require('./workspace');
const briefsLib = require('./briefs');
const { BRIEFS, IDS: BRIEF_IDS, BUILTIN, rowsFor } = briefsLib;
const windows = require('./windows');
const { Config, writeDurable } = require('./config');
const listenLib = require('./listen');

if (process.env.JTAC_E2E_PROFILE) app.setPath('userData', process.env.JTAC_E2E_PROFILE);
const hiddenHarness = process.env.JTAC_E2E === '1';
const headless = hiddenHarness || process.env.JTAC_NO_SHOW === '1';

const APP_ROOT = path.join(__dirname, '..');
const BOUNDS_DEBOUNCE_MS = 400;

let cfg = null;
let boardWin = null;
let boardRendererReady = false;
let pillWin = null;
let update = null;
let pillReady = false;
const speechLib = require('./speech');
const report = require('./report');
let speech = null;
const listening = { working: false, recording: false, startedAt: 0, label: '', jtac: '', heard: '', unsure: {}, questions: [], note: '', shown: false };
let displays = null;
let saveTimer = null;
let boardError = '';
let boardsWritable = true;
let briefsWritable = true;
let restoreWarning = '';
let configError = '';

let board = workspace.fresh();
const PLAN_BRIEFS = ['casNineLine', 'ccaFiveLine'];
const planRows = () => rowsFor('gamePlan');
const validKey = (type, key) => rowsFor(type).some((r) => r.key === key) ||
  (PLAN_BRIEFS.includes(type) && planRows().some((r) => r.key === key));

function activeCard() {
  return workspace.card(board);
}

function cardById(id) {
  if (id === undefined || id === null) return activeCard();
  for (const mission of board.missions) {
    const found = mission.cards.find((card) => card.id === id);
    if (found) return found;
  }
  return null;
}

function activeBrief() {
  return activeCard().type;
}

function dataDir() {
  if (process.env.JTAC_DATA_DIR) return process.env.JTAC_DATA_DIR;
  return path.join(app.getPath('appData'), 'JTAC Helper');
}

function paths() {
  return {
    data: dataDir(),
    board: path.join(dataDir(), 'boards.json'),
    briefs: path.join(dataDir(), 'briefs.json')
  };
}

function hostLog(message) {
  const stamp = new Date().toLocaleString('sv-SE');
  try { fs.appendFileSync(path.join(dataDir(), 'app.log'), `${stamp}  ${message}\n`, 'utf8'); } catch (_) {}
}

function writeJson(file, data) {
  const tmp = `${file}.${process.pid}.tmp`;
  try {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    writeDurable(tmp, JSON.stringify(data, null, 2));
    fs.renameSync(tmp, file);
    return null;
  } catch (err) {
    try { if (fs.existsSync(tmp)) fs.unlinkSync(tmp); } catch (_) {}
    return err;
  }
}

function saveBoards() {
  if (!boardsWritable) return false;
  const err = writeJson(paths().board, board);
  if (err) {
    console.error('[main] board save failed:', err.message);
    hostLog(`cards not saved: ${err.message}`);
    boardError = err.message;
  } else {
    boardError = '';
  }
  pushSaveError();
  return !err;
}

function saveBriefs() {
  if (!briefsWritable) {
    toBoard('setStatus', 'Brief layouts were not loaded, so changes to them are not saved.');
    return false;
  }
  const err = writeJson(paths().briefs, briefsLib.stored());
  if (!err) return true;
  hostLog(`brief layouts not saved: ${err.message}`);
  toBoard('setStatus', 'Brief layouts could not be saved. Check disk access.');
  return false;
}

function keepBroken(file) {
  const backup = `${file}.broken-${Date.now()}`;
  fs.copyFileSync(file, backup);
  return path.basename(backup);
}

function warn(message) {
  restoreWarning = restoreWarning ? `${restoreWarning} ${message}` : message;
}

function loadBriefs() {
  const file = paths().briefs;
  try {
    briefsLib.apply(JSON.parse(fs.readFileSync(file, 'utf8').replace(/^﻿/, '')));
  } catch (err) {
    if (err.code === 'ENOENT') return;
    hostLog(`brief layouts unreadable: ${err.message}`);
    try {
      warn(`Your brief layouts could not be read and were not loaded. The original is kept as ${keepBroken(file)}.`);
    } catch (_) {
      briefsWritable = false;
      warn('Your brief layouts could not be read and were not loaded; changes to them will not be saved.');
    }
    if (!fs.existsSync(paths().board)) return;
    try {
      warn(`Cards made from those briefs are kept in ${keepBroken(paths().board)}.`);
    } catch (_) {
      boardsWritable = false;
      boardError = 'Brief layouts could not be read; card changes will not be saved.';
    }
  }
}

function loadBoards() {
  try {
    const saved = JSON.parse(fs.readFileSync(paths().board, 'utf8').replace(/^﻿/, ''));
    board = workspace.restore(saved, validKey);
    if (!board) throw new Error('unrecognised workspace format');
  } catch (err) {
    board = workspace.fresh();
    if (err.code !== 'ENOENT') {
      console.error('[main] board restore failed:', err.message);
      hostLog(`saved cards unreadable: ${err.message}`);
      try {
        warn(`Saved cards could not be read and were not loaded. The original is kept as ${keepBroken(paths().board)}.`);
      } catch (_) {
        boardsWritable = false;
        boardError = 'Saved cards could not be read; changes will not be saved.';
      }
    }
  }
  for (const mission of board.missions) for (const card of mission.cards) card.context = ownContext(card.context);
}

function ownContext(context) {
  const own = workspace.cleanContext(context);
  if (own.mine === cfg.data.callsigns.mine) delete own.mine;
  return own;
}

function toBoard(fn, ...args) {
  if (boardRendererReady && boardWin && !boardWin.isDestroyed() && !boardWin.webContents.isDestroyed()) {
    try { boardWin.webContents.send('jtac', { fn, args }); } catch (_) { }
  }
}

const pilotOn = () => cfg.data.role === 'pilot';

function listenView() {
  if (!pilotOn()) return null;
  const card = activeCard();
  return { recording: listening.recording, startedAt: listening.startedAt, label: listening.label,
    jtac: listening.jtac, jtacs: cfg.data.pilot.jtacs, me: cfg.data.callsigns.aircraft, labels: listenLib.LABELS,
    heard: listening.heard, unsure: listening.unsure[card.id] || [], note: listening.note, working: listening.working, ask: askView(), island: islandView() };
}

// the island: a dial over the briefs that were filled, and the brief on screen after a Record until a pick key hides it
function dialCards() {
  const m = workspace.mission(board), count = {}, seen = {};
  for (const c of m.cards) count[c.type] = (count[c.type] || 0) + 1;
  return m.cards.filter((c) => !c.context?.blank).map((c) => ({ c, n: (seen[c.type] = (seen[c.type] || 0) + 1) }))
    .filter(({ c }) => filledLines(c).length || c.id === m.activeCardId)
    .map(({ c, n }) => ({ id: c.id, name: `${BRIEFS[c.type]?.short || c.name}${count[c.type] > 1 ? ` ${n}` : ''}` }));
}
function islandView() {
  const list = dialCards(), card = activeCard(), latest = boardlib.latestOf(card.writes), unsure = listening.unsure[card.id] || [];
  const plan = PLAN_BRIEFS.includes(card.type) ? planRows().map((r) => latest.get(r.key)?.value).filter(Boolean).join(' · ') : '';
  const rows = rowsFor(card.type).map((r) => ({ n: r.number, v: latest.get(r.key)?.value || '', u: unsure.includes(r.key) })).filter((r) => r.v || /^d$/.test(r.n));
  return { dial: list.map((c) => c.name), at: list.findIndex((c) => c.id === card.id), shown: listening.shown, plan, rows, keys: [cfg.data.pilot.keys.pick1, cfg.data.pilot.keys.pick2], room: windows.pillRoom(displays.main.workArea) };
}

function askView() {
  const q = listening.questions[0], card = q && cardById(q.id);
  const row = card && rowsFor(card.type).find((r) => r.key === q.key);
  if (!row) return null;
  return { row: `${row.number} · ${row.label}`, target: card.context?.target || 0, options: q.options, left: listening.questions.length,
    keys: [cfg.data.pilot.keys.pick1, cfg.data.pilot.keys.pick2] };
}

// keys work while the game is in front; the pick keys only while the pill is asking, so they are not taken from the game
const keyWarned = new Set();
let keysBound = '';
function registerKeys() {
  const keys = cfg.data.pilot.keys, bound = JSON.stringify([pilotOn() && keys, !!(pillWin && (listening.questions.length || listening.shown)), speech?.id]);
  if (bound === keysBound) return;
  keysBound = bound;
  globalShortcut.unregisterAll();
  if (!pilotOn()) return;
  const buttons = {};
  // mouse buttons are not shortcuts to Windows: the speech sidecar watches them and reports a press
  const bind = (key, action) => {
    if (!key) return;
    if (/^(?:Middle|Mouse[45])$/.test(key)) { buttons[key] = action; return; }
    let ok = false;
    try { ok = globalShortcut.register(key, () => onSpeech({ event: 'button', action })); } catch { /* not a key Windows knows */ }
    if (!ok && !keyWarned.has(key)) { keyWarned.add(key); hostLog(`key ${key} could not be used (taken by another app)`); }
  };
  bind(keys.record, 'record');
  if (pillWin && (listening.questions.length || listening.shown)) { bind(keys.pick1, 'pick1'); bind(keys.pick2, 'pick2'); }
  if (speech) speech.send({ cmd: 'buttons', map: buttons });
}

function pushListen() {
  const view = listenView();
  toBoard('setListen', view);
  registerKeys();
  if (pillReady && pillWin && !pillWin.isDestroyed()) pillWin.webContents.send('jtac', { fn: 'setListen', args: [view] });
}

// what the JTACs and the brief words sound like, so Whisper spells them the way the parser reads them
function speechPrompt() {
  return [cfg.data.callsigns.aircraft, ...cfg.data.pilot.jtacs].filter(Boolean).join('. ') +
    '. Game plan, type 1, type 2, type 3 control, bomb on target, bomb on coordinate. 9-line, line 1 through 3, IP, offset, elevation, feet MSL, grid, mark, laser, code 1688, friendlies, egress, remarks, restrictions, overhead, following engagement, advise ready for, readback, correction, disregard, niner, cleared hot.';
}

function speechConfig() {
  if (speech) speech.send({ cmd: 'config', bufferSec: cfg.data.pilot.bufferSec, app: cfg.data.pilot.audioApp, realtime: cfg.data.pilot.realtime, models: path.join(dataDir(), 'models'), prompt: speechPrompt() });
}

const lastPress = {};
function onSpeech(msg) {
  if (msg.event === 'ready') { speechConfig(); speech?.send({ cmd: 'warm' }); hostLog(`speech ready: ${msg.device}`); return; }
  if (msg.event === 'heard') { listening.working = false; heardDone(msg.heard || '', msg.hint || ''); return; }
  if (msg.event === 'apps') { toBoard('setApps', msg.apps || []); return; }
  if (msg.event === 'device') { hostLog(`speech device: ${msg.device}`); return; }
  if (msg.event === 'device_error') { hostLog(`speech device change failed: ${msg.detail}`); return; }
  if (msg.event === 'source') { listening.source = { app: msg.app || '', live: !!msg.live }; toBoard('setSource', listening.source); return; }
  if (msg.event === 'button') {
    const now = Date.now();
    if (now - (lastPress[msg.action] || 0) < 600) return;  // a held key repeats: one press, one action
    lastPress[msg.action] = now;
    if (msg.action === 'record') HOST.listen('toggle'); else if (msg.action === 'pick1' || msg.action === 'pick2') HOST.listen('pick', msg.action === 'pick1' ? 0 : 1); return; }
  if (msg.event === 'file' || (msg.event === 'error' && msg.reason === 'file')) {
    toBoard('setRecordings', listRecordings(), recordingsDir());
    toBoard('setStatus', msg.event === 'file' ? `${path.basename(msg.path || '')} is ready to review.` : `Could not read ${path.basename(msg.path || '')}. Is it a WAV file?`);
    return;
  }
  if (msg.event === 'model') {
    if (msg.state === 'downloading') { listening.note = `Downloading the speech model (${msg.size}, only once)…`; hostLog(`speech model download: ${msg.name}`); }
    else if (listening.working) listening.note = msg.state === 'loading' ? 'Loading the speech model…' : 'Working it out…';
    else if (msg.state === 'ready' && /^Downloading/.test(listening.note)) listening.note = 'Speech ready';
  }
  else if (msg.event === 'error') {
    hostLog(`speech error: ${msg.reason} ${msg.detail || ''}`);
    // the first start downloads the model: without internet, say so instead of a vague error
    const offline = /connect|resolve|network|internet|offline|timed? ?out|LocalEntryNotFound|HTTPS?Connection|getaddrinfo/i.test(msg.detail || '');
    if (offline) { listening.working = false; listening.note = 'The speech model needs internet once to download'; pushListen(); return; }
    if ((msg.reason === 'model' && !listening.working) || msg.reason === 'live') return;
    listening.working = false;
    listening.note = msg.reason === 'no_audio' ? 'No sound device to listen to' : 'Could not turn that into text';
  } else if (msg.event === 'exit') {
    speech = null;
    if (listening.working || listening.recording) Object.assign(listening, { working: false, recording: false, note: 'The speech engine stopped' });
  } else return;
  pushListen();
}

function ensureSpeech() {
  // an engine that was stopped keeps talking for a moment: only the running one is listened to
  if (!speech && pilotOn()) { const s = speechLib.start(APP_ROOT, (msg) => { if (speech === s) onSpeech(msg); }); speech = s; }
  return speech;
}

function heardDone(heard, hint) {
  const result = listenLib.parse(heard, { me: cfg.data.callsigns.aircraft, jtacs: cfg.data.pilot.jtacs, hint });
  const made = listenLib.fill(workspace, board, result, listening.jtac, hhmm());
  hostLog(`heard ${heard.length} characters, filled ${made.length} card(s): ${heard.slice(0, 300)}`);
  for (const m of made) listening.unsure[m.id] = m.unsure;
  listening.questions = made.flatMap((m) => Object.entries(m.options).map(([key, options]) => ({ id: m.id, key, options })));
  const asked = listening.questions;
  if (asked.length) setTimeout(() => { if (listening.questions === asked) { listening.questions = []; pushListen(); } }, 60000).unref();
  listening.note = made.length ? `Filled ${made.length} card${made.length > 1 ? 's' : ''}` : heard ? 'Nothing I could place' : 'Heard nothing';
  listening.heard = heard;
  listening.shown = made.length > 0;
  if (made.length) workspace.mission(board).activeCardId = made[made.length - 1].id;
  showActiveCard();
  toBoard('setStatus', made.length ? `Filled ${made.length} card${made.length > 1 ? 's' : ''}. Check the yellow rows.` : heard ? 'Nothing I could place. See What I heard.' : 'Heard nothing. Is the game sound on this PC?');
  pushListen();
}

function applyRole() {
  if (pilotOn()) { ensureSpeech(); speechConfig(); } else if (speech) { speech.stop(); speech = null; }
  if (!listening.jtac || !cfg.data.pilot.jtacs.includes(listening.jtac)) listening.jtac = cfg.data.pilot.jtacs[0] || '';
  const wantPill = pilotOn() && cfg.data.pilot.pill;
  if (wantPill && !pillWin) {
    pillWin = windows.createPill(APP_ROOT, displays.main);
    pillWin.webContents.on('did-start-loading', () => { pillReady = false; });
    pillWin.on('closed', () => { pillWin = null; pillReady = false; });
    if (!headless) pillWin.once('ready-to-show', () => pillWin.showInactive());
  } else if (!wantPill && pillWin) {
    pillWin.destroy();
  }
}

function pushUpdate() { toBoard('setUpdate', update); }

let updater = null;
function checkForUpdate(manual) {
  if (!app.isPackaged || headless) {
    if (manual) toBoard('setStatus', 'Updates only work in the installed app.');
    return;
  }
  if (updater) { updater.manual = manual; updater.checkForUpdates().catch(() => {}); return; }
  const { autoUpdater } = require('electron-updater');
  updater = autoUpdater;
  autoUpdater.manual = manual;
  autoUpdater.autoDownload = false;
  autoUpdater.on('update-not-available', () => { if (autoUpdater.manual) toBoard('setStatus', `You have the latest version (${app.getVersion()}).`); });
  autoUpdater.on('update-available', (info) => { update = { version: info.version, state: 'available' }; pushUpdate(); });
  autoUpdater.on('download-progress', (p) => { update = { ...update, state: 'downloading', percent: Math.round(p.percent) }; pushUpdate(); });
  autoUpdater.on('update-downloaded', () => autoUpdater.quitAndInstall(true, true));
  autoUpdater.on('error', (err) => {
    hostLog(`update failed: ${err.message}`);
    if (autoUpdater.manual && update?.state !== 'downloading') toBoard('setStatus', 'Could not reach GitHub to check for updates.');
    if (update?.state !== 'downloading') return;
    update = null; pushUpdate();
    toBoard('setStatus', 'The update could not be downloaded. Try again next time the app starts.');
  });
  autoUpdater.checkForUpdates().catch(() => {});
}

const recordingsDir = () => cfg.data.pilot.recordingsDir || path.join(dataDir(), 'recordings');
const recordingPath = (name, ext = '') => {
  if (typeof name !== 'string' || !/^[\w .-]{1,120}\.wav$/i.test(name) || path.basename(name) !== name) return null;
  return path.join(recordingsDir(), ext ? name.replace(/\.wav$/i, ext) : name);
};
const readJson = (file) => { try { return JSON.parse(fs.readFileSync(file, 'utf8').replace(/^\uFEFF/, '')); } catch (_) { return null; } };

function listRecordings() {
  let names = [];
  try { fs.mkdirSync(recordingsDir(), { recursive: true }); names = fs.readdirSync(recordingsDir()); } catch (_) {}
  return names.filter((n) => recordingPath(n) && !/\.16k\.wav$/i.test(n)).map((name) => {
    const heard = readJson(recordingPath(name, '.heard.json'));
    let at = 0;
    try { at = fs.statSync(recordingPath(name)).mtimeMs; } catch (_) {}
    return { name, at, seconds: heard?.seconds || 0, heard: !!heard?.heard, reviewed: fs.existsSync(recordingPath(name, '.review.json')) };
  }).sort((a, b) => b.at - a.at).slice(0, 200);
}

function reviewRows(result) {
  const rows = [];
  for (const brief of result.briefs) {
    for (const row of rowsFor(brief.type)) {
      const value = brief.values[row.key];
      if (value) rows.push({ card: BRIEFS[brief.type].short, key: row.key, row: `${row.number} ${row.label}`, value, unsure: brief.unsure.includes(row.key) });
    }
  }
  return rows;
}

function pushSaveError() { toBoard('setSaveError', boardError || configError || ''); }

function cardContext(card = activeCard()) {
  return { ...cfg.data.callsigns, ...workspace.cleanContext(card.context) };
}

function hailFor(brief, context) {
  return (brief.hail || '')
    .replace('{aircraft}', () => context.aircraft || 'AIRCRAFT')
    .replace('{controller}', () => context.mine || 'CONTROLLER');
}

function filledLines(card) {
  const latest = boardlib.latestOf(card.writes);
  return rowsFor(card.type).filter((r) => latest.get(r.key)?.value);
}

function pushHistoryState() {
  const card = activeCard();
  toBoard('setHistoryState', { canUndo: !!card.undoStack?.length,
    canRedo: !!card.redoStack?.length });
}

const smartOn = () => cfg.data.smart.enabled;
const hhmm = () => new Date().toTimeString().slice(0, 5).replace(':', '');
const callsignOf = (card) => (card.context?.aircraft || '').toUpperCase();

function remember(card) {
  const name = callsignOf(card);
  if (!smartOn() || card.type !== 'checkIn' || !name) return;
  const entry = { n: workspace.valueOf(card, 'ci2'), o: workspace.valueOf(card, 'ci4'), c: workspace.valueOf(card, 'ci6') };
  const old = cfg.data.smart.roster[name];
  if ((!entry.n && !entry.o && !entry.c) || (old && old.n === entry.n && old.o === entry.o && old.c === entry.c)) return;
  delete cfg.data.smart.roster[name];
  cfg.patch({ smart: { roster: { [name]: entry } } });
}

const playtimeEnd = (card) => workspace.playtimeEnd(workspace.valueOf(card, 'ci5'), boardlib.latestOf(card.writes).get('ci5')?.at);

function ensureBlank() {
  const m = workspace.mission(board);
  const existing = m.cards.find((c) => c.type === 'checkIn' && c.context?.blank);
  if (!smartOn() || !BRIEF_IDS.includes('checkIn') || existing) return;
  const fallback = (cfg.data.callsigns.aircraft || '').toUpperCase();
  let card = m.cards.find((c) => c.type === 'checkIn' && !c.writes.length && [fallback, ''].includes(callsignOf(c)));
  if (!card) { const keep = m.activeCardId; card = workspace.addCard(board, 'checkIn'); m.activeCardId = keep; }
  card.context = { ...workspace.cleanContext(card.context), aircraft: '', blank: true };
  card.name = 'Check-in';
  saveBoards();
}

function pushSmart() {
  const s = cfg.data.smart, card = activeCard();
  if (!s.enabled) { toBoard('setSmart', null); return; }
  const cas = workspace.mission(board).cards.filter((c) => c.type === 'checkIn' && c.context?.cas && !c.context.blank && callsignOf(c))
    .map((c) => ({ callsign: callsignOf(c), type: workspace.valueOf(c, 'ci2'), ordnance: workspace.valueOf(c, 'ci4'),
      abort: workspace.valueOf(c, 'ci7'),
      codes: [...new Set(workspace.valueOf(c, 'ci4').match(/\b1[1-7][1-8][1-8]\b/g) || [])] }));
  const sit = workspace.mission(board).cards.filter((c) => c.type === 'situation')
    .map((c) => ({ threats: workspace.valueOf(c, 'sit1'), hazards: workspace.valueOf(c, 'sit6') }))
    .filter((v) => v.threats || v.hazards).pop() || null;
  toBoard('setSmart', { sit, cardUntil: card.type === 'checkIn' ? playtimeEnd(card) : '', airframeInCallsign: s.airframeInCallsign, ordnance: s.ordnance, capabilities: s.capabilities,
    cas, cardCas: !!card.context?.cas, cardBlank: !!card.context?.blank, last: (card.type === 'checkIn' && s.roster[callsignOf(card)]) || null });
}

function pushCards() {
  const m = workspace.mission(board);
  toBoard('setCards', m.name, m.cards.map((card) => ({
    id: card.id, type: card.type, name: card.name,
    aircraft: card.context?.aircraft || '', blank: !!card.context?.blank,
    filled: filledLines(card).length,
    total: rowsFor(card.type).length
  })), activeCard().id);
  pushTargets();
}

// the other targets of the active card's 9-line, for the side-by-side view
function pushTargets() {
  const set = activeCard().context?.set;
  const cards = set ? workspace.mission(board).cards.filter((c) => c.context?.set === set) : [];
  toBoard('setTargets', cards.length < 2 ? null : cards.sort((a, b) => a.context.target - b.context.target).map((c) => ({
    id: c.id, target: c.context.target,
    values: Object.fromEntries([...boardlib.latestOf(c.writes).values()].map((w) => [w.key, w.value]))
  })));
}

function pushKneeboardState() {
  ensureBlank();
  pushSmart();
  toBoard('setWorkspace', BRIEFS, activeBrief());
  pushCards();
  toBoard('setCardContext', cardContext());
  toBoard('setViewPreferences', cfg.data.kneeboard.presentation);
  for (const w of boardlib.latestOf(activeCard().writes).values()) {
    if (validKey(activeBrief(), w.key)) toBoard('setLine', w.key, w.value, w.at);
  }
  pushHistoryState();
  pushSaveError();
  pushListen();
  pushUpdate();
  if (!cfg.data.setupDone) toBoard('setSetup', { role: cfg.data.role, textScale: cfg.data.kneeboard.presentation.textScale });
  if (restoreWarning && boardRendererReady) {
    toBoard('setStatus', restoreWarning);
    restoreWarning = '';
  }
}

function showActiveCard() {
  cfg.patch({ workspace: { activeBrief: activeBrief() } });
  changed();
}

function changed() {
  saveBoards();
  toBoard('resetBoard');
  pushKneeboardState();
  return true;
}

function persistBounds() {
  clearTimeout(saveTimer);
  saveTimer = setTimeout(flushBounds, BOUNDS_DEBOUNCE_MS);
}

function flushBounds() {
  clearTimeout(saveTimer);
  saveTimer = null;
  if (!cfg || !boardWin || boardWin.isDestroyed() || boardWin.isMinimized()) return;
  cfg.patch({ kneeboard: { bounds: boardWin.getNormalBounds() } });
}

const HOST = {
  clear() {
    workspace.commit(activeCard(), []);
    return changed();
  },

  undo() {
    return workspace.undo(activeCard()) && changed();
  },

  redo() {
    return workspace.redo(activeCard()) && changed();
  },

  updateCardContext(context) {
    if (!context || typeof context !== 'object' || Array.isArray(context)) return;
    const card = activeCard();
    const before = callsignOf(card);
    card.context = ownContext({ ...card.context, ...workspace.cleanContext(context) });
    const name = callsignOf(card);
    if (smartOn() && card.type === 'checkIn' && name && name !== before &&
        rowsFor(card.type).some((r) => r.key === 'ci6') && !workspace.valueOf(card, 'ci6')) {
      const caps = cfg.data.smart.roster[name]?.c || cfg.data.smart.capabilities.join(', ');
      if (caps && workspace.edit(card, 'ci6', caps, hhmm()).changed) { toBoard('setLine', 'ci6', caps); pushHistoryState(); }
    }
    remember(card);
    saveBoards();
    toBoard('setCardContext', cardContext(card));
    pushCards();
    pushSmart();
  },

  setViewPreferences(patch) {
    if (!patch || typeof patch !== 'object' || Array.isArray(patch)) return;
    const clean = {};
    for (const key of ['readMode', 'sidebarCollapsed', 'textScale']) {
      if (Object.hasOwn(patch, key)) clean[key] = patch[key];
    }
    cfg.patch({ kneeboard: { presentation: clean } });
    toBoard('setViewPreferences', cfg.data.kneeboard.presentation);
  },

  copyBrief() {
    const card = activeCard(), context = cardContext(card), brief = BRIEFS[card.type];
    const lines = [`${card.name} — ${brief.title}`,
      `Aircraft ${context.aircraft || '—'} · Controller ${context.mine || '—'}`];
    const hail = hailFor(brief, context);
    if (hail) lines.push(hail);
    lines.push('');
    const plan = PLAN_BRIEFS.includes(card.type) ? planRows().filter((r) => workspace.valueOf(card, r.key)) : [];
    if (plan.length) lines.push(`Game plan: ${plan.map((r) => workspace.valueOf(card, r.key)).join(' · ')}`, '');
    for (const row of rowsFor(card.type)) {
      lines.push(`${row.number}  ${row.label}: ${workspace.valueOf(card, row.key) || '—'}`);
    }
    clipboard.writeText(lines.join('\r\n'));
    toBoard('setStatus', 'Brief copied to clipboard.');
    return { ok: true };
  },

  selectCard(id) {
    const card = cardById(id);
    if (!card || card.id === activeCard().id) return;
    if (!workspace.mission(board).cards.includes(card)) return;
    workspace.mission(board).activeCardId = card.id;
    showActiveCard();
  },

  addCard(type, duplicate) {
    const source = duplicate ? activeCard() : null;
    const card = workspace.addCard(board, BRIEF_IDS.includes(type) ? type : activeBrief(), source);
    if (!card) return;
    if (smartOn() && card.type === 'checkIn' && !duplicate) card.context.aircraft = '';
    showActiveCard();
  },

  saveBrief(def) {
    if (!def || typeof def !== 'object') return { ok: false, reason: 'invalid' };
    const isNew = !def.id;
    const id = isNew ? briefsLib.newId(def.title) : def.id;
    if (!isNew && !BRIEF_IDS.includes(id)) return { ok: false, reason: 'unknown_brief' };
    if (!briefsLib.save({ ...def, id, seq: briefsLib.seqOf(id) })) return { ok: false, reason: 'invalid' };
    saveBriefs();
    hostLog(`brief layout saved: ${id}`);
    if (isNew) HOST.addCard(id, false);
    else showActiveCard();
    return { ok: true, id };
  },

  resetBrief(id) {
    if (!BUILTIN[id] || !briefsLib.drop(id)) return { ok: false, reason: 'invalid' };
    saveBriefs();
    hostLog(`brief layout reset: ${id}`);
    showActiveCard();
    return { ok: true };
  },

  deleteBrief(id) {
    if (BUILTIN[id] || !briefsLib.drop(id)) return { ok: false, reason: 'invalid' };
    workspace.dropType(board, id);
    saveBriefs();
    hostLog(`brief deleted: ${id}`);
    showActiveCard();
    return { ok: true };
  },

  saveCheckIn() {
    const blank = activeCard();
    if (!smartOn() || !blank.context?.blank || (!blank.writes.length && !callsignOf(blank))) return { ok: false, reason: 'empty' };
    const name = callsignOf(blank) || workspace.valueOf(blank, 'ci2').toUpperCase().slice(0, 60) ||
      `Aircraft ${workspace.mission(board).cards.filter((c) => c.type === 'checkIn').length}`;
    const copy = workspace.addCard(board, 'checkIn', blank);
    copy.name = name;
    workspace.mission(board).activeCardId = blank.id;
    blank.writes = []; blank.undoStack = []; blank.redoStack = [];
    blank.context = { ...blank.context, aircraft: '', cas: false };
    showActiveCard();
    toBoard('setStatus', `${name} saved.`);
    return { ok: true, id: copy.id };
  },

  removeCard(id) {
    if (!workspace.removeCard(board, id || activeCard().id)) return;
    showActiveCard();
  },

  renameCard(id, name) {
    const card = cardById(id);
    name = String(name || '').trim().slice(0, 60);
    if (!card || !name) return;
    card.name = name;
    saveBoards();
    pushCards();
  },

  editLine(key, value, cardId) {
    const card = cardById(cardId);
    if (!card || !validKey(card.type, key)) return { ok: false, reason: 'invalid_field' };
    const at = smartOn() ? hhmm() : undefined;
    const result = workspace.edit(card, key, value, at);
    if (!result.ok) return result;
    if (result.changed) {
      remember(card);
      saveBoards();
      pushCards();
      if (card.id === activeCard().id) {
        pushHistoryState();
        toBoard('setLine', key, workspace.valueOf(card, key), at);
      }
      if (smartOn()) pushSmart();
      if (pilotOn()) pushListen();  // the island shows the row as it is now
    }
    return result;
  },

  openSettings() {
    boardRendererReady = false;
    boardWin.loadFile(windows.uiPath(APP_ROOT, 'settings.html'));
  },

  listen(action, value) {
    if (!pilotOn()) return { ok: false, reason: 'not_pilot' };
    if (action === 'label') listening.label = listenLib.LABELS.includes(value) && value !== listening.label ? value : '';
    else if (action === 'jtac') {
      const list = cfg.data.pilot.jtacs;
      listening.jtac = list.includes(value) ? value : list[(list.indexOf(listening.jtac) + 1) % list.length] || '';
    } else if (action === 'toggle' && !listening.recording) {
      if (!ensureSpeech()) {
        listening.note = 'Speech engine not installed';
        pushListen();
        return { ok: false, reason: 'no_engine' };
      }
      Object.assign(listening, { recording: true, startedAt: Date.now(), questions: [], note: '', shown: false });
      speech.send({ cmd: 'start' });
      const began = listening.startedAt;
      setTimeout(() => { if (listening.recording && listening.startedAt === began) HOST.listen('toggle'); }, 290000).unref();
      hostLog('record');
    } else if (action === 'toggle') {
      const hint = listening.label;  // the label goes with its own recording: the next Record may start before this one is text
      Object.assign(listening, { recording: false, working: true, note: 'Working it out…', label: '' });
      const d = new Date(), two = (n) => String(n).padStart(2, '0');
      const save = cfg.data.pilot.keepClips ? path.join(recordingsDir(), `clip-${d.getFullYear()}${two(d.getMonth() + 1)}${two(d.getDate())}-${two(d.getHours())}${two(d.getMinutes())}${two(d.getSeconds())}.wav`) : '';
      speech?.send({ cmd: 'stop', save, hint });
    } else if (action === 'pick' && [0, 1, -1].includes(value) && !listening.questions.length && listening.shown) {
      // pick 1 steps back through the briefs on the dial (round to the newest), pick 2 hides the brief
      if (value === 0) return HOST.listen('card', -1);
      listening.shown = false;
    } else if (action === 'hide') {
      listening.shown = false;
    } else if (action === 'card' && (value === 1 || value === -1)) {
      // the dial goes round: past the last brief comes the first again
      // a card off the dial (the always-there check-in): back is the last brief, forward the first
      const list = dialCards(), at = list.findIndex((c) => c.id === activeCard().id);
      const next = at < 0 ? list[value > 0 ? 0 : list.length - 1] : list.length > 1 && list[(at + value + list.length) % list.length];
      if (!next) return { ok: true };
      workspace.mission(board).activeCardId = next.id;
      listening.shown = true;  // turning the dial to a brief opens it; only hide closes it
      showActiveCard();
      return { ok: true };
    } else if (action === 'size' && value && Number.isFinite(value.w) && Number.isFinite(value.h)) {
      if (pillWin && !pillWin.isDestroyed()) pillWin.setBounds(windows.pillBounds(displays.main, value));
      return { ok: true };
    } else if (action === 'hover') {
      if (pillWin && !pillWin.isDestroyed()) pillWin.setIgnoreMouseEvents(!value, { forward: true });
      return { ok: true };
    } else if (action === 'pick' && [0, 1, -1].includes(value) && listening.questions.length) {
      const q = listening.questions.shift(), card = cardById(q.id);
      if (card && value >= 0) {
        workspace.edit(card, q.key, q.options[value], smartOn() ? hhmm() : undefined);
        listening.unsure[card.id] = (listening.unsure[card.id] || []).filter((k) => k !== q.key);
        showActiveCard();
      }
    } else return { ok: false, reason: 'invalid' };
    pushListen();
    return { ok: true };
  },

  recordings() {
    toBoard('setRecordings', listRecordings(), recordingsDir());
    return { ok: true };
  },

  openRecording(name) {
    const file = recordingPath(name);
    if (!file || !fs.existsSync(file)) return { ok: false, reason: 'missing' };
    const heard = readJson(recordingPath(name, '.heard.json')) || {};
    const saved = readJson(recordingPath(name, '.review.json'));
    const rows = Array.isArray(saved?.rows) ? saved.rows
      : heard.heard ? reviewRows(listenLib.parse(heard.heard, { me: cfg.data.callsigns.aircraft, jtacs: cfg.data.pilot.jtacs })) : [];
    let audio = '';
    // played from a louder 16 kHz copy: the saved recording is very quiet (captured before the volume knob) and big
    try { if (fs.statSync(file).size < 80e6) audio = `data:audio/wav;base64,${report.loud(report.shrinkWav(fs.readFileSync(file))).toString('base64')}`; } catch (_) {}
    toBoard('setReview', { name, audio, heard: heard.heard || '', words: Array.isArray(heard.words) ? heard.words : [], rows, notes: saved?.notes || '' });
    return { ok: true };
  },

  saveReview(name, rows, notes) {
    const file = recordingPath(name, '.review.json');
    if (!file || !Array.isArray(rows)) return { ok: false, reason: 'invalid' };
    const clean = rows.slice(0, 80).filter((r) => r && typeof r === 'object').map((r) => ({
      card: String(r.card || '').slice(0, 40), key: String(r.key || '').slice(0, 20), row: String(r.row || '').slice(0, 80),
      value: String(r.value || '').slice(0, 2000), right: r.right === true ? true : r.right === false ? false : null }));
    const err = writeJson(file, { rows: clean, notes: String(notes || '').slice(0, 4000), savedAt: new Date().toISOString() });
    toBoard('setStatus', err ? 'The review could not be saved. Check the folder.' : 'Review saved.');
    HOST.recordings();
    return { ok: !err };
  },

  // someone else's clip: copied into the recordings folder and turned into text, ready to review
  async addRecording() {
    const pick = await dialog.showOpenDialog(boardWin, { title: 'Add a recording', filters: [{ name: 'WAV audio', extensions: ['wav'] }], properties: ['openFile', 'multiSelections'] });
    if (pick.canceled || !ensureSpeech()) return { ok: false };
    fs.mkdirSync(recordingsDir(), { recursive: true });
    for (const from of pick.filePaths.slice(0, 20)) {
      const base = path.basename(from, path.extname(from)).replace(/[^\w .-]/g, '_').slice(0, 100) || 'clip';
      let to = path.join(recordingsDir(), `${base}.wav`);
      if (path.resolve(from).toLowerCase() !== path.resolve(to).toLowerCase()) {
        for (let n = 2; fs.existsSync(to); n += 1) to = path.join(recordingsDir(), `${base} ${n}.wav`);  // never over a recording already there
        try { fs.copyFileSync(from, to); } catch (err) { hostLog(`recording not added: ${err.message}`); toBoard('setStatus', `Could not add ${path.basename(from)}.`); continue; }
      }
      speech.send({ cmd: 'file', path: to });
    }
    toBoard('setRecordings', listRecordings(), recordingsDir());
    toBoard('setStatus', 'Turning the recording into text…');
    return { ok: true };
  },

  audioApps() {
    if (!ensureSpeech()) return { ok: false };
    speech.send({ cmd: 'apps' });
    if (listening.source) toBoard('setSource', listening.source);
    return { ok: true };
  },

  async chooseRecordings() {
    const pick = await dialog.showOpenDialog(boardWin, { title: 'Recordings folder', properties: ['openDirectory', 'createDirectory'], defaultPath: recordingsDir() });
    if (pick.canceled || !pick.filePaths[0]) return { ok: false };
    cfg.patch({ pilot: { recordingsDir: pick.filePaths[0] } });
    toBoard('setRecordingsDir', recordingsDir());
    return { ok: true };
  },

  openRecordings() {
    fs.mkdirSync(recordingsDir(), { recursive: true });
    shell.openPath(recordingsDir());
  },

  openData() {
    shell.openPath(dataDir());
  },

  // one zip on the Desktop: log, settings, PC details and a recording (the newest, or the one named)
  async makeReport(name) {
    const wavs = (name ? [name] : listRecordings().slice(0, 1).map((r) => r.name)).map((n) => recordingPath(n)).filter(Boolean);
    try {
      const zip = await report.make({ dataDir: dataDir(), version: app.getVersion(), recordings: wavs, out: hiddenHarness ? dataDir() : app.getPath('desktop'),
        extra: `Role ${cfg.data.role} · listen to ${cfg.data.pilot.audioApp || 'everything'} · speech ${speech ? 'running' : 'off'}` });
      if (!hiddenHarness) shell.showItemInFolder(zip);
      toBoard('setStatus', 'Report saved on your Desktop. Drag it into Discord to send it.');
      return { ok: true };
    } catch (err) {
      hostLog(`report failed: ${err.message}`);
      toBoard('setStatus', 'Could not make the report.');
      return { ok: false };
    }
  },

  update(answer) {
    if (answer === 'check') { checkForUpdate(true); return { ok: true }; }
    if (answer === 'later') update = null;
    else if (answer === 'now' && update?.state === 'available') {
      update = { ...update, state: 'downloading', percent: 0 };
      require('electron-updater').autoUpdater.downloadUpdate().catch(() => {});
    } else return { ok: false, reason: 'invalid' };
    pushUpdate();
    return { ok: true };
  },

  closeSettings() {
    boardRendererReady = false;
    boardWin.loadFile(windows.uiPath(APP_ROOT, 'kneeboard.html'));
  },

  window(which) {
    const win = boardWin;
    if (!win || win.isDestroyed()) return;
    if (which === 'min') win.minimize();
    else if (which === 'max') {
      if (win.isMaximized()) win.unmaximize();
      else win.maximize();
    } else if (which === 'close') app.quit();
    else if (which === 'compact') windows.resize(boardWin, windows.compactBounds(displays.second));
    else if (which === 'full') windows.resize(boardWin, windows.fullBounds(displays.second));
  },

  saveConfig(view) {
    if (!view || typeof view !== 'object' || Array.isArray(view)) return;
    const incoming = {};
    if (view.callsigns && typeof view.callsigns === 'object') incoming.callsigns = view.callsigns;
    if (typeof view.startWithWindows === 'boolean') incoming.startWithWindows = view.startWithWindows;
    if (['jtac', 'pilot'].includes(view.role)) incoming.role = view.role;
    if (typeof view.checkUpdates === 'boolean') incoming.checkUpdates = view.checkUpdates;
    if (view.setupDone === true) incoming.setupDone = true;
    if (view.pilot && typeof view.pilot === 'object' && !Array.isArray(view.pilot)) {
      incoming.pilot = Object.fromEntries(['jtacs', 'pill', 'alwaysListen', 'onlyMine', 'bufferSec', 'keepClips', 'recordingsDir', 'keys', 'audioApp', 'realtime']
        .filter((k) => Object.hasOwn(view.pilot, k)).map((k) => [k, view.pilot[k]]));
    }
    if (view.smart && typeof view.smart === 'object') {
      const { enabled, airframeInCallsign, ordnance, capabilities } = view.smart;
      incoming.smart = { enabled: enabled === true, airframeInCallsign: airframeInCallsign !== false, ordnance, capabilities };
    }
    cfg.patch(incoming);
    if (!cfg.lastSaveOK) return;
    applyRole();
    pushListen();
    app.setLoginItemSettings({ openAtLogin: !!cfg.data.startWithWindows });
    toBoard('setCardContext', cardContext());
  }
};

function start() {
  fs.mkdirSync(dataDir(), { recursive: true });
  cfg = new Config(dataDir(), (message) => {
    configError = message || '';
    pushSaveError();
  });
  cfg.load();
  const log = path.join(dataDir(), 'app.log');
  try { if (fs.statSync(log).size > 1e6) fs.renameSync(log, `${log}.old`); } catch (_) {}
  hostLog(`app ${app.getVersion()} started`);
  loadBriefs();
  loadBoards();
  app.setLoginItemSettings({ openAtLogin: !!cfg.data.startWithWindows });

  displays = windows.pickDisplays();
  boardWin = windows.createKneeboard(APP_ROOT, cfg.data, displays.second);
  if (hiddenHarness) {
    const win = boardWin.webContents;
    win.on('did-finish-load', () => console.log('[e2e] board: did-finish-load'));
    win.on('did-fail-load', (_event, code, description, url) => console.error(`[e2e] board: did-fail-load ${code} ${description} ${url}`));
    win.on('render-process-gone', (_event, details) => console.error(`[e2e] board: render-process-gone ${details.reason}`));
    win.on('console-message', (_event, level, message, line, sourceId) => console.log(`[e2e] board: console[${level}] ${message} (${sourceId}:${line})`));
  }
  boardWin.webContents.on('did-start-loading', () => { boardRendererReady = false; });
  applyRole();

  boardWin.once('ready-to-show', () => setTimeout(showBoard, 1500));
  if (cfg.data.checkUpdates) checkForUpdate(false);
  boardWin.on('move', persistBounds);
  boardWin.on('resize', persistBounds);
  boardWin.on('close', flushBounds);
  boardWin.on('closed', () => { boardWin = null; app.quit(); });

  for (const event of ['display-added', 'display-removed', 'display-metrics-changed']) {
    screen.on(event, () => {
      displays = windows.pickDisplays();
      windows.ensureVisible(boardWin);
      if (pillWin && !pillWin.isDestroyed()) { const b = pillWin.getBounds(); pillWin.setBounds(windows.pillBounds(displays.main, { w: b.width, h: b.height })); pushListen(); }
    });
  }
}

let boardShown = false;
function showBoard() {
  if (boardShown || headless || !boardWin || boardWin.isDestroyed()) return;
  boardShown = true;
  windows.ensureVisible(boardWin);
  boardWin.show();
}

ipcMain.on('page-ready', (event, page) => {
  if (page === 'pill' && windows.trustedSender(event, pillWin, APP_ROOT, ['pill'])) { pillReady = true; pushListen(); return; }
  if (!['kneeboard', 'settings'].includes(page) || !windows.trustedSender(event, boardWin, APP_ROOT, [page])) return;
  boardRendererReady = true;
  if (page === 'settings') {
    const { roster, ...smart } = cfg.data.smart;
    toBoard('loadConfig', { callsigns: cfg.data.callsigns, startWithWindows: cfg.data.startWithWindows, smart, role: cfg.data.role, pilot: cfg.data.pilot, recordingsDir: recordingsDir(), checkUpdates: cfg.data.checkUpdates, textScale: cfg.data.kneeboard.presentation.textScale });
    toBoard('setVersion', 'v' + app.getVersion());
    pushSaveError();
    return;
  }
  pushKneeboardState();
  setTimeout(showBoard, 120);
});

function handleHost(event, call) {
  const fromPill = windows.trustedSender(event, pillWin, APP_ROOT, ['pill']);
  if (!fromPill && !windows.trustedSender(event, boardWin, APP_ROOT, ['kneeboard', 'settings'])) return { ok: false, reason: 'untrusted_sender' };
  if (fromPill && call?.fn !== 'listen') return { ok: false, reason: 'invalid_call' };
  if (!call || typeof call.fn !== 'string' || !Object.hasOwn(HOST, call.fn) ||
      !Array.isArray(call.args) || call.args.length > 4) return { ok: false, reason: 'invalid_call' };
  try {
    if (JSON.stringify(call).length > 128000) return { ok: false, reason: 'invalid_call' };
    return HOST[call.fn].apply(HOST, call.args);
  } catch (err) {
    console.error('[main] host.' + call.fn + ' failed:', err);
    return { ok: false, reason: 'host_error' };
  }
}
ipcMain.on('host', handleHost);

app.on('window-all-closed', () => app.quit());
app.on('will-quit', () => globalShortcut.unregisterAll());
app.on('before-quit', () => {
  if (cfg) hostLog('app closing');
  flushBounds();
  if (cfg) saveBoards();
  if (speech) speech.stop();
});

if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  const buildStamp = () => {
    try {
      const s = require('original-fs').statSync(path.join(process.resourcesPath, 'app.asar'));
      return `${s.size}:${s.mtimeMs}`;
    } catch (_) { return null; }
  };
  const runningBuild = app.isPackaged ? buildStamp() : null;
  app.on('second-instance', () => {
    const installed = app.isPackaged ? buildStamp() : null;
    if (runningBuild && installed && installed !== runningBuild) {
      app.relaunch();
      app.quit();
      return;
    }
    if (boardWin && !boardWin.isDestroyed()) {
      if (boardWin.isMinimized()) boardWin.restore();
      boardWin.focus();
    }
  });
  app.whenReady().then(async () => {
    start();
    if (process.env.JTAC_E2E !== '1') return;
    if (app.isPackaged) {
      console.error('[e2e] JTAC_E2E is a source/dev-only harness; refusing to run it against a packaged build.');
      app.quit();
      return;
    }
    try {
      const { run } = require('../tests/e2e/electron-acceptance');
      await run({
        boardWindow: () => boardWin,
        pillWindow: () => pillWin,
        host: HOST,
        activeCard,
        cardById,
        workspace: () => board,
        config: () => cfg.data,
        paths
      });
      console.log('[e2e] acceptance passed');
      app.quit();
    } catch (err) {
      console.error('[e2e] acceptance failed:', err.stack || err);
      app.exit(1);
    }
  });
}
