// Pure scheduling / calculation rules for workouts and peptides.
import { dayDiff, weekday } from './dates.js';

/**
 * Is this workout on the calendar for dateKey?
 * - Soft-deleted workouts stay on days before their deletion so history is kept.
 * - Recurring workouts with a startDate never appear before it.
 */
export function isWorkoutScheduled(w, key) {
  if (!w) return false;
  if (w.deletedAt && key >= w.deletedAt) return false;
  if (w.type === 'once') return w.date === key;
  if (w.type === 'interval') {
    if (!w.startDate) return false;
    var diff = dayDiff(w.startDate, key);
    var every = Math.max(1, parseInt(w.intervalDays, 10) || 1);
    return diff >= 0 && diff % every === 0;
  }
  if (w.startDate && key < w.startDate) return false;
  return Array.isArray(w.days) && w.days.indexOf(weekday(key)) !== -1;
}

/** Peptide cycle phase for a day: {phase:'on'|'break', dayNum, totalDays} | {phase:'upcoming'} | null. */
export function peptideCycleStatus(pep, key) {
  if (!pep || !pep.cycleStart) return null;
  var cw = parseInt(pep.cycleWeeks, 10);
  var bw = parseInt(pep.breakWeeks, 10);
  if (isNaN(cw) || cw <= 0) return null;
  if (isNaN(bw) || bw < 0) bw = 0;
  var diff = dayDiff(pep.cycleStart, key);
  if (diff < 0) return { phase: 'upcoming' };
  var onDays = cw * 7;
  var period = onDays + bw * 7;
  var inPeriod = diff % period;
  if (inPeriod < onDays) return { phase: 'on', dayNum: inPeriod + 1, totalDays: onDays };
  return { phase: 'break', dayNum: inPeriod - onDays + 1, totalDays: bw * 7 };
}

/**
 * Reconstitution maths. Total mg in the vial / ml of BAC water = mg per ml.
 * Units to draw on a U-100 insulin syringe = dose(mg) / (mg per ml) * 100.
 */
export function peptideConcentration(pep) {
  var totalMg = 0;
  var hasMg = false;
  var compounds = (pep && pep.compounds) || [];
  for (var i = 0; i < compounds.length; i++) {
    var m = parseFloat(compounds[i].mg);
    if (!isNaN(m)) { totalMg += m; hasMg = true; }
  }
  var bacMl = parseFloat(pep && pep.bacQty);
  if (!hasMg || isNaN(bacMl) || bacMl <= 0 || totalMg <= 0) return null;
  var mgPerMl = totalMg / bacMl;
  var dose = parseFloat(pep.doseMg);
  var units = !isNaN(dose) && dose > 0 ? Math.round((dose / mgPerMl) * 100 * 10) / 10 : null;
  return { totalMg: totalMg, bacMl: bacMl, mgPerMl: Math.round(mgPerMl * 100) / 100, units: units };
}

/** "0.25" -> "0.25 mg"; "250mcg" / "250 mcg" stay as typed. */
export function formatDose(d) {
  var s = String(d == null ? '' : d).trim();
  if (!s) return '';
  return /[a-zµ]/i.test(s) ? s : s + ' mg';
}

/** Human summary of a workout's schedule. */
export function scheduleLabel(w, dayNames, fmt) {
  if (w.type === 'once') return fmt(w.date);
  if (w.type === 'interval') {
    var n = parseInt(w.intervalDays, 10) || 1;
    return n === 1 ? 'Every day' : 'Every ' + n + ' days';
  }
  var days = (w.days || []).slice().sort();
  if (days.length === 7) return 'Every day';
  return days.map(function (d) { return dayNames[d]; }).join(' · ');
}
