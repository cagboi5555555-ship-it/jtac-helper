'use strict';

const { IDS: TYPES, NAMES: TITLES, BUILTIN } = require('./briefs');
const DEFAULT_TYPE = 'checkIn';
const { compactHistory, latestOf } = require('./board');
const HISTORY_LIMIT = 50;
const copyWrites = (writes) => writes.map((w) => ({ ...w }));
const valueOf = (card, key) => latestOf(card.writes).get(key)?.value || '';

function cleanWrites(type, writes, validKeys) {
  return (Array.isArray(writes) ? writes : [])
    .filter((w) => w && typeof w.key === 'string' && validKeys(type, w.key) &&
      typeof w.value === 'string' && (w.value.trim() || w.deleted === true))
    .map((w) => ({ key: w.key, value: w.deleted === true ? '' : w.value.trim().slice(0, 8000),
      ...(w.deleted === true ? { deleted: true } : {}), ...(/^\d{4}$/.test(w.at) ? { at: w.at } : {}) }));
}

function defaultCard(type, index = 1, writes = []) {
  return { id: `${type}-${index}`, type, name: `${TITLES[type] || type} ${index}`, writes };
}

function fresh() {
  const cards = TYPES.map((type) => defaultCard(type));
  return {
    version: 2,
    activeMissionId: 'mission-1',
    knownTypes: Object.keys(BUILTIN),
    missions: [{ id: 'mission-1', name: 'Current mission', activeCardId: `${DEFAULT_TYPE}-1`, cards }]
  };
}

function restore(saved, validKeys) {
  if (!saved || saved.version !== 2 || !Array.isArray(saved.missions)) return null;
  const missionIds = new Set();
  const cardIds = new Set();
  const claimId = (raw, fallback, seen) => {
    const base = typeof raw === 'string' && /^[\w-]{1,100}$/.test(raw) ? raw : fallback;
    let id = base, n = 2;
    while (seen.has(id)) id = `${base}-${n++}`;
    seen.add(id);
    return id;
  };
  const missions = saved.missions.filter((m) => m && Array.isArray(m.cards)).map((m, mi) => {
    const cards = m.cards.filter((c) => c && TYPES.includes(c.type))
      .map((c, ci) => ({
        id: claimId(c.id, `${c.type}-${ci + 1}`, cardIds), type: c.type,
        name: String(c.name || '').trim().slice(0, 60) || `${TITLES[c.type] || c.type} ${ci + 1}`,
        context: cleanContext(c.context),
        writes: compactHistory(cleanWrites(c.type, c.writes, validKeys)),
        undoStack: cleanStack(c.type, c.undoStack, validKeys),
        redoStack: cleanStack(c.type, c.redoStack, validKeys)
      }));
    if (!cards.length) {
      const card = defaultCard(DEFAULT_TYPE);
      card.id = claimId(card.id, card.id, cardIds);
      cards.push(card);
    }
    return {
      id: claimId(m.id, `mission-${mi + 1}`, missionIds),
      name: String(m.name || '').trim().slice(0, 60) || `Mission ${mi + 1}`,
      activeCardId: cards.some((c) => c.id === m.activeCardId) ? m.activeCardId : cards[0].id,
      cards
    };
  });
  if (!missions.length) return null;
  const store = {
    version: 2,
    activeMissionId: missions.some((m) => m.id === saved.activeMissionId)
      ? saved.activeMissionId : missions[0].id,
    knownTypes: Object.keys(BUILTIN),
    missions
  };
  const known = Array.isArray(saved.knownTypes) ? saved.knownTypes : Object.keys(BUILTIN);
  const added = Object.keys(BUILTIN).filter((type) => !known.includes(type));
  const keep = mission(store).activeCardId;
  for (const type of added) {
    if (!missions.some((m) => m.cards.some((c) => c.type === type))) addCard(store, type);
  }
  mission(store).activeCardId = keep;
  return store;
}

function mission(store) {
  return store.missions.find((m) => m.id === store.activeMissionId) || store.missions[0];
}

function card(store) {
  const m = mission(store);
  return m.cards.find((c) => c.id === m.activeCardId) || m.cards[0];
}

function uniqueId(cards, type) {
  let n = 1;
  while (cards.some((c) => c.id === `${type}-${n}`)) n += 1;
  return `${type}-${n}`;
}

function addCard(store, type, copyFrom = null) {
  if (!TYPES.includes(type) || (copyFrom && copyFrom.type !== type)) return null;
  const m = mission(store);
  const id = uniqueId(store.missions.flatMap((entry) => entry.cards), type);
  let n = 1;
  while (m.cards.some((c) => c.name === `${TITLES[type] || type} ${n}`)) n += 1;
  const { blank, set, target, ...context } = cleanContext(copyFrom?.context);
  const next = { id, type, name: `${TITLES[type] || type} ${n}`,
    writes: copyFrom ? copyWrites([...latestOf(copyFrom.writes).values()]) : [], context };
  m.cards.push(next);
  m.activeCardId = id;
  return next;
}

function removeCard(store, id) {
  const m = mission(store);
  const index = m.cards.findIndex((c) => c.id === id);
  if (index < 0) return false;
  m.cards.splice(index, 1);
  if (!m.cards.length) addCard(store, DEFAULT_TYPE);
  else if (m.activeCardId === id) m.activeCardId = m.cards[Math.max(0, index - 1)].id;
  return true;
}

function dropType(store, type) {
  const dropped = [];
  for (const m of store.missions) {
    m.cards = m.cards.filter((c) => (c.type === type ? (dropped.push(c), false) : true));
    if (!m.cards.length) {
      const id = uniqueId(store.missions.flatMap((entry) => entry.cards), DEFAULT_TYPE);
      m.cards.push({ id, type: DEFAULT_TYPE, name: `${TITLES[DEFAULT_TYPE]} 1`, writes: [], context: {} });
    }
    if (!m.cards.some((c) => c.id === m.activeCardId)) m.activeCardId = m.cards[0].id;
  }
  return dropped;
}

function cleanStack(type, stack, validKeys) {
  return (Array.isArray(stack) ? stack : []).filter(Array.isArray).slice(-HISTORY_LIMIT)
    .map((writes) => compactHistory(cleanWrites(type, writes, validKeys)));
}

function cleanContext(context) {
  const out = {};
  for (const key of ['mine', 'aircraft']) {
    if (typeof context?.[key] === 'string') out[key] = context[key].trim().slice(0, 40);
  }
  if (typeof context?.cas === 'boolean') out.cas = context.cas;
  if (context?.blank === true) out.blank = true;
  if (typeof context?.set === 'string') out.set = context.set.slice(0, 40);
  if (Number.isInteger(context?.target) && context.target > 0 && context.target < 100) out.target = context.target;
  return out;
}

function commit(card, writes) {
  const next = compactHistory(writes);
  if (JSON.stringify(next) === JSON.stringify(card.writes)) return false;
  const before = copyWrites(card.writes);
  card.undoStack = [...(card.undoStack || []), before].slice(-HISTORY_LIMIT);
  card.redoStack = [];
  card.writes = copyWrites(next);
  return true;
}

function undo(card) {
  const before = copyWrites(card.writes);
  const previous = card.undoStack?.pop();
  if (!previous) return false;
  card.redoStack = [...(card.redoStack || []), before].slice(-HISTORY_LIMIT);
  card.writes = previous;
  return true;
}

function redo(card) {
  if (!card.redoStack?.length) return false;
  const before = copyWrites(card.writes);
  card.undoStack = [...(card.undoStack || []), before].slice(-HISTORY_LIMIT);
  card.writes = card.redoStack.pop();
  return true;
}

function edit(card, key, value, at) {
  if (typeof value !== 'string' || value.length > 8000) return { ok: false, reason: 'invalid_value' };
  value = value.trim();
  if (value === valueOf(card, key)) return { ok: true, changed: false };
  const write = { key, value, ...(!value ? { deleted: true } : {}), ...(at ? { at } : {}) };
  return { ok: true, changed: commit(card, card.writes.concat(write)) };
}

function playtimeEnd(text, at) {
  const split = text.match(/(\d+)\s*[+:]\s*(\d{1,2})/), plain = text.match(/^\s*(\d{1,3})\s*(m|min|mins|minutes)?\s*$/i);
  const minutes = split ? +split[1] * 60 + +split[2] : plain ? +plain[1] : NaN;
  if (!/^\d{4}$/.test(at || '') || !Number.isFinite(minutes)) return '';
  const end = (+at.slice(0, 2) * 60 + +at.slice(2) + minutes) % 1440;
  return String(Math.floor(end / 60)).padStart(2, '0') + String(end % 60).padStart(2, '0');
}

module.exports = { playtimeEnd, TYPES, TITLES, DEFAULT_TYPE, fresh, restore, mission, card, addCard,
  removeCard, dropType, commit, undo, redo, edit, valueOf, cleanContext };
