import test from 'node:test';
import assert from 'node:assert/strict';
import { emptyData } from '../js/store.js';
import { toggleExercise, toggleWorkout, isWorkoutDone, exerciseProgress, moveTask, removeTask, toggleTask } from '../js/model.js';

function setup() {
  const d = emptyData();
  const w = { id: 10, name: 'Push', type: 'weekly', days: [6], exercises: [{ id: 1 }, { id: 2 }] };
  d.programs[0].workouts.push(w);
  return { d, w };
}

test('workout completes only when every current exercise is ticked', () => {
  const { d, w } = setup();
  toggleExercise(d, 'k', w, 1, 't');
  assert.equal(isWorkoutDone(d, 'k', 10), false);
  toggleExercise(d, 'k', w, 2, 't');
  assert.equal(isWorkoutDone(d, 'k', 10), true);
  assert.equal(d.workoutCompletedAt.k[10], 't');
  toggleExercise(d, 'k', w, 2, 't');
  assert.equal(isWorkoutDone(d, 'k', 10), false);
});

test('ticks on deleted exercises do not count', () => {
  const { d, w } = setup();
  d.exerciseDone.k = { 10: [99] }; // exercise 99 was removed from the workout
  toggleExercise(d, 'k', w, 1, 't');
  assert.equal(isWorkoutDone(d, 'k', 10), false);
  assert.deepEqual(exerciseProgress(d, 'k', w), { done: 1, total: 2 });
});

test('ticking the workout ticks its exercises and back', () => {
  const { d, w } = setup();
  toggleWorkout(d, 'k', w, 't');
  assert.deepEqual(exerciseProgress(d, 'k', w), { done: 2, total: 2 });
  toggleWorkout(d, 'k', w, 't');
  assert.deepEqual(exerciseProgress(d, 'k', w), { done: 0, total: 2 });
  assert.equal(d.workoutDone.k, undefined);
});

test('tasks: toggle, move keeps pin, remove drops pin', () => {
  const d = emptyData();
  d.tasks.a = [{ id: 1, text: 'x', done: false }];
  d.focusList = [{ key: 'a', taskId: 1 }];
  toggleTask(d, 'a', 1, 'today');
  assert.equal(d.tasks.a[0].completedDate, 'today');
  moveTask(d, 'a', 1, 'b');
  assert.equal(d.tasks.a, undefined);
  assert.equal(d.focusList[0].key, 'b');
  removeTask(d, 'b', 1);
  assert.equal(d.tasks.b, undefined);
  assert.equal(d.focusList.length, 0);
});
