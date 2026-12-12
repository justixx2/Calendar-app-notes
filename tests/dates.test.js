import test from 'node:test';
import assert from 'node:assert/strict';
import { dateKey, dayDiff, addDays, weekday, leadingBlanks, todayKey, daysInMonth, fmtShort } from '../js/dates.js';

test('dateKey pads month and day', () => {
  assert.equal(dateKey(2026, 0, 5), '2026-01-05');
});

test('dayDiff is exact across the spring DST change (Europe/Vilnius was off by one)', () => {
  assert.equal(dayDiff('2026-01-01', '2026-04-01'), 90);
  assert.equal(dayDiff('2026-03-28', '2026-03-30'), 2);
  assert.equal(dayDiff('2026-10-24', '2026-10-26'), 2);
  assert.equal(dayDiff('2026-04-01', '2026-01-01'), -90);
});

test('addDays crosses months, years and leap days', () => {
  assert.equal(addDays('2026-12-31', 1), '2027-01-01');
  assert.equal(addDays('2028-02-28', 1), '2028-02-29');
  assert.equal(addDays('2026-03-01', -1), '2026-02-28');
});

test('weekday', () => {
  assert.equal(weekday('2026-12-12'), 6); // Saturday
  assert.equal(weekday('2026-12-14'), 1); // Monday
});

test('todayKey uses local time, not UTC', () => {
  // 00:30 local on Dec 13. toISOString() would give Dec 12 in any zone east of UTC.
  assert.equal(todayKey(new Date(2026, 11, 13, 0, 30)), '2026-12-13');
  assert.equal(todayKey(new Date(2026, 11, 13, 23, 59)), '2026-12-13');
});

test('leadingBlanks respects week start', () => {
  // Dec 1 2026 is a Tuesday
  assert.equal(leadingBlanks(2026, 11, 0), 2);
  assert.equal(leadingBlanks(2026, 11, 1), 1);
  // Feb 1 2026 is a Sunday
  assert.equal(leadingBlanks(2026, 1, 1), 6);
});

test('daysInMonth and fmtShort', () => {
  assert.equal(daysInMonth(2028, 1), 29);
  assert.equal(fmtShort('2026-12-12', 2026), 'Dec 12');
  assert.equal(fmtShort('2025-12-12', 2026), 'Dec 12, 2025');
});
