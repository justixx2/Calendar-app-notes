// Journal: notes with free text and a checklist whose items can reset daily/weekly and have reminders.
// Pure functions only (no DOM / storage) so they can be unit-tested.
import { addDays, weekday, dateKey, parseKey, dayDiff } from './dates.js';

export var RESETS = { none: 'Never', daily: 'Daily', weekly: 'Weekly', days: 'Custom' };
export var MAX_EVERY = 365;

/** Number of days for a "reset every X days" item (2–365, default 3). */
export function everyDays(item) {
  var n = parseInt(item && item.every, 10);
  return n >= 1 ? Math.min(n, MAX_EVERY) : 3;
}

/** Short label shown under an item: "Daily", "Weekly", "Every 3 days". */
export function resetLabel(item) {
  if (!item || !item.reset || item.reset === 'none') return '';
  if (item.reset === 'days') { var n = everyDays(item); return n === 1 ? 'Daily' : 'Every ' + n + ' days'; }
  return RESETS[item.reset] || '';
}

export function startOfWeek(key, weekStart) {
  var back = (weekday(key) - (weekStart || 0) + 7) % 7;
  return addDays(key, -back);
}

/** Done state for "today". Repeating items count as done only within the current day / week. */
export function isItemDone(item, today, weekStart) {
  if (item.reset === 'daily') return item.doneOn === today;
  if (item.reset === 'weekly') return !!item.doneOn && startOfWeek(item.doneOn, weekStart) === startOfWeek(today, weekStart);
  if (item.reset === 'days') { if (!item.doneOn) return false; var d = dayDiff(item.doneOn, today); return d >= 0 && d < everyDays(item); }
  return !!item.done;
}

export function toggleItem(item, today, weekStart) {
  var done = !isItemDone(item, today, weekStart);
  item.done = done;
  item.doneOn = done ? today : null;
  return done;
}

/** Change how an item resets, keeping it ticked if it is ticked right now. */
export function setReset(item, reset, today, weekStart) {
  var wasDone = isItemDone(item, today, weekStart);
  item.reset = RESETS[reset] ? reset : 'none';
  if (item.reset === 'days' && !item.every) item.every = 3;
  item.done = wasDone;
  item.doneOn = wasDone ? (item.doneOn || today) : null;
}

export function noteProgress(note, today, weekStart) {
  var items = note.items || [];
  var done = items.filter(function (i) { return isItemDone(i, today, weekStart); }).length;
  return { done: done, total: items.length };
}

function minutesOf(hhmm) {
  var m = /^(\d{1,2}):(\d{2})$/.exec(hhmm || '');
  return m ? parseInt(m[1], 10) * 60 + parseInt(m[2], 10) : null;
}

/** Daily reminders that were missed by more than this are skipped instead of firing late. */
export var LATE_LIMIT_MIN = 120;

/**
 * Reminders that should fire now. remind = { time: "HH:MM", date: "YYYY-MM-DD" | null (null = every day) }.
 * Each fires at most once per day (tracked in item.lastNotified). Items already done are skipped.
 */
export function dueReminders(notes, now, weekStart) {
  var today = dateKey(now.getFullYear(), now.getMonth(), now.getDate());
  var nowMin = now.getHours() * 60 + now.getMinutes();
  var out = [];
  (notes || []).forEach(function (note) {
    (note.items || []).forEach(function (item) {
      var r = item.remind;
      if (!r) return;
      var t = minutesOf(r.time);
      if (t == null || item.lastNotified === today) return;
      if (isItemDone(item, today, weekStart)) return;
      if (r.date) {
        // One-off: fire once when its moment has passed (even if the app was closed then).
        if (item.lastNotified) return;
        if (r.date > today || (r.date === today && nowMin < t)) return;
        out.push({ note: note, item: item, late: false });
      } else {
        if (nowMin < t) return;
        out.push({ note: note, item: item, late: nowMin - t > LATE_LIMIT_MIN });
      }
    });
  });
  return out;
}

/** Next time this reminder will fire, for display ("Today 09:00", "Every day 09:00"). */
export function reminderLabel(remind, today, fmt) {
  if (!remind || !remind.time) return '';
  if (!remind.date) return 'Every day ' + remind.time;
  if (remind.date === today) return 'Today ' + remind.time;
  if (remind.date === addDays(today, 1)) return 'Tomorrow ' + remind.time;
  return fmt(remind.date) + ' ' + remind.time;
}

function icsText(s) {
  return String(s || '').replace(/\\/g, '\\\\').replace(/;/g, '\\;').replace(/,/g, '\\,').replace(/\r?\n/g, '\\n');
}

function pad(n) { return String(n).padStart(2, '0'); }

/**
 * An .ics calendar event with an alert, so the phone's own calendar can remind you even
 * when this app is closed. Times are "floating" (local time on the phone).
 */
export function reminderIcs(note, item, today, now) {
  var r = item.remind;
  var start = parseKey(r.date || today);
  var hm = r.time.split(':');
  var stamp = (now || new Date());
  var dtstamp = stamp.getUTCFullYear() + pad(stamp.getUTCMonth() + 1) + pad(stamp.getUTCDate()) + 'T' +
    pad(stamp.getUTCHours()) + pad(stamp.getUTCMinutes()) + pad(stamp.getUTCSeconds()) + 'Z';
  var lines = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//Task Calendar//Journal//EN',
    'CALSCALE:GREGORIAN',
    'BEGIN:VEVENT',
    'UID:journal-' + item.id + '@task-calendar',
    'DTSTAMP:' + dtstamp,
    'DTSTART:' + start.y + pad(start.m + 1) + pad(start.d) + 'T' + pad(hm[0]) + pad(hm[1]) + '00',
    'DURATION:PT15M',
    'SUMMARY:' + icsText(item.text)
  ];
  if (!r.date) lines.push('RRULE:FREQ=DAILY');
  lines.push(
    'DESCRIPTION:' + icsText('From your journal note "' + (note.title || 'Untitled') + '"'),
    'BEGIN:VALARM',
    'ACTION:DISPLAY',
    'DESCRIPTION:' + icsText(item.text),
    'TRIGGER:PT0M',
    'END:VALARM',
    'END:VEVENT',
    'END:VCALENDAR'
  );
  return lines.join('\r\n') + '\r\n';
}

/** First non-empty line of the body, for the notes list. */
export function preview(body, max) {
  var line = String(body || '').split('\n').map(function (l) { return l.trim(); }).filter(Boolean)[0] || '';
  return line.length > (max || 90) ? line.slice(0, max || 90) + '\u2026' : line;
}
