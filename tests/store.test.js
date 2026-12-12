import test from 'node:test';
import assert from 'node:assert/strict';
import { load, save, normalize, STORAGE_KEY, LEGACY_KEYS, looksLikeAppData } from '../js/store.js';

function memStorage(init = {}) {
  const m = new Map(Object.entries(init));
  return {
    getItem: k => (m.has(k) ? m.get(k) : null),
    setItem: (k, v) => { m.set(k, String(v)); },
    keys: () => [...m.keys()],
    map: m
  };
}

test('migrates the five legacy keys into one object', () => {
  const s = memStorage({
    [LEGACY_KEYS.tasks]: JSON.stringify({ '2026-01-01': [{ id: 1, text: 'a', done: false }] }),
    [LEGACY_KEYS.sport]: JSON.stringify({ programs: [{ id: 5, name: 'P', workouts: [{ id: 7 }] }], activeProgramId: 5, dailyAccessories: [{ id: 3, name: 'x' }] }),
    [LEGACY_KEYS.tags]: JSON.stringify([{ id: 9, name: 't', url: 'u' }]),
    [LEGACY_KEYS.focus]: JSON.stringify([{ key: '2026-01-01', taskId: 1 }]),
    [LEGACY_KEYS.peptides]: JSON.stringify({ peptides: [{ id: 2, name: 'p' }], peptideLog: { '2026-01-01': [{ id: 4 }] } })
  });
  const r = load(s);
  assert.equal(r.migrated, true);
  assert.equal(r.data.tasks['2026-01-01'].length, 1);
  assert.equal(r.data.activeProgramId, 5);
  assert.equal(r.data.programs[0].workouts[0].id, 7);
  assert.equal(r.data.exerciseTags.length, 1);
  assert.equal(r.data.focusList.length, 1);
  assert.equal(r.data.peptides[0].name, 'p');
  assert.equal(r.data.dailyAccessories.length, 1);
});

test('pre-programs workouts list becomes Program 1', () => {
  const d = normalize({ workouts: [{ id: 1 }] });
  assert.equal(d.programs.length, 1);
  assert.equal(d.programs[0].workouts.length, 1);
});

test('unreadable data is kept aside, never overwritten', () => {
  const s = memStorage({ [STORAGE_KEY]: '{broken' });
  const r = load(s);
  assert.ok(r.error);
  assert.equal(s.getItem(STORAGE_KEY), '{broken');
  assert.ok(s.keys().some(k => k.startsWith(STORAGE_KEY + ':unreadable-')));
});

test('save reports failure instead of hiding it', () => {
  const s = { setItem() { const e = new Error('full'); e.name = 'QuotaExceededError'; throw e; } };
  const r = save(s, {});
  assert.equal(r.ok, false);
  assert.match(r.error, /full/);
});

test('round trip', () => {
  const s = memStorage();
  const d = normalize({ tasks: { '2026-01-01': [{ id: 1 }] }, prefs: { mode: 'sport', weekStart: 1 } });
  save(s, d);
  const r = load(s);
  assert.deepEqual(r.data, d);
});

test('normalize drops junk', () => {
  const d = normalize({ tasks: { a: 'nope', b: [] }, programs: [null, { id: 1, workouts: 'x' }], activeProgramId: 99 });
  assert.deepEqual(Object.keys(d.tasks), ['b']);
  assert.equal(d.activeProgramId, 1);
  assert.deepEqual(d.programs[0].workouts, []);
  assert.equal(looksLikeAppData({ hello: 1 }), false);
});
