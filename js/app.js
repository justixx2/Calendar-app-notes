// Task Calendar: UI layer. State lives in `data` (persisted) and `ui` (view-only).
import { MONTHS, DAYS_SHORT, DAYS_FULL, DAYS_MIN, dateKey, todayKey, parseKey, weekday, daysInMonth, leadingBlanks, fmtShort, fmtWithDay } from './dates.js';
import { esc, safeColor, safeUrl, displayHost, uid, plural } from './util.js';
import { isWorkoutScheduled, peptideCycleStatus, peptideConcentration, formatDose, scheduleLabel } from './schedule.js';
import { load, save, normalize, exportPayload, looksLikeAppData } from './store.js';
import * as M from './model.js';
import { icon } from './icons.js';
import * as J from './journal.js';

var COLORS = ['#FF6B6B', '#FF9500', '#FFC145', '#10C98F', '#5B7FFF', '#B46BFF'];
var MODES = { tasks: 'Tasks', sport: 'Sport', peptides: 'Peptides', journal: 'Journal' };

/* ───────────── storage ───────────── */

function getStorage() {
  try { return window.localStorage; } catch (e) {
    var m = {};
    return { getItem: function (k) { return k in m ? m[k] : null; }, setItem: function (k, v) { m[k] = String(v); } };
  }
}
var storage = getStorage();
var loaded = load(storage);
var data = loaded.data;
var storageError = loaded.error || null;

function persist() {
  var r = save(storage, data);
  if (r.ok) { if (!loaded.error) storageError = null; loaded.error = null; }
  else storageError = r.error + ' Your last change is not saved — export a backup from Settings.';
}
if (loaded.migrated) persist();

if (navigator.storage && navigator.storage.persisted) {
  navigator.storage.persisted().then(function (p) { if (!p && navigator.storage.persist) navigator.storage.persist(); }).catch(function () {});
}

/* ───────────── view state ───────────── */

var now0 = new Date();
var ui = {
  year: now0.getFullYear(),
  month: now0.getMonth(),
  selected: todayKey(now0),
  sheet: null,
  sheetFresh: false,
  editing: null,
  expandedWorkout: null,
  expandedPeptide: null,
  onceForm: false,
  addProgram: false,
  addPeptide: false,
  compoundRows: [],
  newWorkoutType: 'weekly',
  historyLimit: 30,
  lastAdded: null,
  toast: null,
  openNote: null,
  jItemOpen: null
};

// Peptides is hidden for now (its data is kept and still backed up).
var HIDDEN_MODES = { peptides: true };
function mode() { return HIDDEN_MODES[data.prefs.mode] ? 'tasks' : data.prefs.mode; }
function today() { return todayKey(); }
function vibrate(p) { if (navigator.vibrate) { try { navigator.vibrate(p); } catch (e) { /* ignore */ } } }
function val(id) { var el = document.getElementById(id); return el ? el.value.trim() : ''; }
function clear() { for (var i = 0; i < arguments.length; i++) { var el = document.getElementById(arguments[i]); if (el) el.value = ''; } }
function checked(id) { var el = document.getElementById(id); return !!(el && el.checked); }
function radioValue(name) { var el = document.querySelector('input[name="' + name + '"]:checked'); return el ? el.value : ''; }

function commit(opts) { persist(); render(opts); }

/** Run a destructive change with an Undo toast. */
function withUndo(message, mutate) {
  var snap = JSON.stringify(data);
  mutate();
  persist();
  showToast(message, snap);
  render();
}

/* ───────────── small render helpers ───────────── */

function progressPill(done, total, zeroText) {
  if (!total) return zeroText ? '<span class="pill muted">' + esc(zeroText) + '</span>' : '';
  var cls = done === total ? 'ok' : done > 0 ? 'warn' : 'todo';
  return '<span class="pill ' + cls + '">' + done + '/' + total + '</span>';
}

function progressBar(done, total) {
  if (!total) return '';
  return '<div class="progress" role="progressbar" aria-valuemin="0" aria-valuemax="' + total + '" aria-valuenow="' + done + '">' +
    '<i style="width:' + Math.round((done / total) * 100) + '%"></i></div>';
}

function checkBtn(on, action, attrs, label, small) {
  return '<button class="check' + (small ? ' sm' : '') + (on ? ' on' : '') + '" data-action="' + action + '" ' + attrs +
    ' aria-pressed="' + on + '" aria-label="' + esc(label) + '">' + icon('check', small ? 10 : 12) + '</button>';
}

function dayHead(key, right, extra) {
  var p = parseKey(key);
  var isT = key === today();
  return '<div class="day-head"><div class="day-head-text">' +
    '<div class="eyebrow">' + DAYS_FULL[weekday(key)] + (isT ? ' <span class="today-tag">Today</span>' : '') + (extra ? ' · ' + extra : '') + '</div>' +
    '<h2>' + MONTHS[p.m] + ' ' + p.d + (p.y !== new Date().getFullYear() ? '<span class="h2-year">' + p.y + '</span>' : '') + '</h2>' +
    '</div>' + (right || '') + '</div>';
}

function empty(emoji, title, sub) {
  return '<div class="empty"><div class="empty-ic">' + emoji + '</div><p>' + esc(title) + '</p>' + (sub ? '<span>' + esc(sub) + '</span>' : '') + '</div>';
}

function colorRow(name, selected, allowNone) {
  var html = '<div class="swatches" role="radiogroup">';
  if (allowNone) {
    html += '<input type="radio" class="sr" name="' + name + '" id="' + name + '_none" value=""' + (!selected ? ' checked' : '') + '>' +
      '<label for="' + name + '_none" class="swatch none" title="No color">' + icon('x', 12) + '</label>';
  }
  COLORS.forEach(function (c, i) {
    html += '<input type="radio" class="sr" name="' + name + '" id="' + name + '_' + i + '" value="' + c + '"' + (selected === c ? ' checked' : '') + '>' +
      '<label for="' + name + '_' + i + '" class="swatch" style="--sw:' + c + '" title="' + c + '"></label>';
  });
  return html + '</div>';
}

function tagPicker(prefix, selectedIds) {
  if (!data.exerciseTags.length) return '';
  return '<div class="field"><div class="label">Link exercise videos</div><div class="chips-wrap">' +
    data.exerciseTags.map(function (t) {
      var on = selectedIds && selectedIds.indexOf(t.id) !== -1;
      return '<label class="toggle-chip"><input type="checkbox" class="sr" id="' + prefix + t.id + '"' + (on ? ' checked' : '') + '><span>' + esc(t.name) + '</span></label>';
    }).join('') + '</div></div>';
}

function selectedTagIds(prefix) {
  return data.exerciseTags.filter(function (t) { return checked(prefix + t.id); }).map(function (t) { return t.id; });
}

function tagLinks(w) {
  var out = '';
  (w.tagIds || []).forEach(function (tid) {
    var t = data.exerciseTags.find(function (x) { return x.id === tid; });
    var url = t && safeUrl(t.url);
    if (t && url) out += '<a class="link-chip" href="' + esc(url) + '" target="_blank" rel="noopener">' + icon('link', 12) + esc(t.name) + '</a>';
  });
  return out ? '<div class="chips-wrap">' + out + '</div>' : '';
}

/* ───────────── header, tabs, toolbar ───────────── */

function renderHeader() {
  if (mode() === 'journal') {
    return '<header class="topbar"><div class="title journal-title"><h1>Journal</h1></div></header>';
  }
  var n = new Date();
  var current = ui.year === n.getFullYear() && ui.month === n.getMonth();
  return '<header class="topbar">' +
    '<button class="icon-btn glass" data-action="prevMonth" aria-label="Previous month">' + icon('chevL', 18) + '</button>' +
    '<div class="title"><h1>' + MONTHS[ui.month] + '<span class="yr">' + ui.year + '</span></h1>' +
      (current ? '' : '<button class="today-btn" data-action="goToday">Today</button>') + '</div>' +
    '<button class="icon-btn glass" data-action="nextMonth" aria-label="Next month">' + icon('chevR', 18) + '</button>' +
    '</header>';
}

function tabBadges() {
  var t = today();
  var open = (data.tasks[t] || []).filter(function (x) { return !x.done; }).length;
  var ws = M.workoutsForDay(data, t);
  var wDone = ws.filter(function (w) { return M.isWorkoutDone(data, t, w.id); }).length;
  var doses = (data.peptideLog[t] || []).length;
  return {
    tasks: open ? '<span class="tab-badge">' + open + '</span>' : '',
    sport: ws.length ? '<span class="tab-badge' + (wDone === ws.length ? ' ok' : '') + '">' + wDone + '/' + ws.length + '</span>' : '',
    peptides: doses ? '<span class="tab-badge ok">' + doses + '</span>' : '',
    journal: journalOpenCount() ? '<span class="tab-badge">' + journalOpenCount() + '</span>' : ''
  };
}

function renderTabs() {
  var b = tabBadges();
  var tab = function (m, ic, label) {
    var on = mode() === m;
    return '<button class="tab' + (on ? ' on' : '') + '" data-action="setMode" data-mode="' + m + '" aria-current="' + (on ? 'page' : 'false') + '">' +
      '<span class="tab-ic">' + icon(ic, 16) + '</span><span class="tab-label">' + label + '</span>' + b[m] + '</button>';
  };
  return '<nav class="tabs" aria-label="Sections">' +
    tab('tasks', 'checklist', 'Tasks') + tab('sport', 'dumbbell', 'Sport') + tab('journal', 'book', 'Journal') +
    '</nav>';
}

function chip(sheet, ic, label, badge) {
  return '<button class="chip' + (ui.sheet === sheet ? ' on' : '') + '" data-action="openSheet" data-sheet="' + sheet + '">' +
    icon(ic, 15) + '<span>' + label + '</span>' + (badge || '') + '</button>';
}

function renderToolbar() {
  return '<div class="toolbar">' + toolbarChips() + '<button class="chip chip-icon' + (ui.sheet === 'settings' ? ' on' : '') + '" data-action="openSheet" data-sheet="settings" aria-label="Settings" title="Settings">' + icon('gear', 16) + '</button></div>';
}

function toolbarChips() {
  var m = mode();
  if (m === 'tasks') {
    var t = today();
    var pending = 0, overdue = 0;
    Object.keys(data.tasks).forEach(function (k) {
      data.tasks[k].forEach(function (x) { if (!x.done) { pending++; if (k < t) overdue++; } });
    });
    var f = M.focusItems(data);
    var fDone = f.filter(function (x) { return x.task.done; }).length;
    return chip('pending', 'list', 'Pending', '<span class="count' + (overdue ? ' alert' : pending ? '' : ' zero') + '">' + pending + '</span>') +
      chip('focus', 'pin', 'Focus', f.length ? '<span class="count' + (fDone === f.length ? ' ok' : '') + '">' + fDone + '/' + f.length + '</span>' : '') +
      chip('history', 'history', 'Done');
  }
  if (m === 'sport') {
    var p = M.activeProgram(data);
    return chip('plan', 'sliders', 'Plan', '<span class="count soft">' + esc(p ? p.name : '') + '</span>') +
      chip('history', 'history', 'History');
  }
  if (m === 'journal') {
    return '<button class="chip" data-action="newNote">' + icon('plus', 15) + '<span>New note</span><span class="count soft">' + data.journal.notes.length + '</span></button>';
  }
  return chip('peptides', 'sliders', 'My peptides', '<span class="count soft">' + data.peptides.length + '</span>');
}

function renderBanner() {
  if (!storageError) return '';
  return '<div class="banner" role="alert">' + icon('x', 16) + '<span>' + esc(storageError) + '</span></div>';
}

/* ───────────── calendar ───────────── */

function dotsFor(key, isPast) {
  var dots = [];
  var m = mode();
  if (m === 'tasks') {
    (data.tasks[key] || []).forEach(function (t) {
      dots.push(t.done ? 'var(--ok)' : isPast ? 'var(--danger)' : 'var(--accent)');
    });
  } else if (m === 'sport') {
    M.workoutsForDay(data, key).forEach(function (w) {
      var done = M.isWorkoutDone(data, key, w.id);
      var c = safeColor(w.color) || (done ? 'var(--ok)' : 'var(--accent)');
      dots.push(done ? c : c + '|dim');
    });
  } else {
    var seen = {};
    (data.peptideLog[key] || []).forEach(function (l) {
      if (seen[l.peptideId]) return;
      seen[l.peptideId] = 1;
      var p = data.peptides.find(function (x) { return x.id === l.peptideId; });
      dots.push(safeColor(p && p.color) || 'var(--accent)');
    });
  }
  var html = '';
  dots.slice(0, 4).forEach(function (d) {
    var parts = d.split('|');
    html += '<i class="dot' + (parts[1] ? ' dim' : '') + '" style="background:' + parts[0] + '"></i>';
  });
  if (dots.length > 4) html += '<i class="dot more">+</i>';
  return { html: html, count: dots.length };
}

function renderCalendar() {
  var ws = data.prefs.weekStart;
  var labels = '';
  for (var i = 0; i < 7; i++) labels += '<div class="dow">' + DAYS_SHORT[(i + ws) % 7] + '</div>';
  var cells = '';
  var blanks = leadingBlanks(ui.year, ui.month, ws);
  for (var b = 0; b < blanks; b++) cells += '<div class="day blank" aria-hidden="true"></div>';
  var t = today();
  var n = daysInMonth(ui.year, ui.month);
  for (var d = 1; d <= n; d++) {
    var key = dateKey(ui.year, ui.month, d);
    var dots = dotsFor(key, key < t);
    var cls = 'day';
    if (key === t) cls += ' is-today';
    if (key === ui.selected) cls += ' is-sel';
    if (key < t) cls += ' is-past';
    if (mode() === 'peptides' && data.peptides.some(function (p) { var s = peptideCycleStatus(p, key); return s && s.phase === 'on'; })) cls += ' cycle-on';
    var label = DAYS_FULL[weekday(key)] + ', ' + MONTHS[ui.month] + ' ' + d + (dots.count ? ', ' + dots.count + ' item' + (dots.count > 1 ? 's' : '') : '');
    cells += '<button class="' + cls + '" data-action="selectDate" data-key="' + key + '" aria-label="' + esc(label) + '"' + (key === ui.selected ? ' aria-current="date"' : '') + '>' +
      '<span class="n">' + d + '</span><span class="dots">' + dots.html + '</span></button>';
  }
  return '<section class="card cal" data-swipe>' +
    '<div class="dows">' + labels + '</div><div class="grid">' + cells + '</div></section>';
}

/* ───────────── day panels ───────────── */

function placeholder(emoji, text) {
  return '<section class="card day-card">' + empty(emoji, text, 'Tap a date on the calendar') + '</section>';
}

function renderTaskDay() {
  var key = ui.selected;
  if (!key) return placeholder('📅', 'Pick a day to see its tasks');
  var list = data.tasks[key] || [];
  var done = list.filter(function (t) { return t.done; }).length;
  var items = '';
  list.forEach(function (t) {
    var editing = ui.editing && ui.editing.key === key && ui.editing.id === t.id;
    if (editing) {
      items += '<li class="item editing"><input id="editInput" class="input" value="' + esc(t.text) + '" data-enter="saveEdit" aria-label="Edit task" autocomplete="off">' +
        '<button class="icon-btn sm accent" data-action="saveEdit" aria-label="Save">' + icon('check', 16) + '</button></li>';
      return;
    }
    var pinned = M.isPinned(data, key, t.id);
    var meta = t.done && t.completedDate && t.completedDate !== key ? '<span class="meta-chip ok">Done ' + fmtShort(t.completedDate) + '</span>' : '';
    items += '<li class="item' + (t.done ? ' done' : '') + (ui.lastAdded === t.id ? ' is-new' : '') + '" data-task-key="' + key + '" data-task-id="' + t.id + '">' +
      checkBtn(t.done, 'toggleTask', 'data-key="' + key + '" data-id="' + t.id + '"', t.done ? 'Mark not done' : 'Mark done') +
      '<div class="item-body"><span class="item-text">' + esc(t.text) + '</span>' + meta + '</div>' +
      '<button class="icon-btn sm pin' + (pinned ? ' on' : '') + '" data-action="togglePin" data-key="' + key + '" data-id="' + t.id + '" aria-pressed="' + pinned + '" aria-label="' + (pinned ? 'Unpin from Focus' : 'Pin to Focus') + '" title="' + (pinned ? 'Unpin from Focus' : 'Pin to Focus') + '">' + icon('pin', 15) + '</button>' +
      '<button class="icon-btn sm del" data-action="deleteTask" data-key="' + key + '" data-id="' + t.id + '" aria-label="Delete task" title="Delete">' + icon('x', 15) + '</button>' +
      '</li>';
  });
  return '<section class="card day-card">' +
    dayHead(key, progressPill(done, list.length, 'No tasks')) +
    progressBar(done, list.length) +
    '<div class="add-row"><input id="taskInput" class="input" placeholder="Add a task…" data-enter="addTask" enterkeyhint="done" autocomplete="off" aria-label="New task">' +
      '<button class="btn-add" data-action="addTask" aria-label="Add task">' + icon('plus', 18) + '</button></div>' +
    (list.length ? '<ul class="items">' + items + '</ul><p class="hint">Double-tap or long-press a task to edit it.</p>' : empty('✏️', 'Nothing planned', 'Add your first task above')) +
    '</section>';
}

function renderSportDay() {
  var key = ui.selected;
  if (!key) return placeholder('🏋️', 'Pick a day to see workouts');
  var ws = M.workoutsForDay(data, key);
  var done = ws.filter(function (w) { return M.isWorkoutDone(data, key, w.id); }).length;
  var prog = M.activeProgram(data);
  var list = '';
  ws.forEach(function (w) {
    var isDone = M.isWorkoutDone(data, key, w.id);
    var exs = w.exercises || [];
    var pr = M.exerciseProgress(data, key, w);
    var doneIds = M.doneExerciseIds(data, key, w.id);
    var color = safeColor(w.color);
    var exHtml = '';
    if (exs.length) {
      exHtml = '<ul class="ex-list">' + exs.map(function (e) {
        var on = doneIds.indexOf(e.id) !== -1;
        return '<li class="ex' + (on ? ' done' : '') + '">' +
          checkBtn(on, 'toggleExercise', 'data-key="' + key + '" data-wid="' + w.id + '" data-eid="' + e.id + '"', e.name, true) +
          '<span class="ex-name">' + esc(e.name) + '</span><span class="meta-chip">' + esc(e.sets) + ' × ' + esc(e.reps) + '</span></li>';
      }).join('') + '</ul>';
    }
    list += '<li class="wk' + (isDone ? ' done' : '') + '"' + (color ? ' style="--wc:' + color + '"' : '') + '>' +
      '<div class="wk-head">' +
        checkBtn(isDone, 'toggleWorkout', 'data-key="' + key + '" data-id="' + w.id + '"', isDone ? 'Mark not done' : 'Mark done') +
        '<div class="item-body"><span class="item-text">' + esc(w.name) + '</span>' +
          '<span class="wk-meta">' + esc(w.type === 'once' ? 'One-off' : scheduleLabel(w, DAYS_SHORT, fmtShort)) + (exs.length ? ' · ' + pr.done + '/' + pr.total + ' exercises' : '') + '</span></div>' +
        (w.type === 'once' ? '<button class="icon-btn sm del" data-action="deleteWorkout" data-id="' + w.id + '" aria-label="Remove workout">' + icon('x', 16) + '</button>' : '') +
      '</div>' + tagLinks(w) + exHtml + '</li>';
  });

  var onceForm;
  if (ui.onceForm) {
    onceForm = '<div class="inline-form">' +
      '<input id="onceInput" class="input" placeholder="e.g. Evening run, Yoga…" data-enter="addOnceWorkout" autocomplete="off" aria-label="Workout name">' +
      tagPicker('oncetag_', []) +
      '<div class="field"><div class="label">Color</div>' + colorRow('occolor', null, true) + '</div>' +
      '<div class="btn-row"><button class="btn primary" data-action="addOnceWorkout">Add workout</button><button class="btn ghost" data-action="toggleOnceForm">Cancel</button></div></div>';
  } else {
    onceForm = '<button class="btn dashed" data-action="toggleOnceForm">' + icon('plus', 16) + 'One-off workout for this day</button>';
  }

  var acc = '';
  if (data.dailyAccessories.length) {
    var accDone = data.accessoryDone[key] || [];
    var accCount = data.dailyAccessories.filter(function (a) { return accDone.indexOf(a.id) !== -1; }).length;
    acc = '<div class="section-divider"><span>Daily</span>' + progressPill(accCount, data.dailyAccessories.length) + '</div><ul class="items">' +
      data.dailyAccessories.map(function (a) {
        var on = accDone.indexOf(a.id) !== -1;
        return '<li class="item subtle' + (on ? ' done' : '') + '">' +
          checkBtn(on, 'toggleAccessory', 'data-key="' + key + '" data-id="' + a.id + '"', a.name) +
          '<div class="item-body"><span class="item-text">' + esc(a.name) + '</span></div></li>';
      }).join('') + '</ul>';
  }

  return '<section class="card day-card">' +
    dayHead(key, progressPill(done, ws.length, 'Rest day'), esc(prog ? prog.name : '')) +
    progressBar(done, ws.length) +
    (ws.length ? '<ul class="items wks">' + list + '</ul>' : empty('💤', 'Rest day', data.programs.some(function (p) { return p.workouts.length; }) ? 'Nothing scheduled' : 'Set up workouts under Plan')) +
    onceForm + acc + '</section>';
}

function renderPeptideDay() {
  var key = ui.selected;
  if (!key) return placeholder('💊', 'Pick a day to log doses');
  var logs = data.peptideLog[key] || [];
  var strip = '';
  data.peptides.forEach(function (p) {
    var st = peptideCycleStatus(p, key);
    if (!st || st.phase === 'upcoming') return;
    var c = safeColor(p.color, '#10C98F');
    strip += st.phase === 'on'
      ? '<span class="cycle-chip on" style="--pc:' + c + '">' + esc(p.name) + ' · day ' + st.dayNum + '/' + st.totalDays + '</span>'
      : '<span class="cycle-chip">' + esc(p.name) + ' · break ' + st.dayNum + '/' + st.totalDays + '</span>';
  });
  var form;
  if (data.peptides.length) {
    form = '<div class="add-row">' +
      '<select id="pepLogSelect" class="input" aria-label="Peptide">' + data.peptides.map(function (p) {
        return '<option value="' + p.id + '">' + esc(p.name) + (p.doseMg ? ' — ' + esc(formatDose(p.doseMg)) : '') + '</option>';
      }).join('') + '</select>' +
      '<input id="pepLogDose" class="input dose" placeholder="Dose" inputmode="decimal" data-enter="logDose" data-key="' + key + '" aria-label="Dose (default if empty)">' +
      '<button class="btn-add" data-action="logDose" data-key="' + key + '" aria-label="Log dose">' + icon('plus', 20) + '</button></div>';
  } else {
    form = '<button class="btn dashed" data-action="openSheet" data-sheet="peptides">' + icon('plus', 16) + 'Add your first peptide</button>';
  }
  var items = logs.map(function (l) {
    var p = data.peptides.find(function (x) { return x.id === l.peptideId; });
    return '<li class="item" style="--wc:' + (safeColor(p && p.color) || 'var(--accent)') + '">' +
      '<span class="color-bar"></span><div class="item-body"><span class="item-text">' + esc(p ? p.name : '(removed peptide)') + '</span></div>' +
      (l.dose ? '<span class="meta-chip strong">' + esc(formatDose(l.dose)) + '</span>' : '') +
      '<button class="icon-btn sm del" data-action="deleteLog" data-key="' + key + '" data-id="' + l.id + '" aria-label="Delete dose">' + icon('x', 16) + '</button></li>';
  }).join('');
  return '<section class="card day-card">' +
    dayHead(key, '<span class="pill ' + (logs.length ? 'ok' : 'muted') + '">' + plural(logs.length, 'dose') + '</span>') +
    (strip ? '<div class="chips-wrap cycle-strip">' + strip + '</div>' : '') +
    form +
    (logs.length ? '<ul class="items">' + items + '</ul>' : (data.peptides.length ? empty('💉', 'No doses logged', 'Pick a peptide above and tap +') : '')) +
    '</section>';
}

/* ───────────── journal ───────────── */

function findNote(id) {
  return data.journal.notes.find(function (n) { return n.id === id; }) || null;
}
function findJItem(note, id) {
  return note ? (note.items || []).find(function (i) { return i.id === id; }) || null : null;
}

/** Repeating checklist items (daily/weekly) still open today, for the tab badge. */
function journalOpenCount() {
  var t = today(), ws = data.prefs.weekStart, n = 0;
  data.journal.notes.forEach(function (note) {
    (note.items || []).forEach(function (i) { if (i.reset !== 'none' && i.reset && !J.isItemDone(i, t, ws)) n++; });
  });
  return n;
}

function fmtEdited(ms) {
  if (!ms) return '';
  var d = new Date(ms);
  var k = todayKey(d);
  var time = String(d.getHours()).padStart(2, '0') + ':' + String(d.getMinutes()).padStart(2, '0');
  return (k === today() ? 'Today' : fmtShort(k, new Date().getFullYear())) + ', ' + time;
}

function notifState() {
  if (!('Notification' in window)) return 'unsupported';
  return Notification.permission; // 'default' | 'granted' | 'denied'
}

function renderJournal() {
  var notes = data.journal.notes.slice().sort(function (a, b) { return (b.updatedAt || 0) - (a.updatedAt || 0); });
  var open = ui.openNote ? findNote(ui.openNote) : null;
  var t = today(), ws = data.prefs.weekStart;
  var list = notes.length
    ? '<ul class="note-list">' + notes.map(function (n) {
        var pr = J.noteProgress(n, t, ws);
        var pv = J.preview(n.body);
        return '<li><button class="note-card' + (open && open.id === n.id ? ' on' : '') + '" data-action="openNote" data-id="' + n.id + '">' +
          '<span class="note-title">' + esc(n.title || 'Untitled') + '</span>' +
          (pv ? '<span class="note-preview">' + esc(pv) + '</span>' : '') +
          '<span class="note-meta"><span>' + esc(fmtEdited(n.updatedAt)) + '</span>' + (pr.total ? progressPill(pr.done, pr.total) : '') + '</span>' +
          '</button></li>';
      }).join('') + '</ul>'
    : '<div class="card">' + empty('📓', 'No notes yet', 'Tap “New note” to start writing') + '</div>';
  var editor = open ? renderNoteEditor(open)
    : '<section class="card jeditor jeditor-empty">' + empty('✍️', 'Pick a note or start a new one') + '</section>';
  return '<main class="layout journal' + (open ? ' note-open' : '') + '"><section class="jlist">' + list + '</section>' + editor + '</main>';
}

function renderNoteEditor(note) {
  var t = today(), ws = data.prefs.weekStart;
  var items = note.items || [];
  var pr = J.noteProgress(note, t, ws);
  var rows = items.map(function (it) {
    var done = J.isItemDone(it, t, ws);
    var openSet = ui.jItemOpen === it.id;
    var meta = '';
    if (it.reset && it.reset !== 'none') meta += '<span class="jmeta">' + icon('repeat', 11) + esc(J.resetLabel(it)) + '</span>';
    if (it.remind) meta += '<span class="jmeta">' + icon('bell', 11) + esc(J.reminderLabel(it.remind, t, function (k) { return fmtShort(k); })) + '</span>';
    var html = '<li class="item jitem' + (done ? ' done' : '') + (openSet ? ' open' : '') + '">' +
      checkBtn(done, 'toggleJournalItem', 'data-note="' + note.id + '" data-id="' + it.id + '"', done ? 'Mark not done' : 'Mark done') +
      '<div class="item-body"><span class="item-text">' + esc(it.text) + '</span>' + (meta ? '<span class="jmetas">' + meta + '</span>' : '') + '</div>' +
      '<button class="icon-btn sm' + (openSet ? ' accent' : '') + '" data-action="toggleJItemSettings" data-id="' + it.id + '" aria-expanded="' + openSet + '" aria-label="Item options" title="Reset &amp; reminder">' + icon(it.remind ? 'bell' : 'dots', 15) + '</button>' +
      '</li>';
    if (openSet) html += renderJItemSettings(note, it);
    return html;
  }).join('');
  return '<section class="card jeditor">' +
    '<div class="jeditor-top">' +
      '<button class="mini-btn" data-action="closeNote">' + icon('chevL', 13) + 'Notes</button>' +
      '<span class="note-edited">Edited ' + esc(fmtEdited(note.updatedAt)) + '</span>' +
      '<button class="icon-btn sm del" data-action="deleteNote" data-id="' + note.id + '" aria-label="Delete note" title="Delete note">' + icon('trash', 15) + '</button>' +
    '</div>' +
    '<textarea id="noteTitle" class="note-title-input" rows="1" placeholder="Title" data-jfield="title" data-enter="noteTitleEnter" data-id="' + note.id + '" autocomplete="off" aria-label="Note title">' + esc(note.title) + '</textarea>' +
    '<div class="section-divider"><span>Checklist</span>' + (pr.total ? progressPill(pr.done, pr.total) : '') + '</div>' +
    (rows ? '<ul class="items">' + rows + '</ul>' : '') +
    '<div class="add-row jadd"><input id="jItemInput" class="input" placeholder="Add a checkbox item…" data-enter="addJournalItem" data-id="' + note.id + '" autocomplete="off" aria-label="New checklist item">' +
      '<button class="btn-add" data-action="addJournalItem" data-id="' + note.id + '" aria-label="Add item">' + icon('plus', 18) + '</button></div>' +
    '<div class="section-divider"><span>Notes</span></div>' +
    '<textarea id="noteBody" class="note-body" placeholder="Write anything — there is no length limit." data-jfield="body" data-id="' + note.id + '" aria-label="Note text">' + esc(note.body) + '</textarea>' +
    '</section>';
}

function renderJItemSettings(note, it) {
  var ids = 'data-note="' + note.id + '" data-id="' + it.id + '"';
  var reset = it.reset || 'none';
  var r = it.remind;
  var ns = notifState();
  var status = {
    granted: 'Notifications are on. They pop up while the app is open or was used recently — for alerts when it is fully closed, also tap “Add to phone calendar”.',
    'default': '',
    denied: 'Notifications are blocked for this app in your phone/browser settings, so reminders only show inside the app. Use “Add to phone calendar” for real alerts.',
    unsupported: 'This browser can’t show notifications. On iPhone, add the app to your Home Screen (Share → Add to Home Screen) first. Reminders still show inside the app, and “Add to phone calendar” works everywhere.'
  }[ns];
  var reminder;
  if (!r) {
    reminder = '<button class="mini-btn" data-action="addReminder" ' + ids + '>' + icon('bell', 13) + 'Add reminder</button>';
  } else {
    var once = !!r.date;
    reminder = '<div class="reminder-row">' +
        '<input type="time" id="jrt_' + it.id + '" class="input time" value="' + esc(r.time) + '" data-change="setReminderTime" ' + ids + ' aria-label="Reminder time">' +
        '<div class="segmented compact">' +
          '<button class="' + (!once ? 'on' : '') + '" data-action="setReminderRepeat" data-v="daily" ' + ids + '>Every day</button>' +
          '<button class="' + (once ? 'on' : '') + '" data-action="setReminderRepeat" data-v="once" ' + ids + '>Once</button>' +
        '</div></div>' +
      (once ? '<input type="date" id="jrd_' + it.id + '" class="input" value="' + esc(r.date) + '" data-change="setReminderDate" ' + ids + ' aria-label="Reminder date">' : '') +
      '<div class="btn-row tight">' +
        '<button class="mini-btn" data-action="reminderToCalendar" ' + ids + '>' + icon('calPlus', 13) + 'Add to phone calendar</button>' +
        '<button class="mini-btn danger" data-action="removeReminder" ' + ids + '>Remove reminder</button>' +
      '</div>' +
      (ns === 'default' ? '<button class="mini-btn" data-action="requestNotif">' + icon('bell', 13) + 'Allow notifications</button>' : '') +
      (status ? '<p class="muted-text">' + status + '</p>' : '');
  }
  return '<li class="jitem-settings">' +
    '<div class="field"><div class="label">Text</div><input id="jit_' + it.id + '" class="input" value="' + esc(it.text) + '" data-change="renameJournalItem" ' + ids + ' autocomplete="off"></div>' +
    '<div class="field"><div class="label">Resets</div><div class="segmented">' +
      ['none', 'daily', 'weekly', 'days'].map(function (v) {
        return '<button class="' + (reset === v ? 'on' : '') + '" data-action="setJournalReset" data-v="' + v + '" ' + ids + '>' + J.RESETS[v] + '</button>';
      }).join('') + '</div>' +
      (reset === 'days' ? '<div class="every-row">Untick every <input type="number" id="jre_' + it.id + '" class="input every" min="1" max="' + J.MAX_EVERY + '" inputmode="numeric" value="' + J.everyDays(it) + '" data-change="setResetDays" data-enter="setResetDays" ' + ids + ' aria-label="Number of days"> days after ticking</div>' :
      '<p class="muted-text">' + (reset === 'daily' ? 'Unticks itself every day at midnight.' : reset === 'weekly' ? 'Unticks itself at the start of each week.' : 'Stays ticked until you untick it.') + '</p>') + '</div>' +
    '<div class="field"><div class="label">Reminder</div>' + reminder + '</div>' +
    '<div class="btn-row tight"><button class="mini-btn danger" data-action="deleteJournalItem" ' + ids + '>' + icon('trash', 13) + 'Delete item</button></div>' +
    '</li>';
}

function autoGrow(el) {
  el.style.height = 'auto';
  el.style.height = (el.id === 'noteTitle' ? el.scrollHeight : Math.max(el.scrollHeight, 160)) + 'px';
}

var journalTimer = null;
function scheduleJournalSave() {
  clearTimeout(journalTimer);
  journalTimer = setTimeout(function () { journalTimer = null; persist(); if (storageError) render(); }, 500);
}
function flushJournal() {
  if (journalTimer) { clearTimeout(journalTimer); journalTimer = null; persist(); }
}

/** Typing in a note saves quietly in the background without redrawing the page. */
function onJournalInput(el) {
  var note = findNote(+el.dataset.id);
  if (!note) return;
  if (el.dataset.jfield === 'title' && /[\r\n]/.test(el.value)) {
    // Titles are one line (it just wraps on screen); pasted line breaks become spaces.
    var pos = el.selectionStart;
    el.value = el.value.replace(/[\r\n]+/g, ' ');
    try { el.setSelectionRange(pos, pos); } catch (e) { /* ignore */ }
  }
  note[el.dataset.jfield] = el.value;
  note.updatedAt = Date.now();
  scheduleJournalSave();
  if (el.tagName === 'TEXTAREA') autoGrow(el);
  var card = document.querySelector('.note-card[data-id="' + note.id + '"]');
  if (card) {
    var tt = card.querySelector('.note-title');
    if (tt) tt.textContent = note.title || 'Untitled';
  }
}

function resetNotified(item) {
  var r = item.remind;
  if (!r) return;
  var now = new Date();
  var hm = (r.time || '').split(':');
  var passed = now.getHours() * 60 + now.getMinutes() >= (+hm[0]) * 60 + (+hm[1]);
  // A time that already passed today starts counting from tomorrow (or never fires, if it is a one-off).
  item.lastNotified = passed && (!r.date || r.date === today()) ? today() : null;
}

function askNotificationPermission() {
  if (notifState() !== 'default') return Promise.resolve(notifState());
  try {
    return Promise.resolve(Notification.requestPermission()).then(function (p) { render(); return p; });
  } catch (e) { return Promise.resolve('denied'); }
}

function fireReminder(note, item) {
  var title = item.text;
  var body = note.title ? 'From “' + note.title + '”' : 'Journal reminder';
  var shown = false;
  if (notifState() === 'granted') {
    var opts = { body: body, tag: 'journal-' + item.id, icon: 'icon-192.png', badge: 'icon-192.png', data: { note: note.id } };
    shown = true;
    if (navigator.serviceWorker && navigator.serviceWorker.controller) {
      navigator.serviceWorker.ready.then(function (reg) { return reg.showNotification(title, opts); })
        .catch(function () { try { new Notification(title, opts); } catch (e) { /* ignore */ } });
    } else {
      try { new Notification(title, opts); } catch (e) { shown = false; }
    }
  }
  if (!shown || !document.hidden) { showToast('⏰ ' + title); renderToast(); }
  vibrate([60, 40, 60]);
}

function checkReminders() {
  var due = J.dueReminders(data.journal.notes, new Date(), data.prefs.weekStart);
  if (!due.length) return;
  var t = today();
  due.forEach(function (d) {
    d.item.lastNotified = t;
    if (!d.late) fireReminder(d.note, d.item);
  });
  persist();
}

function openNoteById(id) {
  if (!findNote(id)) return;
  flushJournal();
  data.prefs.mode = 'journal';
  ui.sheet = null; ui.openNote = id; ui.jItemOpen = null;
  persist();
  navigate();
  window.scrollTo(0, 0);
}

function downloadFile(name, text, type) {
  var blob = new Blob([text], { type: type });
  var url = URL.createObjectURL(blob);
  var a = document.createElement('a');
  a.href = url;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  setTimeout(function () { a.remove(); URL.revokeObjectURL(url); }, 1500);
}

var journalActions = {
  newNote: function () {
    flushJournal();
    var n = { id: uid(), title: '', body: '', items: [], createdAt: Date.now(), updatedAt: Date.now() };
    data.journal.notes.unshift(n);
    ui.openNote = n.id; ui.jItemOpen = null;
    persist();
    render({ focus: 'noteTitle' });
    window.scrollTo(0, 0);
  },
  openNote: function (d) { openNoteById(+d.id); },
  closeNote: function () { flushJournal(); ui.openNote = null; ui.jItemOpen = null; navigate(); },
  deleteNote: function (d) {
    flushJournal();
    var id = +d.id;
    withUndo('Note deleted', function () {
      data.journal.notes = data.journal.notes.filter(function (n) { return n.id !== id; });
      ui.openNote = null; ui.jItemOpen = null;
    });
  },
  addJournalItem: function (d) {
    var note = findNote(+d.id);
    var text = val('jItemInput');
    if (!note || !text) return;
    flushJournal();
    var id = uid();
    note.items.push({ id: id, text: text, done: false, doneOn: null, reset: 'none', remind: null });
    note.updatedAt = Date.now();
    clear('jItemInput');
    commit({ focus: 'jItemInput', preventScroll: true });
  },
  toggleJournalItem: function (d) {
    var it = findJItem(findNote(+d.note), +d.id);
    if (!it) return;
    flushJournal();
    if (J.toggleItem(it, today(), data.prefs.weekStart)) vibrate(30);
    commit({ keepFocus: false });
  },
  toggleJItemSettings: function (d) { ui.jItemOpen = ui.jItemOpen === +d.id ? null : +d.id; flushJournal(); render({ keepFocus: false }); },
  renameJournalItem: function (d, el) {
    var it = findJItem(findNote(+d.note), +d.id);
    var text = el.value.trim();
    if (it && text) { it.text = text; commit({ keepFocus: false }); }
  },
  noteTitleEnter: function () {
    var b = document.getElementById('noteBody');
    if (b) b.focus();
  },
  setResetDays: function (d, el) {
    var it = findJItem(findNote(+d.note), +d.id);
    if (!it) return;
    var n = parseInt(el.value, 10);
    it.every = n >= 1 ? Math.min(n, J.MAX_EVERY) : 3;
    commit({ keepFocus: false });
  },
  setJournalReset: function (d) {
    var it = findJItem(findNote(+d.note), +d.id);
    if (!it) return;
    J.setReset(it, d.v, today(), data.prefs.weekStart);
    commit({ keepFocus: false });
  },
  addReminder: function (d) {
    var it = findJItem(findNote(+d.note), +d.id);
    if (!it) return;
    var h = (new Date().getHours() + 1) % 24;
    it.remind = { time: String(h).padStart(2, '0') + ':00', date: null };
    resetNotified(it);
    commit({ keepFocus: false });
    askNotificationPermission();
  },
  setReminderTime: function (d, el) {
    var it = findJItem(findNote(+d.note), +d.id);
    if (!it || !it.remind || !el.value) return;
    it.remind.time = el.value;
    resetNotified(it);
    commit({ keepFocus: false });
  },
  setReminderRepeat: function (d) {
    var it = findJItem(findNote(+d.note), +d.id);
    if (!it || !it.remind) return;
    it.remind.date = d.v === 'once' ? (it.remind.date || today()) : null;
    resetNotified(it);
    commit({ keepFocus: false });
  },
  setReminderDate: function (d, el) {
    var it = findJItem(findNote(+d.note), +d.id);
    if (!it || !it.remind || !el.value) return;
    it.remind.date = el.value;
    resetNotified(it);
    commit({ keepFocus: false });
  },
  removeReminder: function (d) {
    var it = findJItem(findNote(+d.note), +d.id);
    if (it) { it.remind = null; delete it.lastNotified; commit({ keepFocus: false }); }
  },
  reminderToCalendar: function (d) {
    var note = findNote(+d.note);
    var it = findJItem(note, +d.id);
    if (!it || !it.remind) return;
    var slug = (it.text || 'reminder').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 40) || 'reminder';
    downloadFile(slug + '.ics', J.reminderIcs(note, it, today()), 'text/calendar');
    showToast('Open the file to add it to your calendar'); renderToast();
  },
  requestNotif: function () { askNotificationPermission(); },
  deleteJournalItem: function (d) {
    var note = findNote(+d.note);
    if (!note) return;
    withUndo('Item deleted', function () {
      note.items = note.items.filter(function (i) { return i.id !== +d.id; });
      ui.jItemOpen = null;
    });
  }
};

/* ───────────── sheets ───────────── */

function sheet(title, body, wide) {
  return '<div class="sheet-backdrop' + (ui.sheetFresh ? ' enter' : '') + '" data-action="closeSheet"></div>' +
    '<div class="sheet' + (wide ? ' wide' : '') + (ui.sheetFresh ? ' enter' : '') + '" role="dialog" aria-modal="true" aria-labelledby="sheetTitle">' +
      '<div class="sheet-head"><h3 id="sheetTitle">' + title + '</h3>' +
      '<button class="icon-btn" data-action="closeSheet" aria-label="Close">' + icon('x', 20) + '</button></div>' +
      '<div class="sheet-body" data-scroll="sheet">' + body + '</div></div>';
}

function renderPendingSheet() {
  var t = today();
  var keys = Object.keys(data.tasks).sort();
  var sections = { overdue: [], today: [], upcoming: [] };
  keys.forEach(function (k) {
    var open = data.tasks[k].filter(function (x) { return !x.done; });
    if (!open.length) return;
    (k < t ? sections.overdue : k === t ? sections.today : sections.upcoming).push({ key: k, tasks: open });
  });
  if (!sections.overdue.length && !sections.today.length && !sections.upcoming.length) return empty('🎉', 'All caught up', 'No pending tasks anywhere.');
  var year = new Date().getFullYear();
  var group = function (g, overdue) {
    return '<div class="group"><button class="group-head" data-action="goToDate" data-key="' + g.key + '"><span>' + fmtWithDay(g.key, year) + '</span>' + icon('chevR', 16) + '</button>' +
      '<ul class="items">' + g.tasks.map(function (x) {
        return '<li class="item">' + checkBtn(false, 'toggleTask', 'data-key="' + g.key + '" data-id="' + x.id + '"', 'Mark done') +
          '<div class="item-body"><span class="item-text">' + esc(x.text) + '</span></div>' +
          (overdue ? '<button class="mini-btn" data-action="moveToToday" data-key="' + g.key + '" data-id="' + x.id + '">' + icon('arrowR', 14) + 'Today</button>' : '') +
          '</li>';
      }).join('') + '</ul></div>';
  };
  var html = '';
  if (sections.overdue.length) {
    var n = sections.overdue.reduce(function (s, g) { return s + g.tasks.length; }, 0);
    html += '<div class="section-title danger"><span>Overdue</span>' + (n > 1 ? '<button class="mini-btn" data-action="moveAllOverdue">Move all to today</button>' : '') + '</div>' +
      sections.overdue.map(function (g) { return group(g, true); }).join('');
  }
  if (sections.today.length) html += '<div class="section-title"><span>Today</span></div>' + sections.today.map(function (g) { return group(g); }).join('');
  if (sections.upcoming.length) html += '<div class="section-title"><span>Upcoming</span></div>' + sections.upcoming.map(function (g) { return group(g); }).join('');
  return html;
}

function renderFocusSheet() {
  var items = M.focusItems(data);
  if (!items.length) return empty('📌', 'Nothing pinned', 'Tap the pin on any task to keep it here, whatever day it is on.');
  var anyDone = items.some(function (x) { return x.task.done; });
  return '<ul class="items">' + items.map(function (x) {
    return '<li class="item' + (x.task.done ? ' done' : '') + '">' +
      checkBtn(x.task.done, 'toggleTask', 'data-key="' + x.key + '" data-id="' + x.task.id + '"', 'Toggle done') +
      '<div class="item-body"><span class="item-text">' + esc(x.task.text) + '</span></div>' +
      '<button class="mini-btn" data-action="goToDate" data-key="' + x.key + '">' + fmtShort(x.key) + '</button>' +
      '<button class="icon-btn sm del" data-action="togglePin" data-key="' + x.key + '" data-id="' + x.task.id + '" aria-label="Unpin">' + icon('x', 16) + '</button></li>';
  }).join('') + '</ul>' +
  (anyDone ? '<button class="btn ghost full" data-action="clearFocusDone">Unpin completed</button>' : '');
}

function renderHistorySheet() {
  var byDate = {};
  if (mode() === 'sport') {
    Object.keys(data.workoutDone).forEach(function (k) {
      data.workoutDone[k].forEach(function (wid) {
        var w = M.findWorkout(data, wid);
        var c = (data.workoutCompletedAt[k] && data.workoutCompletedAt[k][wid]) || k;
        (byDate[c] = byDate[c] || []).push({ from: k, text: w ? w.name : '(deleted workout)', color: w && safeColor(w.color) });
      });
    });
  } else {
    Object.keys(data.tasks).forEach(function (k) {
      data.tasks[k].forEach(function (t) {
        if (!t.done) return;
        var c = t.completedDate || k;
        (byDate[c] = byDate[c] || []).push({ from: k, text: t.text });
      });
    });
  }
  var dates = Object.keys(byDate).sort().reverse();
  if (!dates.length) return empty('📜', mode() === 'sport' ? 'No workouts completed yet' : 'Nothing completed yet');
  var year = new Date().getFullYear();
  var shown = dates.slice(0, ui.historyLimit);
  var html = shown.map(function (d) {
    return '<div class="group"><button class="group-head" data-action="goToDate" data-key="' + d + '"><span>' + fmtWithDay(d, year) + '</span><span class="pill ok">' + byDate[d].length + '</span></button>' +
      '<ul class="items">' + byDate[d].map(function (x) {
        return '<li class="item done"' + (x.color ? ' style="--wc:' + x.color + '"' : '') + '><span class="check on static">' + icon('check', 14) + '</span>' +
          '<div class="item-body"><span class="item-text">' + esc(x.text) + '</span></div>' +
          (x.from !== d ? '<button class="mini-btn" data-action="goToDate" data-key="' + x.from + '" title="Planned for">' + fmtShort(x.from) + '</button>' : '') + '</li>';
      }).join('') + '</ul></div>';
  }).join('');
  if (dates.length > shown.length) html += '<button class="btn ghost full" data-action="moreHistory">Show older (' + (dates.length - shown.length) + ' more days)</button>';
  return html;
}

function renderPlanSheet() {
  var prog = M.activeProgram(data);
  var html = '<div class="section-title"><span>Program</span></div><div class="chips-scroll">';
  data.programs.forEach(function (p) {
    html += '<button class="seg-chip' + (p.id === prog.id ? ' on' : '') + '" data-action="switchProgram" data-id="' + p.id + '">' + esc(p.name) + '</button>';
  });
  html += '<button class="seg-chip add" data-action="toggleAddProgram" aria-label="New program">' + icon('plus', 16) + '</button></div>';
  if (ui.addProgram) {
    html += '<div class="add-row"><input id="newProgramName" class="input" placeholder="Program name" data-enter="addProgram" autocomplete="off">' +
      '<button class="btn primary" data-action="addProgram">Create</button></div>';
  }
  html += '<div class="btn-row tight"><button class="mini-btn" data-action="renameProgram">' + icon('edit', 14) + 'Rename</button>' +
    (data.programs.length > 1 ? '<button class="mini-btn danger" data-action="deleteProgram">' + icon('trash', 14) + 'Delete program</button>' : '') + '</div>';

  var workouts = M.liveWorkouts(data);
  html += '<div class="section-title"><span>Workouts</span><span class="pill muted">' + workouts.length + '</span></div>';
  if (!workouts.length) html += '<p class="muted-text">No workouts yet — add one below.</p>';
  html += '<ul class="plan-list">' + workouts.map(function (w) {
    var open = ui.expandedWorkout === w.id;
    var exs = w.exercises || [];
    var color = safeColor(w.color);
    var sched = w.type === 'once' ? 'One-off · ' + fmtShort(w.date) : scheduleLabel(w, DAYS_SHORT, fmtShort);
    var body = '';
    if (open) {
      body = '<div class="plan-body">' +
        '<div class="label">Exercises</div>' +
        (exs.length ? '<ul class="ex-edit">' + exs.map(function (e) {
          return '<li><span class="ex-name">' + esc(e.name) + '</span><span class="meta-chip">' + esc(e.sets) + ' × ' + esc(e.reps) + '</span>' +
            '<button class="icon-btn sm del" data-action="removeExercise" data-wid="' + w.id + '" data-eid="' + e.id + '" aria-label="Remove exercise">' + icon('x', 14) + '</button></li>';
        }).join('') + '</ul>' : '<p class="muted-text">No exercises yet.</p>') +
        '<div class="ex-add">' +
          '<input id="exn_' + w.id + '" class="input" placeholder="Exercise name" autocomplete="off" data-enter="addExercise" data-id="' + w.id + '">' +
          '<input id="exs_' + w.id + '" class="input" placeholder="Sets" title="Sets, e.g. 3 or 2-3" data-enter="addExercise" data-id="' + w.id + '">' +
          '<input id="exr_' + w.id + '" class="input" placeholder="Reps" title="Reps, e.g. 10 or 8-12" data-enter="addExercise" data-id="' + w.id + '">' +
          '<button class="btn primary" data-action="addExercise" data-id="' + w.id + '">Add</button>' +
        '</div>' +
        '<div class="field"><div class="label">Color</div><div class="swatches">' +
          '<button class="swatch none' + (!color ? ' on' : '') + '" data-action="setWorkoutColor" data-id="' + w.id + '" data-color="" aria-label="No color">' + icon('x', 12) + '</button>' +
          COLORS.map(function (c) {
            return '<button class="swatch' + (color === c ? ' on' : '') + '" style="--sw:' + c + '" data-action="setWorkoutColor" data-id="' + w.id + '" data-color="' + c + '" aria-label="Color ' + c + '"></button>';
          }).join('') + '</div></div>' +
        (data.exerciseTags.length ? '<div class="field"><div class="label">Linked videos</div><div class="chips-wrap">' + data.exerciseTags.map(function (t) {
          var on = (w.tagIds || []).indexOf(t.id) !== -1;
          return '<button class="toggle-chip-btn' + (on ? ' on' : '') + '" data-action="toggleWorkoutTag" data-id="' + w.id + '" data-tag="' + t.id + '" aria-pressed="' + on + '">' + esc(t.name) + '</button>';
        }).join('') + '</div></div>' : '') +
        '<div class="btn-row tight"><button class="mini-btn" data-action="renameWorkout" data-id="' + w.id + '">' + icon('edit', 14) + 'Rename</button>' +
          '<button class="mini-btn danger" data-action="deleteWorkout" data-id="' + w.id + '">' + icon('trash', 14) + 'Delete workout</button></div>' +
        '</div>';
    }
    return '<li class="plan-item' + (open ? ' open' : '') + '"' + (color ? ' style="--wc:' + color + '"' : '') + '>' +
      '<button class="plan-head" data-action="toggleWorkoutExpand" data-id="' + w.id + '" aria-expanded="' + open + '">' +
        '<span class="color-bar"></span>' +
        '<span class="plan-title"><span class="item-text">' + esc(w.name) + '</span><span class="wk-meta">' + esc(sched) + (exs.length ? ' · ' + plural(exs.length, 'exercise') : '') + '</span></span>' +
        '<span class="chev">' + icon('chevD', 18) + '</span>' +
      '</button>' + body + '</li>';
  }).join('') + '</ul>';

  // Add workout form
  var isInterval = ui.newWorkoutType === 'interval';
  var dayBoxes = '';
  for (var i = 0; i < 7; i++) {
    var d = (i + data.prefs.weekStart) % 7;
    dayBoxes += '<label class="day-toggle"><input type="checkbox" class="sr" id="wd' + d + '"><span>' + DAYS_MIN[d] + '</span></label>';
  }
  html += '<div class="form-card"><div class="form-title">New workout</div>' +
    '<input id="workoutName" class="input" placeholder="e.g. Push day, Neck, Six pack" autocomplete="off" data-enter="addWorkout">' +
    '<div class="segmented" role="radiogroup">' +
      '<label><input type="radio" class="sr" name="wtype" value="weekly" data-change="setWorkoutType"' + (!isInterval ? ' checked' : '') + '><span>Weekdays</span></label>' +
      '<label><input type="radio" class="sr" name="wtype" value="interval" data-change="setWorkoutType"' + (isInterval ? ' checked' : '') + '><span>Every N days</span></label>' +
    '</div>' +
    (isInterval
      ? '<div class="inline-fields"><span>Every</span><input type="number" id="intervalDays" class="input num" min="1" max="365" value="2" inputmode="numeric"><span>days</span></div>'
      : '<div class="day-toggles">' + dayBoxes + '</div>') +
    '<div class="field"><div class="label">Starts</div><input type="date" id="workoutStart" class="input" value="' + today() + '"></div>' +
    tagPicker('wtag_', []) +
    '<div class="field"><div class="label">Color</div>' + colorRow('wcolor', null, true) + '</div>' +
    '<button class="btn primary full" data-action="addWorkout">' + icon('plus', 16) + 'Add workout</button></div>';

  // Exercise links
  html += '<div class="section-title"><span>Exercise videos</span></div>';
  html += data.exerciseTags.length ? '<ul class="link-list">' + data.exerciseTags.map(function (t) {
    var url = safeUrl(t.url);
    return '<li><div class="item-body"><span class="item-text">' + esc(t.name) + '</span>' +
      (url ? '<a class="small-link" href="' + esc(url) + '" target="_blank" rel="noopener">' + esc(displayHost(url)) + '</a>' : '') + '</div>' +
      '<button class="icon-btn sm del" data-action="deleteExerciseTag" data-id="' + t.id + '" aria-label="Delete link">' + icon('x', 14) + '</button></li>';
  }).join('') + '</ul>' : '<p class="muted-text">Save YouTube/TikTok links here and attach them to workouts.</p>';
  html += '<div class="stack"><input id="exTagName" class="input" placeholder="Name, e.g. Neck rotation" autocomplete="off" data-enter="addExerciseTag">' +
    '<div class="add-row"><input id="exTagUrl" class="input" type="url" placeholder="Link (YouTube, TikTok…)" autocomplete="off" data-enter="addExerciseTag">' +
    '<button class="btn primary" data-action="addExerciseTag">Add</button></div></div>';

  // Daily accessories
  html += '<div class="section-title"><span>Daily accessories</span><span class="muted-text">every day, separate from workouts</span></div>';
  html += data.dailyAccessories.length ? '<ul class="link-list">' + data.dailyAccessories.map(function (a) {
    return '<li><div class="item-body"><span class="item-text">' + esc(a.name) + '</span></div>' +
      '<button class="icon-btn sm del" data-action="removeAccessory" data-id="' + a.id + '" aria-label="Remove">' + icon('x', 14) + '</button></li>';
  }).join('') + '</ul>' : '';
  html += '<div class="add-row"><input id="accInput" class="input" placeholder="e.g. Scalp massage, Stretching" autocomplete="off" data-enter="addAccessory">' +
    '<button class="btn primary" data-action="addAccessory">Add</button></div>';
  return html;
}

function renderPeptideSheet() {
  var html = '';
  if (data.peptides.length) {
    html += '<ul class="plan-list">' + data.peptides.map(function (p) {
      var open = ui.expandedPeptide === p.id;
      var comps = (p.compounds || []).map(function (c) { return esc(c.name) + (c.mg ? ' ' + esc(c.mg) + 'mg' : ''); }).join(' + ') || 'No compounds';
      var body = '';
      if (open) {
        var conc = peptideConcentration(p);
        var row = function (label, value) { return value ? '<div class="kv"><span>' + label + '</span><span>' + value + '</span></div>' : ''; };
        var url = safeUrl(p.vendorSite);
        body = '<div class="plan-body">' +
          row('Dose', p.doseMg ? esc(formatDose(p.doseMg)) : '') +
          row('BAC water', p.bacQty ? esc(p.bacQty) + (/[a-z]/i.test(p.bacQty) ? '' : ' ml') + (p.bacStore ? ' · ' + esc(p.bacStore) : '') : '') +
          row('Source', url ? '<a href="' + esc(url) + '" target="_blank" rel="noopener">' + esc(displayHost(url)) + '</a>' : (p.vendorSite ? esc(p.vendorSite) : '')) +
          row('Cycle', p.cycleWeeks ? esc(p.cycleWeeks) + ' wk on' + (p.breakWeeks ? ' / ' + esc(p.breakWeeks) + ' wk off' : '') + (p.cycleStart ? ' · from ' + esc(fmtShort(p.cycleStart, new Date().getFullYear())) : '') : '') +
          row('Next cycle', p.nextCycle ? esc(p.nextCycle) : '') +
          (conc ? '<div class="callout">💉 <b>' + conc.mgPerMl + ' mg/ml</b>' +
            (conc.units != null ? ' · draw <b>' + conc.units + ' units</b> on a U-100 syringe for ' + esc(formatDose(p.doseMg)) : '') +
            ((p.compounds || []).length > 1 ? '<small>Blend: dose counts the total of all compounds.</small>' : '') + '</div>' : '') +
          '<div class="btn-row tight"><button class="mini-btn danger" data-action="deletePeptide" data-id="' + p.id + '">' + icon('trash', 14) + 'Delete peptide</button></div>' +
          '</div>';
      }
      return '<li class="plan-item' + (open ? ' open' : '') + '" style="--wc:' + (safeColor(p.color) || 'var(--accent)') + '">' +
        '<button class="plan-head" data-action="togglePeptideExpand" data-id="' + p.id + '" aria-expanded="' + open + '">' +
          '<span class="color-bar"></span><span class="plan-title"><span class="item-text">' + esc(p.name) + '</span><span class="wk-meta">' + comps + '</span></span>' +
          '<span class="chev">' + icon('chevD', 18) + '</span></button>' + body + '</li>';
    }).join('') + '</ul>';
  } else {
    html += '<p class="muted-text">No peptides yet.</p>';
  }

  if (ui.addPeptide) {
    var rows = ui.compoundRows.map(function (rid) {
      return '<div class="compound-row"><input id="pcn_' + rid + '" class="input" placeholder="Compound, e.g. GHK-Cu" autocomplete="off">' +
        '<input id="pcm_' + rid + '" class="input mg" placeholder="mg" inputmode="decimal">' +
        (ui.compoundRows.length > 1 ? '<button class="icon-btn sm del" data-action="removeCompoundRow" data-row="' + rid + '" aria-label="Remove compound">' + icon('x', 14) + '</button>' : '') + '</div>';
    }).join('');
    html += '<div class="form-card"><div class="form-title">New peptide</div>' +
      '<div class="field"><div class="label">Name</div><input id="pepName" class="input" placeholder="e.g. GHK-Cu or KLOW" autocomplete="off"></div>' +
      '<div class="field"><div class="label">Compounds &amp; mg per vial</div>' + rows +
        '<button class="btn dashed" data-action="addCompoundRow">' + icon('plus', 14) + 'Add compound</button></div>' +
      '<div class="grid2">' +
        '<div class="field"><div class="label">Default dose</div><input id="pepDose" class="input" placeholder="0.25 (mg) or 250mcg" inputmode="decimal"></div>' +
        '<div class="field"><div class="label">BAC water (ml)</div><input id="pepBacQty" class="input" placeholder="e.g. 2" inputmode="decimal"></div>' +
        '<div class="field"><div class="label">Weeks on</div><input id="pepCycleWeeks" class="input" placeholder="e.g. 8" inputmode="numeric"></div>' +
        '<div class="field"><div class="label">Weeks off</div><input id="pepBreakWeeks" class="input" placeholder="e.g. 4" inputmode="numeric"></div>' +
      '</div>' +
      '<div class="field"><div class="label">Cycle start</div><input id="pepCycleStart" class="input" type="date"></div>' +
      '<div class="grid2">' +
        '<div class="field"><div class="label">Source website</div><input id="pepVendor" class="input" placeholder="vendor.com" autocomplete="off"></div>' +
        '<div class="field"><div class="label">BAC bought at</div><input id="pepBacStore" class="input" placeholder="e.g. Amazon" autocomplete="off"></div>' +
      '</div>' +
      '<div class="field"><div class="label">Next cycle plan</div><input id="pepNextCycle" class="input" placeholder="e.g. BPC-157 in June, 0.5 mg/day" autocomplete="off"></div>' +
      '<div class="field"><div class="label">Color</div>' + colorRow('pepColor', COLORS[3], false) + '</div>' +
      '<div class="btn-row"><button class="btn primary" data-action="savePeptide">Save peptide</button><button class="btn ghost" data-action="toggleAddPeptide">Cancel</button></div></div>';
  } else {
    html += '<button class="btn dashed" data-action="toggleAddPeptide">' + icon('plus', 16) + 'Add peptide</button>';
  }
  return html;
}

function renderSettingsSheet() {
  var taskCount = 0, doneCount = 0;
  Object.keys(data.tasks).forEach(function (k) { taskCount += data.tasks[k].length; doneCount += data.tasks[k].filter(function (t) { return t.done; }).length; });
  var workoutCount = data.programs.reduce(function (s, p) { return s + p.workouts.filter(function (w) { return !w.deletedAt; }).length; }, 0);
  var sessions = Object.keys(data.workoutDone).reduce(function (s, k) { return s + data.workoutDone[k].length; }, 0);
  var doses = Object.keys(data.peptideLog).reduce(function (s, k) { return s + data.peptideLog[k].length; }, 0);
  var ws = data.prefs.weekStart;
  return '<div class="section-title"><span>Calendar</span></div>' +
    '<div class="setting-row"><span>Week starts on</span><div class="segmented compact">' +
      '<button class="' + (ws === 1 ? 'on' : '') + '" data-action="setWeekStart" data-v="1">Monday</button>' +
      '<button class="' + (ws === 0 ? 'on' : '') + '" data-action="setWeekStart" data-v="0">Sunday</button></div></div>' +
    '<div class="setting-row"><span>Appearance</span><div class="segmented compact">' +
      ['light', 'dark', 'system'].map(function (t) {
        return '<button class="' + (data.prefs.theme === t ? 'on' : '') + '" data-action="setTheme" data-v="' + t + '">' + (t === 'system' ? 'Auto' : t.charAt(0).toUpperCase() + t.slice(1)) + '</button>';
      }).join('') + '</div></div>' +
    '<div class="section-title"><span>Backup &amp; restore</span></div>' +
    '<div class="stats">' +
      '<div><b>' + taskCount + '</b><span>tasks (' + doneCount + ' done)</span></div>' +
      '<div><b>' + workoutCount + '</b><span>workouts in ' + plural(data.programs.length, 'program') + '</span></div>' +
      '<div><b>' + sessions + '</b><span>sessions logged</span></div>' +
      (data.peptides.length ? '<div><b>' + data.peptides.length + '</b><span>peptides, ' + plural(doses, 'dose') + '</span></div>' : '') +
      '<div><b>' + data.journal.notes.length + '</b><span>journal notes</span></div>' +
    '</div>' +
    '<div class="btn-row"><button class="btn primary" data-action="exportBackup">' + icon('download', 16) + 'Export backup</button>' +
      '<button class="btn ghost" data-action="importBackup">' + icon('upload', 16) + 'Import</button></div>' +
    '<p class="muted-text">Everything is stored only on this device. Export a backup now and then — clearing the browser or losing the phone deletes it.</p>' +
    (storageError ? '<p class="error-text">' + esc(storageError) + '</p>' : '');
}

var SHEETS = {
  pending: function () { return sheet('Pending tasks', renderPendingSheet()); },
  focus: function () { return sheet('Focus', renderFocusSheet()); },
  history: function () { return sheet(mode() === 'sport' ? 'Workout history' : 'Completed tasks', renderHistorySheet()); },
  plan: function () { return sheet('Workout plan', renderPlanSheet(), true); },
  peptides: function () { return sheet('My peptides', renderPeptideSheet(), true); },
  settings: function () { return sheet('Settings', renderSettingsSheet()); }
};

/* ───────────── toast ───────────── */

var toastTimer = null;
function showToast(message, undoSnapshot) {
  ui.toast = { message: message, undo: undoSnapshot || null };
  clearTimeout(toastTimer);
  toastTimer = setTimeout(function () { ui.toast = null; renderToast(); }, undoSnapshot ? 6000 : 3000);
}
function renderToast() {
  var root = document.getElementById('toast-root');
  if (!root) return;
  root.innerHTML = ui.toast
    ? '<div class="toast" role="status"><span>' + esc(ui.toast.message) + '</span>' + (ui.toast.undo ? '<button data-action="undo">Undo</button>' : '') + '</div>'
    : '';
}

/* ───────────── render ───────────── */

function snapshot() {
  var vals = {};
  document.querySelectorAll('input[id], select[id], textarea[id]').forEach(function (el) {
    if (el.type === 'file') return;
    vals[el.id] = el.type === 'checkbox' || el.type === 'radio' ? { c: el.checked } : { v: el.value };
  });
  var a = document.activeElement;
  var focus = null;
  if (a && a.id && /^(INPUT|SELECT|TEXTAREA)$/.test(a.tagName)) {
    focus = { id: a.id };
    try { focus.s = a.selectionStart; focus.e = a.selectionEnd; } catch (e) { /* not a text input */ }
  }
  var scroll = {};
  document.querySelectorAll('[data-scroll]').forEach(function (el) { scroll[el.dataset.scroll] = el.scrollTop; });
  return { vals: vals, focus: focus, scroll: scroll };
}

function restore(s, keepFocus) {
  Object.keys(s.vals).forEach(function (id) {
    var el = document.getElementById(id);
    if (!el) return;
    var v = s.vals[id];
    if ('c' in v) el.checked = v.c;
    else el.value = v.v;
  });
  document.querySelectorAll('[data-scroll]').forEach(function (el) {
    if (s.scroll[el.dataset.scroll] != null) el.scrollTop = s.scroll[el.dataset.scroll];
  });
  if (keepFocus && s.focus) {
    var f = document.getElementById(s.focus.id);
    if (f) {
      f.focus({ preventScroll: true });
      try { if (s.focus.s != null) f.setSelectionRange(s.focus.s, s.focus.e); } catch (e) { /* ignore */ }
    }
  }
}

/**
 * Re-render everything. Typed-but-unsaved input values, focus and sheet scroll are carried over,
 * so opening a sub-form or changing a color never wipes what you were typing.
 */
function render(opts) {
  opts = opts || {};
  var snap = snapshot();
  var m = mode();
  document.body.dataset.mode = m;
  document.body.dataset.theme = data.prefs.theme;
  document.body.classList.toggle('sheet-open', !!ui.sheet);

  var main;
  if (m === 'journal') main = renderJournal();
  else {
    var dayPanel = m === 'sport' ? renderSportDay() : m === 'peptides' ? renderPeptideDay() : renderTaskDay();
    main = '<main class="layout">' + renderCalendar() + '<div class="side">' + dayPanel + '</div></main>';
  }
  document.getElementById('app').innerHTML = renderHeader() + renderTabs() + renderToolbar() + renderBanner() + main;
  document.getElementById('sheet-root').innerHTML = ui.sheet && SHEETS[ui.sheet] ? SHEETS[ui.sheet]() : '';
  ui.sheetFresh = false;
  ui.lastAdded = null;
  restore(snap, opts.keepFocus !== false);
  var nb = document.getElementById('noteBody');
  if (nb) autoGrow(nb);
  var ntl = document.getElementById('noteTitle');
  if (ntl) autoGrow(ntl);
  renderToast();
  if (opts.focus) {
    var el = document.getElementById(opts.focus);
    if (el) { el.focus({ preventScroll: !!opts.preventScroll }); if (opts.select && el.select) el.select(); }
  }
  maybeReload();
}

/* ───────────── actions ───────────── */

function blurActive() {
  var a = document.activeElement;
  if (a && a !== document.body && a.blur) a.blur();
}

function navigate() { ui.editing = null; blurActive(); render({ keepFocus: false }); }

function setMonth(y, m) {
  ui.year = y; ui.month = m;
  var n = new Date();
  ui.selected = y === n.getFullYear() && m === n.getMonth() ? todayKey(n) : null;
  navigate();
}

function scrollDayIntoView() {
  if (window.innerWidth > 760) return;
  setTimeout(function () {
    var p = document.querySelector('.day-card');
    if (!p) return;
    var r = p.getBoundingClientRect();
    if (r.top > window.innerHeight - 160) p.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }, 40);
}

function activeWorkouts() { return M.activeProgram(data).workouts; }

var actions = {
  /* navigation */
  prevMonth: function () { setMonth(ui.month === 0 ? ui.year - 1 : ui.year, (ui.month + 11) % 12); },
  nextMonth: function () { setMonth(ui.month === 11 ? ui.year + 1 : ui.year, (ui.month + 1) % 12); },
  goToday: function () {
    var n = new Date();
    ui.year = n.getFullYear(); ui.month = n.getMonth(); ui.selected = todayKey(n);
    navigate(); scrollDayIntoView();
  },
  selectDate: function (d) { ui.selected = d.key; ui.onceForm = false; navigate(); scrollDayIntoView(); },
  goToDate: function (d) {
    var p = parseKey(d.key);
    ui.year = p.y; ui.month = p.m; ui.selected = d.key; ui.sheet = null;
    navigate(); scrollDayIntoView();
  },
  setMode: function (d) {
    data.prefs.mode = d.mode;
    ui.sheet = null; ui.editing = null; ui.onceForm = false;
    persist(); navigate();
    if (d.mode === 'sport' && !M.liveWorkouts(data).length) actions.openSheet({ sheet: 'plan' });
    if (d.mode === 'peptides' && !data.peptides.length) actions.openSheet({ sheet: 'peptides' });
  },
  openSheet: function (d) {
    if (ui.sheet === d.sheet) return actions.closeSheet();
    ui.sheet = d.sheet; ui.sheetFresh = true; ui.historyLimit = 30;
    if (d.sheet === 'peptides' && !data.peptides.length && !ui.addPeptide) { ui.addPeptide = true; ui.compoundRows = [uid()]; }
    blurActive(); render({ keepFocus: false });
  },
  closeSheet: function () { ui.sheet = null; ui.addProgram = false; render({ keepFocus: false }); },
  moreHistory: function () { ui.historyLimit += 30; render(); },
  undo: function () {
    if (!ui.toast || !ui.toast.undo) return;
    data = normalize(JSON.parse(ui.toast.undo));
    ui.toast = null;
    commit();
  },

  /* tasks */
  addTask: function () {
    var text = val('taskInput');
    if (!text || !ui.selected) return;
    var id = uid();
    (data.tasks[ui.selected] = data.tasks[ui.selected] || []).push({ id: id, text: text, done: false });
    clear('taskInput');
    ui.lastAdded = id;
    commit({ focus: 'taskInput', preventScroll: true });
  },
  toggleTask: function (d) {
    var t = M.toggleTask(data, d.key, +d.id, today());
    if (t && t.done) vibrate(40);
    commit({ keepFocus: false });
  },
  deleteTask: function (d) { withUndo('Task deleted', function () { M.removeTask(data, d.key, +d.id); }); },
  togglePin: function (d) {
    var key = d.key, id = +d.id;
    if (M.isPinned(data, key, id)) data.focusList = data.focusList.filter(function (f) { return !(f.key === key && f.taskId === id); });
    else data.focusList.push({ key: key, taskId: id });
    commit({ keepFocus: false });
  },
  clearFocusDone: function () {
    withUndo('Completed tasks unpinned', function () {
      data.focusList = data.focusList.filter(function (f) { var t = M.findTask(data, f.key, f.taskId); return t && !t.done; });
    });
  },
  moveToToday: function (d) { withUndo('Moved to today', function () { M.moveTask(data, d.key, +d.id, today()); }); },
  moveAllOverdue: function () {
    var t = today();
    withUndo('Overdue tasks moved to today', function () {
      Object.keys(data.tasks).filter(function (k) { return k < t; }).forEach(function (k) {
        data.tasks[k].filter(function (x) { return !x.done; }).forEach(function (x) { M.moveTask(data, k, x.id, t); });
      });
    });
  },
  startEdit: function (key, id) {
    ui.editing = { key: key, id: id };
    render({ focus: 'editInput', select: true });
  },
  saveEdit: function () {
    if (!ui.editing) return;
    var text = val('editInput');
    var t = M.findTask(data, ui.editing.key, ui.editing.id);
    ui.editing = null;
    if (t && text) t.text = text;
    commit({ keepFocus: false });
  },
  cancelEdit: function () { ui.editing = null; render({ keepFocus: false }); },

  /* training: day */
  toggleWorkout: function (d) {
    var w = M.findWorkout(data, +d.id);
    if (!w) return;
    if (M.toggleWorkout(data, d.key, w, today())) vibrate(40);
    commit({ keepFocus: false });
  },
  toggleExercise: function (d) {
    var w = M.findWorkout(data, +d.wid);
    if (!w) return;
    M.toggleExercise(data, d.key, w, +d.eid, today());
    vibrate(25);
    commit({ keepFocus: false });
  },
  toggleAccessory: function (d) {
    var list = data.accessoryDone[d.key] || (data.accessoryDone[d.key] = []);
    var id = +d.id, i = list.indexOf(id);
    if (i === -1) list.push(id); else list.splice(i, 1);
    if (!list.length) delete data.accessoryDone[d.key];
    vibrate(25);
    commit({ keepFocus: false });
  },
  toggleOnceForm: function () {
    ui.onceForm = !ui.onceForm;
    render(ui.onceForm ? { focus: 'onceInput' } : {});
  },
  addOnceWorkout: function () {
    var name = val('onceInput');
    if (!name || !ui.selected) return;
    activeWorkouts().push({ id: uid(), name: name, type: 'once', date: ui.selected, tagIds: selectedTagIds('oncetag_'), color: radioValue('occolor') || null });
    ui.onceForm = false;
    commit();
  },
  deleteWorkout: function (d) {
    var id = +d.id;
    var w = M.findWorkout(data, id);
    if (!w) return;
    withUndo('Workout deleted', function () {
      var prog = M.activeProgram(data);
      if (w.type === 'once') prog.workouts = prog.workouts.filter(function (x) { return x.id !== id; });
      else w.deletedAt = today(); // keep it on past days so history stays intact
      if (ui.expandedWorkout === id) ui.expandedWorkout = null;
    });
  },

  /* training: plan */
  switchProgram: function (d) { data.activeProgramId = +d.id; ui.expandedWorkout = null; commit({ keepFocus: false }); },
  toggleAddProgram: function () { ui.addProgram = !ui.addProgram; render(ui.addProgram ? { focus: 'newProgramName' } : {}); },
  addProgram: function () {
    var name = val('newProgramName');
    if (!name) return;
    var p = { id: uid(), name: name, workouts: [] };
    data.programs.push(p);
    data.activeProgramId = p.id;
    ui.addProgram = false; ui.expandedWorkout = null;
    clear('newProgramName');
    commit({ keepFocus: false });
  },
  renameProgram: function () {
    var p = M.activeProgram(data);
    var name = window.prompt('Program name', p.name);
    if (name && name.trim()) { p.name = name.trim(); commit(); }
  },
  deleteProgram: function () {
    var p = M.activeProgram(data);
    if (data.programs.length <= 1) return;
    if (!window.confirm('Delete program "' + p.name + '" and all its workouts?')) return;
    withUndo('Program deleted', function () {
      data.programs = data.programs.filter(function (x) { return x.id !== p.id; });
      data.activeProgramId = data.programs[0].id;
      ui.expandedWorkout = null;
    });
  },
  toggleWorkoutExpand: function (d) { ui.expandedWorkout = ui.expandedWorkout === +d.id ? null : +d.id; render(); },
  renameWorkout: function (d) {
    var w = M.findWorkout(data, +d.id);
    var name = w && window.prompt('Workout name', w.name);
    if (name && name.trim()) { w.name = name.trim(); commit(); }
  },
  setWorkoutColor: function (d) {
    var w = M.findWorkout(data, +d.id);
    if (w) { w.color = d.color || null; commit({ keepFocus: false }); }
  },
  toggleWorkoutTag: function (d) {
    var w = M.findWorkout(data, +d.id);
    if (!w) return;
    var tag = +d.tag;
    w.tagIds = w.tagIds || [];
    var i = w.tagIds.indexOf(tag);
    if (i === -1) w.tagIds.push(tag); else w.tagIds.splice(i, 1);
    commit({ keepFocus: false });
  },
  addExercise: function (d) {
    var wid = +d.id;
    var w = M.findWorkout(data, wid);
    var name = val('exn_' + wid);
    if (!w || !name) { var el = document.getElementById('exn_' + wid); if (el) el.focus(); return; }
    (w.exercises = w.exercises || []).push({ id: uid(), name: name, sets: val('exs_' + wid) || '3', reps: val('exr_' + wid) || '10' });
    clear('exn_' + wid, 'exs_' + wid, 'exr_' + wid);
    commit({ focus: 'exn_' + wid, preventScroll: true });
  },
  removeExercise: function (d) {
    var w = M.findWorkout(data, +d.wid);
    if (!w) return;
    withUndo('Exercise removed', function () { w.exercises = (w.exercises || []).filter(function (e) { return e.id !== +d.eid; }); });
  },
  setWorkoutType: function (d, el) { ui.newWorkoutType = el.value; render(); },
  addWorkout: function () {
    var name = val('workoutName');
    if (!name) { showToast('Give the workout a name'); renderToast(); document.getElementById('workoutName').focus(); return; }
    var start = val('workoutStart') || today();
    var w;
    if (ui.newWorkoutType === 'interval') {
      var n = parseInt(val('intervalDays'), 10);
      w = { id: uid(), name: name, type: 'interval', intervalDays: n > 0 ? n : 1, startDate: start };
    } else {
      var days = [];
      for (var i = 0; i < 7; i++) if (checked('wd' + i)) days.push(i);
      if (!days.length) { showToast('Pick at least one weekday'); renderToast(); return; }
      w = { id: uid(), name: name, type: 'weekly', days: days, startDate: start };
    }
    w.tagIds = selectedTagIds('wtag_');
    w.color = radioValue('wcolor') || null;
    activeWorkouts().push(w);
    clear('workoutName');
    document.querySelectorAll('.day-toggles input, input[id^="wtag_"]').forEach(function (el) { el.checked = false; });
    var none = document.getElementById('wcolor_none'); if (none) none.checked = true;
    showToast('Workout added');
    commit({ keepFocus: false });
  },
  addExerciseTag: function () {
    var name = val('exTagName');
    var url = safeUrl(val('exTagUrl'));
    if (!name || !url) { showToast(!name ? 'Add a name for the link' : 'Add a valid link'); renderToast(); return; }
    data.exerciseTags.push({ id: uid(), name: name, url: url });
    clear('exTagName', 'exTagUrl');
    commit({ focus: 'exTagName', preventScroll: true });
  },
  deleteExerciseTag: function (d) {
    var id = +d.id;
    withUndo('Link deleted', function () {
      data.exerciseTags = data.exerciseTags.filter(function (t) { return t.id !== id; });
      data.programs.forEach(function (p) {
        p.workouts.forEach(function (w) { if (w.tagIds) w.tagIds = w.tagIds.filter(function (t) { return t !== id; }); });
      });
    });
  },
  addAccessory: function () {
    var name = val('accInput');
    if (!name) return;
    data.dailyAccessories.push({ id: uid(), name: name });
    clear('accInput');
    commit({ focus: 'accInput', preventScroll: true });
  },
  removeAccessory: function (d) {
    withUndo('Removed', function () { data.dailyAccessories = data.dailyAccessories.filter(function (a) { return a.id !== +d.id; }); });
  },

  /* peptides */
  togglePeptideExpand: function (d) { ui.expandedPeptide = ui.expandedPeptide === +d.id ? null : +d.id; render(); },
  toggleAddPeptide: function () {
    ui.addPeptide = !ui.addPeptide;
    ui.compoundRows = ui.addPeptide ? [uid()] : [];
    render(ui.addPeptide ? { focus: 'pepName' } : {});
  },
  addCompoundRow: function () {
    var rid = uid();
    ui.compoundRows.push(rid);
    render({ focus: 'pcn_' + rid });
  },
  removeCompoundRow: function (d) {
    ui.compoundRows = ui.compoundRows.filter(function (r) { return r !== +d.row; });
    render();
  },
  savePeptide: function () {
    var name = val('pepName');
    if (!name) { showToast('Enter a peptide name'); renderToast(); document.getElementById('pepName').focus(); return; }
    var compounds = [];
    ui.compoundRows.forEach(function (rid) {
      var cn = val('pcn_' + rid);
      if (cn) compounds.push({ name: cn, mg: val('pcm_' + rid) });
    });
    data.peptides.push({
      id: uid(), name: name, compounds: compounds,
      vendorSite: val('pepVendor'), bacStore: val('pepBacStore'), bacQty: val('pepBacQty'),
      doseMg: val('pepDose'), cycleWeeks: val('pepCycleWeeks'), breakWeeks: val('pepBreakWeeks'),
      cycleStart: val('pepCycleStart'), nextCycle: val('pepNextCycle'),
      color: radioValue('pepColor') || COLORS[3]
    });
    ui.addPeptide = false; ui.compoundRows = [];
    showToast('Peptide saved');
    commit({ keepFocus: false });
  },
  deletePeptide: function (d) {
    var id = +d.id;
    withUndo('Peptide deleted', function () {
      data.peptides = data.peptides.filter(function (p) { return p.id !== id; });
      ui.expandedPeptide = null;
    });
  },
  logDose: function (d) {
    var pid = parseInt(val('pepLogSelect'), 10);
    var p = data.peptides.find(function (x) { return x.id === pid; });
    if (!p) return;
    var dose = val('pepLogDose') || p.doseMg || '';
    (data.peptideLog[d.key] = data.peptideLog[d.key] || []).push({ id: uid(), peptideId: pid, dose: dose });
    clear('pepLogDose');
    vibrate(30);
    commit({ keepFocus: false });
  },
  deleteLog: function (d) {
    withUndo('Dose removed', function () {
      data.peptideLog[d.key] = (data.peptideLog[d.key] || []).filter(function (l) { return l.id !== +d.id; });
      if (!data.peptideLog[d.key].length) delete data.peptideLog[d.key];
    });
  },

  /* settings */
  setTheme: function (d) { data.prefs.theme = d.v; commit({ keepFocus: false }); },
  setWeekStart: function (d) { data.prefs.weekStart = +d.v === 1 ? 1 : 0; commit({ keepFocus: false }); },
  exportBackup: function () {
    var blob = new Blob([JSON.stringify(exportPayload(data), null, 2)], { type: 'application/json' });
    var url = URL.createObjectURL(blob);
    var a = document.createElement('a');
    a.href = url;
    a.download = 'calendar-backup-' + today() + '.json';
    document.body.appendChild(a);
    a.click();
    setTimeout(function () { a.remove(); URL.revokeObjectURL(url); }, 1000);
    showToast('Backup exported'); renderToast();
  },
  importBackup: function () {
    var input = document.createElement('input');
    input.type = 'file';
    input.accept = '.json,application/json';
    input.style.display = 'none';
    input.addEventListener('change', function () {
      var file = input.files && input.files[0];
      input.remove();
      if (!file) return;
      var reader = new FileReader();
      reader.onload = function () {
        var raw;
        try { raw = JSON.parse(reader.result); } catch (e) { window.alert('That file is not a valid backup (could not read JSON).'); return; }
        if (!looksLikeAppData(raw)) { window.alert('That file does not look like a Task Calendar backup.'); return; }
        if (!window.confirm('Replace ALL current data with this backup? You can undo right after.')) return;
        withUndo('Backup restored', function () {
          data = normalize(raw);
          ui.sheet = null; ui.expandedWorkout = null; ui.expandedPeptide = null;
        });
      };
      reader.readAsText(file);
    });
    document.body.appendChild(input);
    input.click();
  }
};

Object.assign(actions, journalActions);

/* ───────────── events ───────────── */

document.addEventListener('click', function (e) {
  var el = e.target.closest('[data-action]');
  if (!el || !actions[el.dataset.action]) return;
  if (el.tagName !== 'A') e.preventDefault();
  actions[el.dataset.action](el.dataset, el, e);
});

document.addEventListener('input', function (e) {
  if (e.target.dataset && e.target.dataset.jfield) onJournalInput(e.target);
});

document.addEventListener('change', function (e) {
  var a = e.target.dataset && e.target.dataset.change;
  if (a && actions[a]) actions[a](e.target.dataset, e.target, e);
});

document.addEventListener('keydown', function (e) {
  var t = e.target;
  if (e.key === 'Enter' && t.dataset && t.dataset.enter && !e.isComposing) {
    e.preventDefault();
    actions[t.dataset.enter](t.dataset, t, e);
  } else if (e.key === 'Escape') {
    if (ui.editing) actions.cancelEdit();
    else if (ui.sheet) actions.closeSheet();
  }
});

document.addEventListener('focusout', function (e) {
  if (e.target.id !== 'editInput') return;
  setTimeout(function () {
    if (ui.editing && (!document.activeElement || document.activeElement.id !== 'editInput')) actions.saveEdit();
  }, 0);
});

document.addEventListener('dblclick', function (e) {
  var it = e.target.closest('[data-task-id]');
  if (it && !e.target.closest('button')) actions.startEdit(it.dataset.taskKey, +it.dataset.taskId);
});

// Long-press a task to edit (touch), swipe the calendar to change month.
var press = null;
var swipe = null;
document.addEventListener('touchstart', function (e) {
  var p = e.touches[0];
  var cal = e.target.closest('[data-swipe]');
  swipe = cal ? { x: p.clientX, y: p.clientY } : null;
  var it = e.target.closest('[data-task-id]');
  if (!it || e.target.closest('button')) return;
  press = {
    x: p.clientX, y: p.clientY,
    timer: setTimeout(function () {
      press = null;
      vibrate([30, 20, 30]);
      actions.startEdit(it.dataset.taskKey, +it.dataset.taskId);
    }, 500)
  };
}, { passive: true });
function cancelPress() { if (press) { clearTimeout(press.timer); press = null; } }
document.addEventListener('touchmove', function (e) {
  if (!press) return;
  var p = e.touches[0];
  if (Math.abs(p.clientX - press.x) > 10 || Math.abs(p.clientY - press.y) > 10) cancelPress();
}, { passive: true });
document.addEventListener('touchend', function (e) {
  cancelPress();
  if (!swipe) return;
  var p = e.changedTouches[0];
  var dx = p.clientX - swipe.x, dy = p.clientY - swipe.y;
  swipe = null;
  if (Math.abs(dx) > 50 && Math.abs(dx) > Math.abs(dy) * 1.5) (dx < 0 ? actions.nextMonth : actions.prevMonth)();
}, { passive: true });
document.addEventListener('touchcancel', function () { cancelPress(); swipe = null; }, { passive: true });

// Re-render when the day rolls over (e.g. app left open overnight).
var lastToday = today();
function checkDayChange() {
  var t = today();
  if (t === lastToday) return;
  if (ui.selected === lastToday) { var p = parseKey(t); ui.year = p.y; ui.month = p.m; ui.selected = t; }
  lastToday = t;
  render();
}
document.addEventListener('visibilitychange', function () {
  if (document.hidden) { flushJournal(); if (pendingReload) pendingReload(); }
  else { checkDayChange(); checkReminders(); }
});
window.addEventListener('pagehide', flushJournal);
setInterval(checkDayChange, 60000);
setInterval(checkReminders, 30000);

/* ───────────── updates (service worker) ───────────── */

var pendingReload = null;
function isBusy() {
  var a = document.activeElement;
  return !!(ui.sheet || ui.editing || (a && /^(INPUT|TEXTAREA|SELECT)$/.test(a.tagName) && a.value));
}
function maybeReload() {
  if (pendingReload && !isBusy()) setTimeout(function () { if (pendingReload && !isBusy()) pendingReload(); }, 400);
}
if ('serviceWorker' in navigator) {
  var hadController = !!navigator.serviceWorker.controller;
  navigator.serviceWorker.register('sw.js').catch(function () {});
  navigator.serviceWorker.addEventListener('controllerchange', function () {
    if (!hadController) return; // first install, page is already current
    var reloading = false;
    pendingReload = function () { if (reloading) return; reloading = true; window.location.reload(); };
    maybeReload(); // otherwise waits until you stop typing / close the sheet / leave the app
  });
}

/* ───────────── start ───────────── */

// Tapping a reminder notification opens its note.
if ('serviceWorker' in navigator) {
  navigator.serviceWorker.addEventListener('message', function (e) {
    if (e.data && e.data.openNote) openNoteById(+e.data.openNote);
  });
}
var startNote = +(new URLSearchParams(window.location.search).get('note') || 0);
if (startNote && findNote(startNote)) { data.prefs.mode = 'journal'; ui.openNote = startNote; }
if (startNote) { try { history.replaceState(null, '', window.location.pathname); } catch (e) { /* ignore */ } }

render({ keepFocus: false });
checkReminders();

// Exposed for debugging in the console only.
window.__calendar = { get data() { return data; }, ui: ui, actions: actions };
