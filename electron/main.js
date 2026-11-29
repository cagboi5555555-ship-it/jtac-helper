'use strict';

const { app, ipcMain, screen, clipboard } = require('electron');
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
const listening = { recording: false, startedAt: 0, label: '', jtac: '', heard: '', unsure: {} };
let displays = null;
let saveTimer = null;
let boardError = '';
let boardsWritable = true;
let briefsWritable = true;
let restoreWarning = '';
let configError = '';

let board = workspace.fresh();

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
    board = workspace.restore(saved, (type, key) => rowsFor(type).some((r) => r.key === key));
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
    heard: listening.heard, unsure: listening.unsure[card.id] || [] };
}

function pushListen() {
  const view = listenView();
  toBoard('setListen', view);
  if (pillReady && pillWin && !pillWin.isDestroyed()) pillWin.webContents.send('jtac', { fn: 'setListen', args: [view] });
}

function applyRole() {
  if (!listening.jtac || !cfg.data.pilot.jtacs.includes(listening.jtac)) listening.jtac = cfg.data.pilot.jtacs[0] || '';
  if (pilotOn() && !pillWin) {
    pillWin = windows.createPill(APP_ROOT, displays.main);
    pillWin.webContents.on('did-start-loading', () => { pillReady = false; });
    pillWin.on('closed', () => { pillWin = null; pillReady = false; });
    if (!headless) pillWin.once('ready-to-show', () => pillWin.showInactive());
  } else if (!pilotOn() && pillWin) {
    pillWin.destroy();
  }
}

function pushUpdate() { toBoard('setUpdate', update); }

function checkForUpdate() {
  if (!app.isPackaged || headless) return;
  const { autoUpdater } = require('electron-updater');
  autoUpdater.autoDownload = false;
  autoUpdater.on('update-available', (info) => { update = { version: info.version, state: 'available' }; pushUpdate(); });
  autoUpdater.on('download-progress', (p) => { update = { ...update, state: 'downloading', percent: Math.round(p.percent) }; pushUpdate(); });
  autoUpdater.on('update-downloaded', () => autoUpdater.quitAndInstall(true, true));
  autoUpdater.on('error', (err) => {
    hostLog(`update failed: ${err.message}`);
    if (update?.state !== 'downloading') return;
    update = null; pushUpdate();
    toBoard('setStatus', 'The update could not be downloaded. Try again next time the app starts.');
  });
  autoUpdater.checkForUpdates().catch(() => {});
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
}

function pushKneeboardState() {
  ensureBlank();
  pushSmart();
  toBoard('setWorkspace', BRIEFS, activeBrief());
  pushCards();
  toBoard('setCardContext', cardContext());
  toBoard('setViewPreferences', cfg.data.kneeboard.presentation);
  for (const w of boardlib.latestOf(activeCard().writes).values()) {
    if (rowsFor(activeBrief()).some((r) => r.key === w.key)) toBoard('setLine', w.key, w.value, w.at);
  }
  pushHistoryState();
  pushSaveError();
  pushListen();
  pushUpdate();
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
    if (!card || !rowsFor(card.type).some((r) => r.key === key)) return { ok: false, reason: 'invalid_field' };
    const at = smartOn() ? hhmm() : undefined;
    const result = workspace.edit(card, key, value, at);
    if (!result.ok) return result;
    if (result.changed) {
      remember(card);
      saveBoards();
      pushCards();
      if (card.id === activeCard().id) {
        pushHistoryState();
        if (at) toBoard('setLine', key, workspace.valueOf(card, key), at);
      }
      if (smartOn()) pushSmart();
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
      Object.assign(listening, { recording: true, startedAt: Date.now() });
    } else if (action === 'toggle') {
      listening.recording = false;
      const made = listenLib.fill(workspace, board, listenLib.SAMPLE, listening.jtac, hhmm());
      for (const m of made) listening.unsure[m.id] = m.unsure;
      listening.heard = listenLib.SAMPLE.heard;
      listening.label = '';
      if (made.length) workspace.mission(board).activeCardId = made[made.length - 1].id;
      showActiveCard();
      toBoard('setStatus', `Filled ${made.length} cards. Check the yellow rows.`);
    } else return { ok: false, reason: 'invalid' };
    pushListen();
    return { ok: true };
  },

  update(answer) {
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
    if (Array.isArray(view.jtacs)) incoming.pilot = { jtacs: view.jtacs };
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
  checkForUpdate();
  boardWin.on('move', persistBounds);
  boardWin.on('resize', persistBounds);
  boardWin.on('close', flushBounds);
  boardWin.on('closed', () => { boardWin = null; app.quit(); });

  for (const event of ['display-added', 'display-removed', 'display-metrics-changed']) {
    screen.on(event, () => {
      displays = windows.pickDisplays();
      windows.ensureVisible(boardWin);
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
    toBoard('loadConfig', { callsigns: cfg.data.callsigns, startWithWindows: cfg.data.startWithWindows, smart, role: cfg.data.role, jtacs: cfg.data.pilot.jtacs });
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
app.on('before-quit', () => {
  if (cfg) hostLog('app closing');
  flushBounds();
  if (cfg) saveBoards();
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
