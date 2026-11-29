'use strict';

function latestOf(writes) {
  const latest = new Map();
  for (const w of writes || []) latest.set(w.key, w);
  return latest;
}

function compactHistory(writes, limit = 200) {
  if (!Array.isArray(writes)) return [];
  const current = latestOf(writes);
  limit = Math.max(current.size, Number.isSafeInteger(limit) && limit > 0 ? limit : 200);
  if (writes.length <= limit) return writes.slice();
  const keep = new Set();
  const seen = new Set();
  for (let i = writes.length - 1; i >= 0; i--) {
    if (!seen.has(writes[i].key)) { seen.add(writes[i].key); keep.add(i); }
  }
  for (let i = writes.length - 1; i >= 0 && keep.size < limit; i--) keep.add(i);
  return writes.filter((_w, i) => keep.has(i));
}

module.exports = { latestOf, compactHistory };
