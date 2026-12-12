// Date helpers. Dates are stored as local "YYYY-MM-DD" keys.
// All day arithmetic goes through UTC so daylight-saving changes never shift a day.

export var MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
export var DAYS_SHORT = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
export var DAYS_FULL = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
export var DAYS_MIN = ['Su', 'Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa'];

var MS_PER_DAY = 86400000;
var KEY_RE = /^\d{4}-\d{2}-\d{2}$/;

export function pad(n) {
  return String(n).padStart(2, '0');
}

/** month is 0-based, like Date. */
export function dateKey(y, m, d) {
  return y + '-' + pad(m + 1) + '-' + pad(d);
}

export function keyFromDate(dt) {
  return dateKey(dt.getFullYear(), dt.getMonth(), dt.getDate());
}

/** Today's key in the device's local time zone (never UTC). */
export function todayKey(now) {
  return keyFromDate(now || new Date());
}

export function isValidKey(k) {
  return typeof k === 'string' && KEY_RE.test(k);
}

export function parseKey(k) {
  var p = k.split('-');
  return { y: parseInt(p[0], 10), m: parseInt(p[1], 10) - 1, d: parseInt(p[2], 10) };
}

function dayIndex(k) {
  var p = parseKey(k);
  return Math.round(Date.UTC(p.y, p.m, p.d) / MS_PER_DAY);
}

/** Whole days from fromKey to toKey (negative if toKey is earlier). */
export function dayDiff(fromKey, toKey) {
  return dayIndex(toKey) - dayIndex(fromKey);
}

export function addDays(k, n) {
  var p = parseKey(k);
  var dt = new Date(Date.UTC(p.y, p.m, p.d + n));
  return dateKey(dt.getUTCFullYear(), dt.getUTCMonth(), dt.getUTCDate());
}

/** 0 = Sunday ... 6 = Saturday */
export function weekday(k) {
  var p = parseKey(k);
  return new Date(Date.UTC(p.y, p.m, p.d)).getUTCDay();
}

export function daysInMonth(y, m) {
  return new Date(Date.UTC(y, m + 1, 0)).getUTCDate();
}

/** Number of blank cells before day 1, given which weekday the grid starts on. */
export function leadingBlanks(y, m, weekStart) {
  var first = new Date(Date.UTC(y, m, 1)).getUTCDay();
  return (first - (weekStart || 0) + 7) % 7;
}

/** "Dec 12", or "Dec 12, 2025" when not in referenceYear. */
export function fmtShort(k, referenceYear) {
  var p = parseKey(k);
  var s = MONTHS[p.m].slice(0, 3) + ' ' + p.d;
  if (referenceYear != null && p.y !== referenceYear) s += ', ' + p.y;
  return s;
}

/** "Sat · Dec 12" */
export function fmtWithDay(k, referenceYear) {
  return DAYS_SHORT[weekday(k)] + ' · ' + fmtShort(k, referenceYear);
}
