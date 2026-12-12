import test from 'node:test';
import assert from 'node:assert/strict';
import { isWorkoutScheduled, peptideCycleStatus, peptideConcentration, formatDose } from '../js/schedule.js';

test('weekly workouts', () => {
  const w = { type: 'weekly', days: [1, 3] };
  assert.equal(isWorkoutScheduled(w, '2026-12-14'), true); // Mon
  assert.equal(isWorkoutScheduled(w, '2026-12-15'), false); // Tue
});

test('weekly workouts do not appear before their start date', () => {
  const w = { type: 'weekly', days: [1], startDate: '2026-12-10' };
  assert.equal(isWorkoutScheduled(w, '2026-12-07'), false);
  assert.equal(isWorkoutScheduled(w, '2026-12-14'), true);
});

test('deleted workouts stay on earlier days only', () => {
  const w = { type: 'weekly', days: [1], deletedAt: '2026-12-10' };
  assert.equal(isWorkoutScheduled(w, '2026-12-07'), true);
  assert.equal(isWorkoutScheduled(w, '2026-12-14'), false);
});

test('interval workouts across DST', () => {
  const w = { type: 'interval', intervalDays: 3, startDate: '2026-03-27' };
  assert.equal(isWorkoutScheduled(w, '2026-03-30'), true);
  assert.equal(isWorkoutScheduled(w, '2026-03-29'), false);
  assert.equal(isWorkoutScheduled(w, '2026-03-24'), false);
});

test('once workouts', () => {
  assert.equal(isWorkoutScheduled({ type: 'once', date: '2026-12-12' }, '2026-12-12'), true);
  assert.equal(isWorkoutScheduled({ type: 'once', date: '2026-12-12' }, '2026-12-13'), false);
});

test('peptide cycle day count is right after the DST change', () => {
  const p = { cycleStart: '2026-01-01', cycleWeeks: '20', breakWeeks: '4' };
  assert.deepEqual(peptideCycleStatus(p, '2026-04-01'), { phase: 'on', dayNum: 91, totalDays: 140 });
});

test('peptide cycle on/break/upcoming', () => {
  const p = { cycleStart: '2026-01-01', cycleWeeks: '1', breakWeeks: '1' };
  assert.equal(peptideCycleStatus(p, '2026-01-07').phase, 'on');
  assert.deepEqual(peptideCycleStatus(p, '2026-01-08'), { phase: 'break', dayNum: 1, totalDays: 7 });
  assert.equal(peptideCycleStatus(p, '2026-01-15').phase, 'on');
  assert.equal(peptideCycleStatus(p, '2025-12-31').phase, 'upcoming');
  assert.equal(peptideCycleStatus({ cycleStart: '2026-01-01' }, '2026-01-02'), null);
});

test('peptide concentration and U-100 units', () => {
  const c = peptideConcentration({ compounds: [{ mg: '10' }, { mg: '10' }], bacQty: '2 ml', doseMg: '0.5' });
  assert.equal(c.mgPerMl, 10);
  assert.equal(c.units, 5);
  assert.equal(peptideConcentration({ compounds: [], bacQty: '2' }), null);
});

test('formatDose does not double the unit', () => {
  assert.equal(formatDose('0.25'), '0.25 mg');
  assert.equal(formatDose('250mcg'), '250mcg');
  assert.equal(formatDose(''), '');
});
