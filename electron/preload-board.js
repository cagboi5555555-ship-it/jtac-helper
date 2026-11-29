'use strict';

const { contextBridge, ipcRenderer } = require('electron');

const pending = [];
let receiver = null;

function apply(call) {
  if (!receiver) {
    pending.push(call);
    return;
  }
  try {
    receiver(call);
  } catch (err) {
    console.error('[preload] JTAC.' + call.fn + ' failed:', err);
  }
}

function flush() {
  const queued = pending.splice(0);
  for (const call of queued) apply(call);
}

function out(fn, ...args) {
  ipcRenderer.send('host', { fn, args });
}

contextBridge.exposeInMainWorld('host', {
  clear: () => out('clear'),
  selectCard: (id) => out('selectCard', id),
  addCard: (type, duplicate) => out('addCard', type, !!duplicate),
  removeCard: (id) => out('removeCard', id),
  saveCheckIn: () => out('saveCheckIn'),
  saveBrief: (def) => out('saveBrief', def),
  resetBrief: (id) => out('resetBrief', id),
  deleteBrief: (id) => out('deleteBrief', id),
  renameCard: (id, name) => out('renameCard', id, name),
  editLine: (key, value, cardId) => out('editLine', key, value, cardId),
  updateCardContext: (context) => out('updateCardContext', context),
  setViewPreferences: (preferences) => out('setViewPreferences', preferences),
  undo: () => out('undo'),
  redo: () => out('redo'),
  copyBrief: () => out('copyBrief'),
  openSettings: () => out('openSettings'),
  window: (which) => out('window', which),
  saveConfig: (cfg) => out('saveConfig', cfg),
  closeSettings: () => out('closeSettings'),
  listen: (action, value) => out('listen', action, value),
  update: (answer) => out('update', answer),
  openData: () => out('openData'),
  recordings: () => out('recordings'),
  openRecording: (name) => out('openRecording', name),
  saveReview: (name, rows, notes) => out('saveReview', name, rows, notes),
  chooseRecordings: () => out('chooseRecordings'),
  openRecordings: () => out('openRecordings'),
  addRecording: () => out('addRecording'),
  audioApps: () => out('audioApps'),
  makeReport: (name) => out('makeReport', name)
});

contextBridge.exposeInMainWorld('__JTACBridge', {
  ready: (fn) => {
    if (typeof fn !== 'function') return;
    receiver = fn;
    flush();
  }
});

ipcRenderer.on('jtac', (_event, call) => apply(call));

window.addEventListener('DOMContentLoaded', () => {
  flush();
  const page = (/(settings|pill)\.html$/i.exec(window.location.pathname) || [, 'kneeboard'])[1].toLowerCase();
  ipcRenderer.send('page-ready', page);
});
