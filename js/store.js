// Persistence: one versioned object in localStorage, migrated from the old five separate keys.

export var STORAGE_KEY = 'task-calendar:v2';
export var DATA_VERSION = 2;

export var LEGACY_KEYS = {
  tasks: 'task-calendar-data',
  sport: 'sport-workouts',
  tags: 'exercise-tags',
  focus: 'focus-list',
  peptides: 'peptide-data'
};

export function emptyData() {
  return {
    version: DATA_VERSION,
    tasks: {},
    focusList: [],
    programs: [{ id: 1, name: 'Program 1', workouts: [] }],
    activeProgramId: 1,
    workoutDone: {},
    workoutCompletedAt: {},
    exerciseDone: {},
    dailyAccessories: [],
    accessoryDone: {},
    exerciseTags: [],
    peptides: [],
    peptideLog: {},
    journal: { notes: [] },
    prefs: { mode: 'tasks', weekStart: 0, theme: 'light' }
  };
}

function isObj(v) { return v !== null && typeof v === 'object' && !Array.isArray(v); }
function obj(v) { return isObj(v) ? v : {}; }
function arr(v) { return Array.isArray(v) ? v : []; }

/** Keep only map entries whose value is an array (e.g. { "2026-01-01": [...] }). */
function mapOfArrays(v) {
  var out = {};
  Object.keys(obj(v)).forEach(function (k) { if (Array.isArray(v[k])) out[k] = v[k]; });
  return out;
}

var KNOWN_FIELDS = ['journal', 'tasks', 'programs', 'workouts', 'focusList', 'peptides', 'peptideLog', 'workoutDone', 'exerciseTags', 'dailyAccessories'];

export function looksLikeAppData(raw) {
  return isObj(raw) && KNOWN_FIELDS.some(function (f) { return f in raw; });
}

/** Turn anything we have ever stored or exported (v1 backups included) into a valid v2 object. */
export function normalize(raw) {
  raw = obj(raw);
  var d = emptyData();
  d.tasks = mapOfArrays(raw.tasks);
  d.focusList = arr(raw.focusList).filter(function (f) { return isObj(f) && typeof f.key === 'string'; });
  d.workoutDone = mapOfArrays(raw.workoutDone);
  d.workoutCompletedAt = obj(raw.workoutCompletedAt);
  d.exerciseDone = obj(raw.exerciseDone);
  d.dailyAccessories = arr(raw.dailyAccessories);
  d.accessoryDone = mapOfArrays(raw.accessoryDone);
  d.exerciseTags = arr(raw.exerciseTags);
  d.peptides = arr(raw.peptides).filter(isObj);
  d.peptideLog = mapOfArrays(raw.peptideLog);
  d.journal = {
    notes: arr(obj(raw.journal).notes).filter(isObj).map(function (n) {
      return Object.assign({}, n, { title: String(n.title || ''), body: String(n.body || ''), items: arr(n.items).filter(isObj) });
    })
  };

  var programs = arr(raw.programs).filter(isObj);
  if (programs.length) {
    d.programs = programs.map(function (p) {
      return { id: p.id, name: String(p.name || 'Program'), workouts: arr(p.workouts).filter(isObj) };
    });
    var activeOk = d.programs.some(function (p) { return p.id === raw.activeProgramId; });
    d.activeProgramId = activeOk ? raw.activeProgramId : d.programs[0].id;
  } else {
    // v1 data before programs existed kept a flat "workouts" list.
    d.programs = [{ id: 1, name: 'Program 1', workouts: arr(raw.workouts).filter(isObj) }];
    d.activeProgramId = 1;
  }

  var prefs = obj(raw.prefs);
  d.prefs.mode = ['tasks', 'sport', 'peptides', 'journal'].indexOf(prefs.mode) !== -1 ? prefs.mode : 'tasks';
  d.prefs.weekStart = prefs.weekStart === 1 ? 1 : 0;
  d.prefs.theme = ['light', 'dark', 'system'].indexOf(prefs.theme) !== -1 ? prefs.theme : 'light';
  return d;
}

function parse(json) {
  try { return JSON.parse(json); } catch (e) { return undefined; }
}

/** Gather the pre-v2 keys into one raw object (null if none exist). */
export function readLegacy(storage) {
  var tasks = parse(storage.getItem(LEGACY_KEYS.tasks));
  var sport = parse(storage.getItem(LEGACY_KEYS.sport));
  var tags = parse(storage.getItem(LEGACY_KEYS.tags));
  var focus = parse(storage.getItem(LEGACY_KEYS.focus));
  var pep = parse(storage.getItem(LEGACY_KEYS.peptides));
  if (tasks == null && sport == null && tags == null && focus == null && pep == null) return null;
  var raw = Object.assign({}, obj(sport));
  raw.tasks = tasks;
  raw.exerciseTags = tags;
  raw.focusList = focus;
  raw.peptides = obj(pep).peptides;
  raw.peptideLog = obj(pep).peptideLog;
  return raw;
}

/**
 * Load app data. Never throws. If the stored JSON is unreadable it is copied aside
 * (not overwritten) and `error` is set so the UI can warn.
 */
export function load(storage) {
  var json;
  try { json = storage.getItem(STORAGE_KEY); } catch (e) { return { data: emptyData(), error: 'Storage is not available in this browser.' }; }
  if (json != null) {
    var raw = parse(json);
    if (raw !== undefined && isObj(raw)) return { data: normalize(raw), migrated: false };
    try { storage.setItem(STORAGE_KEY + ':unreadable-' + Date.now(), json); } catch (e) { /* ignore */ }
    return { data: emptyData(), error: 'Saved data could not be read. A copy was kept; restore a backup if needed.' };
  }
  var legacy = null;
  try { legacy = readLegacy(storage); } catch (e) { /* ignore */ }
  if (legacy) return { data: normalize(legacy), migrated: true };
  return { data: emptyData(), migrated: false };
}

export function save(storage, data) {
  try {
    storage.setItem(STORAGE_KEY, JSON.stringify(data));
    return { ok: true };
  } catch (e) {
    var full = e && (e.name === 'QuotaExceededError' || e.code === 22 || e.code === 1014);
    return { ok: false, error: full ? 'Storage is full.' : 'Storage is blocked or unavailable.' };
  }
}

export function exportPayload(data, now) {
  var out = Object.assign({ app: 'task-calendar', exportedAt: (now || new Date()).toISOString() }, data);
  out.version = DATA_VERSION;
  return out;
}
