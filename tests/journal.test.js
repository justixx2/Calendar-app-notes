import test from 'node:test';
import assert from 'node:assert/strict';
import { isItemDone, toggleItem, setReset, dueReminders, reminderIcs, startOfWeek, preview, noteProgress, resetLabel } from '../js/journal.js';
import { normalize } from '../js/store.js';

test('daily items reset at midnight', () => {
  const it = { reset: 'daily' };
  toggleItem(it, '2026-12-12', 0);
  assert.equal(isItemDone(it, '2026-12-12', 0), true);
  assert.equal(isItemDone(it, '2026-12-13', 0), false);
});

test('weekly items reset when the week starts', () => {
  const it = { reset: 'weekly' };
  toggleItem(it, '2026-12-12', 1); // Saturday, week starts Monday Dec 7
  assert.equal(isItemDone(it, '2026-12-13', 1), true); // Sunday same week
  assert.equal(isItemDone(it, '2026-12-14', 1), false); // Monday
  assert.equal(startOfWeek('2026-12-12', 0), '2026-12-06');
});

test('never-reset items stay done; switching reset keeps current tick', () => {
  const it = { reset: 'none' };
  toggleItem(it, '2026-12-12', 0);
  assert.equal(isItemDone(it, '2027-05-01', 0), true);
  setReset(it, 'daily', '2026-12-12', 0);
  assert.equal(isItemDone(it, '2026-12-12', 0), true);
  assert.equal(isItemDone(it, '2026-12-13', 0), false);
  toggleItem(it, '2026-12-12', 0);
  assert.equal(isItemDone(it, '2026-12-12', 0), false);
});

test('daily reminder fires once per day after its time, skips done items', () => {
  const item = { id: 1, text: 'Water', reset: 'daily', remind: { time: '09:00', date: null } };
  const notes = [{ id: 9, items: [item] }];
  assert.equal(dueReminders(notes, new Date(2026, 11, 12, 8, 59), 0).length, 0);
  const due = dueReminders(notes, new Date(2026, 11, 12, 9, 0), 0);
  assert.equal(due.length, 1);
  assert.equal(due[0].late, false);
  item.lastNotified = '2026-12-12';
  assert.equal(dueReminders(notes, new Date(2026, 11, 12, 10, 0), 0).length, 0);
  assert.equal(dueReminders(notes, new Date(2026, 11, 13, 9, 5), 0).length, 1);
  item.doneOn = '2026-12-13';
  assert.equal(dueReminders(notes, new Date(2026, 11, 13, 9, 5), 0).length, 0);
});

test('daily reminder opened hours later is marked late', () => {
  const notes = [{ items: [{ id: 1, remind: { time: '09:00', date: null } }] }];
  assert.equal(dueReminders(notes, new Date(2026, 11, 12, 15, 0), 0)[0].late, true);
});

test('one-off reminder fires once, also if the app was closed at that time', () => {
  const item = { id: 1, remind: { time: '18:30', date: '2026-12-12' } };
  const notes = [{ items: [item] }];
  assert.equal(dueReminders(notes, new Date(2026, 11, 12, 18, 0), 0).length, 0);
  assert.equal(dueReminders(notes, new Date(2026, 11, 14, 8, 0), 0).length, 1);
  item.lastNotified = '2026-12-14';
  assert.equal(dueReminders(notes, new Date(2026, 11, 15, 8, 0), 0).length, 0);
});

test('calendar file has a daily rule and an alarm', () => {
  const ics = reminderIcs({ title: 'Morning' }, { id: 5, text: 'Stretch, 10 min; easy', remind: { time: '07:05', date: null } }, '2026-12-12', new Date(Date.UTC(2026, 11, 12, 6, 0, 0)));
  assert.match(ics, /DTSTART:20261212T070500/);
  assert.match(ics, /RRULE:FREQ=DAILY/);
  assert.match(ics, /SUMMARY:Stretch\\, 10 min\\; easy/);
  assert.match(ics, /BEGIN:VALARM/);
  const once = reminderIcs({}, { id: 6, text: 'x', remind: { time: '18:30', date: '2026-12-20' } }, '2026-12-12');
  assert.doesNotMatch(once, /RRULE/);
  assert.match(once, /DTSTART:20261220T183000/);
});

test('preview and progress', () => {
  assert.equal(preview('\n\n  Hello world \nsecond'), 'Hello world');
  assert.deepEqual(noteProgress({ items: [{ reset: 'none', done: true }, { reset: 'daily', doneOn: '2026-12-11' }] }, '2026-12-12', 0), { done: 1, total: 2 });
});

test('journal survives normalize and old data gets an empty journal', () => {
  assert.deepEqual(normalize({ tasks: {} }).journal, { notes: [] });
  const d = normalize({ journal: { notes: [{ id: 1, title: 'A', body: 'long', items: [{ id: 2 }] }, 'junk'] }, prefs: { mode: 'journal' } });
  assert.equal(d.journal.notes.length, 1);
  assert.equal(d.journal.notes[0].items.length, 1);
  assert.equal(d.prefs.mode, 'journal');
});

test('"every X days" items untick X days after being ticked', () => {
  const it = { reset: 'none' };
  setReset(it, 'days', '2026-12-12', 0);
  assert.equal(it.every, 3);
  assert.equal(resetLabel(it), 'Every 3 days');
  toggleItem(it, '2026-12-30', 0);
  assert.equal(isItemDone(it, '2026-12-30', 0), true);
  assert.equal(isItemDone(it, '2027-01-01', 0), true); // 2 days later, across new year
  assert.equal(isItemDone(it, '2027-01-02', 0), false); // 3 days later
  it.every = 10;
  assert.equal(isItemDone(it, '2027-01-08', 0), true);
  assert.equal(isItemDone(it, '2027-01-09', 0), false);
});
