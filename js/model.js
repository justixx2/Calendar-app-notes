// Data operations on the app's single data object. Pure (no DOM, no storage) so they can be tested.
import { isWorkoutScheduled } from './schedule.js';

export function activeProgram(data) {
  for (var i = 0; i < data.programs.length; i++) {
    if (data.programs[i].id === data.activeProgramId) return data.programs[i];
  }
  return data.programs[0] || null;
}

/** Workouts of the active program that have not been deleted. */
export function liveWorkouts(data) {
  var p = activeProgram(data);
  return p ? p.workouts.filter(function (w) { return !w.deletedAt; }) : [];
}

/** Workouts of the active program on a given day (including ones deleted after that day). */
export function workoutsForDay(data, key) {
  var p = activeProgram(data);
  if (!p) return [];
  return p.workouts.filter(function (w) { return isWorkoutScheduled(w, key); });
}

export function findWorkout(data, id) {
  for (var i = 0; i < data.programs.length; i++) {
    var ws = data.programs[i].workouts;
    for (var j = 0; j < ws.length; j++) if (ws[j].id === id) return ws[j];
  }
  return null;
}

export function findTask(data, key, id) {
  var list = data.tasks[key] || [];
  for (var i = 0; i < list.length; i++) if (list[i].id === id) return list[i];
  return null;
}

export function isWorkoutDone(data, key, wid) {
  return (data.workoutDone[key] || []).indexOf(wid) !== -1;
}

export function doneExerciseIds(data, key, wid) {
  return (data.exerciseDone[key] && data.exerciseDone[key][wid]) || [];
}

/** Count only exercises that still exist on the workout. */
export function exerciseProgress(data, key, workout) {
  var exs = workout.exercises || [];
  var done = doneExerciseIds(data, key, workout.id);
  var n = 0;
  for (var i = 0; i < exs.length; i++) if (done.indexOf(exs[i].id) !== -1) n++;
  return { done: n, total: exs.length };
}

function setWorkoutDone(data, key, wid, done, completedKey) {
  var list = data.workoutDone[key] || (data.workoutDone[key] = []);
  var idx = list.indexOf(wid);
  if (done && idx === -1) {
    list.push(wid);
    if (!data.workoutCompletedAt[key]) data.workoutCompletedAt[key] = {};
    data.workoutCompletedAt[key][wid] = completedKey;
  } else if (!done && idx !== -1) {
    list.splice(idx, 1);
    if (data.workoutCompletedAt[key]) {
      delete data.workoutCompletedAt[key][wid];
      if (!Object.keys(data.workoutCompletedAt[key]).length) delete data.workoutCompletedAt[key];
    }
  }
  if (!list.length) delete data.workoutDone[key];
}

function setExercisesDone(data, key, workout, done) {
  if (!(workout.exercises && workout.exercises.length)) return;
  if (!data.exerciseDone[key]) data.exerciseDone[key] = {};
  if (done) {
    data.exerciseDone[key][workout.id] = workout.exercises.map(function (e) { return e.id; });
  } else {
    delete data.exerciseDone[key][workout.id];
    if (!Object.keys(data.exerciseDone[key]).length) delete data.exerciseDone[key];
  }
}

/** Tick/untick a whole workout. Its exercises follow so the two never disagree. */
export function toggleWorkout(data, key, workout, completedKey) {
  var done = !isWorkoutDone(data, key, workout.id);
  setWorkoutDone(data, key, workout.id, done, completedKey);
  setExercisesDone(data, key, workout, done);
  return done;
}

/** Tick/untick one exercise; the workout is done exactly when all its current exercises are. */
export function toggleExercise(data, key, workout, exerciseId, completedKey) {
  if (!data.exerciseDone[key]) data.exerciseDone[key] = {};
  var current = (workout.exercises || []).map(function (e) { return e.id; });
  var list = (data.exerciseDone[key][workout.id] || []).filter(function (id) { return current.indexOf(id) !== -1; });
  var idx = list.indexOf(exerciseId);
  if (idx === -1) list.push(exerciseId); else list.splice(idx, 1);
  data.exerciseDone[key][workout.id] = list;
  if (!list.length) delete data.exerciseDone[key][workout.id];
  if (!Object.keys(data.exerciseDone[key]).length) delete data.exerciseDone[key];
  var allDone = current.length > 0 && list.length === current.length;
  setWorkoutDone(data, key, workout.id, allDone, completedKey);
  return allDone;
}

export function toggleTask(data, key, id, completedKey) {
  var t = findTask(data, key, id);
  if (!t) return null;
  t.done = !t.done;
  if (t.done) t.completedDate = completedKey; else delete t.completedDate;
  return t;
}

export function removeTask(data, key, id) {
  if (!data.tasks[key]) return;
  data.tasks[key] = data.tasks[key].filter(function (t) { return t.id !== id; });
  if (!data.tasks[key].length) delete data.tasks[key];
  data.focusList = data.focusList.filter(function (f) { return !(f.key === key && f.taskId === id); });
}

/** Move a task to another day, keeping its focus pin. */
export function moveTask(data, fromKey, id, toKey) {
  var t = findTask(data, fromKey, id);
  if (!t || fromKey === toKey) return;
  data.tasks[fromKey] = data.tasks[fromKey].filter(function (x) { return x.id !== id; });
  if (!data.tasks[fromKey].length) delete data.tasks[fromKey];
  (data.tasks[toKey] || (data.tasks[toKey] = [])).push(t);
  data.focusList.forEach(function (f) { if (f.key === fromKey && f.taskId === id) f.key = toKey; });
}

/** Focus entries whose task still exists, with the task attached. */
export function focusItems(data) {
  var out = [];
  data.focusList.forEach(function (f) {
    var t = findTask(data, f.key, f.taskId);
    if (t) out.push({ key: f.key, task: t });
  });
  return out;
}

export function isPinned(data, key, id) {
  return data.focusList.some(function (f) { return f.key === key && f.taskId === id; });
}
