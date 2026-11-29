'use strict';

const assert = require('assert');
const b = require('../board');

let passed = 0;
const failures = [];

function test(name, fn) {
  try {
    fn();
    passed += 1;
  } catch (err) {
    failures.push([name, err.message]);
  }
}

const valueOf = (writes, key) => {
  let v;
  for (const w of writes) if (w.key === key) v = w.value;
  return v;
};

test('latestOf keeps the last write per row, in first-seen order', () => {
  const latest = b.latestOf([{ key: 'm3', value: '2A Urgent' }, { key: 'm4', value: 'A None' },
                             { key: 'm3', value: '1A Urgent' }]);
  assert.deepStrictEqual([...latest.keys()], ['m3', 'm4']);
  assert.strictEqual(latest.get('m3').value, '1A Urgent');
});

test('latestOf tolerates a missing log', () => {
  assert.strictEqual(b.latestOf(undefined).size, 0);
});

test('history compaction never loses the current value of a quiet row', () => {
  const writes = [{ key: 'm1', value: 'Grid 40249' }];
  for (let i = 0; i < 200; i += 1) writes.push({ key: 'm3', value: `${i}A Urgent` });
  const compacted = b.compactHistory(writes, 200);
  assert.strictEqual(compacted.length, 200);
  assert.strictEqual(valueOf(compacted, 'm1'), 'Grid 40249');
  assert.strictEqual(valueOf(compacted, 'm3'), '199A Urgent');
});

test('history compaction does not mutate its input', () => {
  const writes = Array.from({ length: 205 }, (_, i) => ({ key: 'm3', value: String(i) }));
  const before = writes.slice();
  b.compactHistory(writes, 200);
  assert.deepStrictEqual(writes, before);
});

test('history compaction keeps every row even under an impossibly small limit', () => {
  const writes = ['ci1', 'ci2', 'ci3', 'ci1'].map((key, i) => ({ key, value: String(i) }));
  const compacted = b.compactHistory(writes, 1);
  assert.deepStrictEqual([...b.latestOf(compacted).keys()].sort(), ['ci1', 'ci2', 'ci3']);
  assert.strictEqual(valueOf(compacted, 'ci1'), '3');
});

for (const [name, message] of failures) console.log(`FAIL  ${name}\n      ${message}`);
console.log(`\n${passed} passed, ${failures.length} failed`);
process.exit(failures.length ? 1 : 0);
