// Hire payment schedule of a voyage (client change 8-Dec-2026). Pure functions: no database access.
//
// Terms entered at vessel fixture (voyage.hire):
//   firstPeriodDays  the first hire covers this many days from delivery        e.g. 10 or 20
//   firstDueDays     the first hire is due this many days after delivery       e.g. 3
//   nextPeriodDays   every later hire covers this many days, paid in advance    e.g. 10
//   payBeforeDays    a later hire is due this many days before the paid period ends (default 1)
//
// Each payment covers a period: from (inclusive) → "paid up to" (the date the next period starts).
//   #1        from delivery, for firstPeriodDays, due delivery + firstDueDays
//   #2, #3 …  from the previous "paid up to", for nextPeriodDays, due (from − payBeforeDays)
//   balance   when less than a full period is left to re-delivery, only the days up to re-delivery
//   daily     once a balance has been paid and the vessel is still not re-delivered (re-delivery moved later),
//             hire is paid day by day in advance ("should same not cover the actual till re-delivery, hire shall
//             be paid for the balance day by day in advance")
// A payment that is Done, or whose "paid up to" was entered by hand, keeps its recorded period; the payments
// after it follow from it. Re-delivery is the date the tasks use (dueDateEngine.redeliveryOf).
const { DateTime } = require('luxon');
const engine = require('./dueDateEngine');

const HIRE_TASK_CODE = 'T127'; // "Next Hire Payment" in the task templates
const KINDS = ['FIRST', 'REGULAR', 'BALANCE', 'DAILY'];
const MAX_PAYMENTS = 200;

const isHireTask = (t) => Boolean(t) && t.code === HIRE_TASK_CODE;
const plus = (date, days) => DateTime.fromISO(date).plus({ days }).toISODate();
const diff = (a, b) => engine.daysBetween(a, b); // b − a, in days

const whole = (v) => (v === null || v === undefined || v === '' ? null : Number(v));

// The voyage's hire terms, or null when they are not entered (the template's fixed cycle is used then)
function termsOf(voyage) {
  const h = (voyage && voyage.hire) || {};
  const first = whole(h.firstPeriodDays);
  const next = whole(h.nextPeriodDays);
  if (!first || !next) return null;
  return {
    firstPeriodDays: first,
    firstDueDays: whole(h.firstDueDays) ?? 0,
    nextPeriodDays: next,
    payBeforeDays: whole(h.payBeforeDays) ?? 1,
  };
}

// Name of a payment in the task list
function nameOf(entry, baseName = 'Next Hire Payment') {
  const n = entry.index + 1;
  if (entry.kind === 'FIRST') return baseName;
  if (entry.kind === 'BALANCE') return `Hire balance to re-delivery (#${n})`;
  if (entry.kind === 'DAILY') return `Hire day by day (#${n})`;
  return `${baseName} #${n}`;
}

// The recorded period of a payment that must not move: Done, or "paid up to" entered by hand
function recorded(task) {
  if (!task || !task.hire || !task.hire.from || !task.hire.to) return null;
  if (task.status !== 'DONE' && !task.hire.paidUpToSet) return null;
  return task.hire;
}

// Full schedule: [{ index, kind, from, to, days, dueDate }]. null when the voyage has no hire terms;
// [] while the delivery date is unknown. `tasks` are the voyage's existing hire payment tasks (any status).
function hireSchedule(voyage, portCalls, tasks = []) {
  const terms = termsOf(voyage);
  if (!terms) return null;
  const d = engine.resolveAnchor('DELIVERY', 'BEST', voyage, null, portCalls);
  const start = engine.computeDueDate(d.at, d.zone, 0);
  if (!start) return [];
  const r = engine.redeliveryOf(voyage, portCalls, 'BEST');
  const end = engine.computeDueDate(r.at, r.zone, 0);
  const byIndex = new Map((tasks || []).filter((t) => t.recurrenceIndex !== null && t.recurrenceIndex !== undefined && t.status !== 'NA').map((t) => [t.recurrenceIndex, t]));

  const out = [];
  const first = recorded(byIndex.get(0));
  out.push(first
    ? { index: 0, kind: 'FIRST', from: first.from, to: first.to, days: diff(first.from, first.to), dueDate: byIndex.get(0).dueDate || plus(start, terms.firstDueDays) }
    : { index: 0, kind: 'FIRST', from: start, to: plus(start, terms.firstPeriodDays), days: terms.firstPeriodDays, dueDate: plus(start, terms.firstDueDays) });

  for (let k = 1; k < MAX_PAYMENTS; k++) {
    const prev = out[k - 1];
    const from = prev.to;
    if (end && from >= end) break; // paid up to re-delivery
    const fixed = recorded(byIndex.get(k));
    if (fixed) {
      out.push({ index: k, kind: fixed.kind || 'REGULAR', from: fixed.from, to: fixed.to, days: diff(fixed.from, fixed.to), dueDate: byIndex.get(k).dueDate });
      continue;
    }
    let kind = 'REGULAR';
    let days = terms.nextPeriodDays;
    if (prev.kind === 'BALANCE' || prev.kind === 'DAILY') {
      kind = 'DAILY';
      days = 1;
    } else if (end && diff(from, end) < terms.nextPeriodDays) {
      kind = 'BALANCE';
      days = diff(from, end);
    }
    let dueDate = plus(from, -terms.payBeforeDays);
    if (prev.dueDate && dueDate < prev.dueDate) dueDate = prev.dueDate; // never before the previous payment
    out.push({ index: k, kind, from, to: plus(from, days), days, dueDate });
  }
  return out;
}

module.exports = { HIRE_TASK_CODE, KINDS, isHireTask, termsOf, hireSchedule, nameOf };
