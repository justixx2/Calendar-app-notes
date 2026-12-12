// Small helpers shared by the UI and the data layer. No DOM access here so they can be unit-tested in Node.

/** Escape text for use inside HTML content or a quoted attribute. */
export function esc(value) {
  return String(value == null ? '' : value)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

var HEX_RE = /^#[0-9a-f]{3}([0-9a-f]{3})?$/i;

/** Only allow plain hex colours into style attributes (data can come from an imported file). */
export function safeColor(c, fallback) {
  return typeof c === 'string' && HEX_RE.test(c) ? c : (fallback || null);
}

/** Return an http(s) URL or null. Adds https:// to bare domains; rejects javascript: and friends. */
export function safeUrl(u) {
  if (typeof u !== 'string') return null;
  var s = u.trim();
  if (!s) return null;
  if (!/^[a-z][a-z0-9+.-]*:/i.test(s)) s = 'https://' + s;
  return /^https?:\/\//i.test(s) ? s : null;
}

/** Strip scheme and "www." for display. */
export function displayHost(u) {
  return String(u || '').replace(/^https?:\/\/(www\.)?/i, '').split('/')[0];
}

var lastId = 0;
/** Unique, increasing numeric id (Date.now based, but never repeats within a session). */
export function uid() {
  var n = Date.now();
  if (n <= lastId) n = lastId + 1;
  lastId = n;
  return n;
}

export function plural(n, word, pluralWord) {
  return n + ' ' + (n === 1 ? word : (pluralWord || word + 's'));
}
