// Recurring voyage tasks (feature E2), e.g. hire payment every 15 days from delivery until re-delivery.
// Activation creates instance #1; this generates the next instances once they fall due within the
// look-ahead window, and closes instances that a changed end date (re-delivery) has made unnecessary.
// Runs after recalculations, when the task list / daily checks are opened, and nightly (step 9).
const Voyage = require('../../models/ops/Voyage');
const PortCall = require('../../models/ops/PortCall');
const VoyageTask = require('../../models/ops/VoyageTask');
const engine = require('./dueDateEngine');
const { stopOnClose } = require('./taskTimer');
const { RECURRING_LOOKAHEAD_DAYS } = require('./config');
const hire = require('./hireSchedule');
const { DateTime } = require('luxon');

const idOf = (v) => (v ? String(v._id || v) : null);
const CYCLE_ENDED = 'After the end of the recurring cycle';

async function generateRecurring(voyageId, { session, user = null } = {}) {
  const voyage = await Voyage.findById(voyageId).session(session || null);
  if (!voyage || voyage.status !== 'ACTIVE') return { created: 0, closed: 0, reopened: 0 };
  const series = await VoyageTask.find({ voyage: voyage._id, 'recurrence.everyDays': { $gt: 0 }, recurrenceIndex: { $ne: null } })
    .sort({ recurrenceIndex: 1 }).session(session || null);
  if (!series.length) return { created: 0, closed: 0, reopened: 0 };
  const portCalls = await PortCall.find({ voyage: voyage._id }).populate('port', 'name').sort({ seq: 1 }).session(session || null).lean();
  const limit = DateTime.fromISO(engine.todayIn()).plus({ days: RECURRING_LOOKAHEAD_DAYS }).toISODate();

  const groups = new Map();
  for (const t of series) {
    const key = `${idOf(t.template) || t.code || t.baseName}:${idOf(t.portCall) || ''}`;
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(t);
  }

  const now = new Date();
  const docs = [];
  let closed = 0;
  let reopened = 0;
  for (const tasks of groups.values()) {
    const base = tasks[0];
    if (base.status === 'NA') continue; // the whole series was marked not applicable
    const pc = base.portCall ? portCalls.find((p) => idOf(p) === idOf(base.portCall)) : null;
    // Hire payments of a voyage with hire terms follow the hire schedule; other series repeat every N days
    const plan = hire.isHireTask(base) ? hire.hireSchedule(voyage, portCalls, tasks) : null;
    const dates = plan ? plan.map((e) => e.dueDate) : engine.recurringDueDates(base, voyage, pc, portCalls);
    const have = new Set(tasks.map((t) => t.recurrenceIndex));
    dates.forEach((d, k) => {
      if (have.has(k) || d > limit) return;
      const n = k + 1;
      const label = plan ? hire.nameOf(plan[k], base.baseName || base.name) : `${base.baseName || base.name} #${n}`;
      docs.push({
        voyage: voyage._id, portCall: base.portCall, template: base.template, code: base.code,
        name: pc && pc.port ? `${pc.port.name} – ${label}` : label, baseName: label,
        instructions: base.instructions, stage: base.stage, sortKey: base.sortKey,
        anchor: base.anchor, offsetDays: base.offsetDays, recurrence: base.recurrence, recurrenceIndex: k,
        dueDate: d, priority: base.priority, plannedHours: base.plannedHours ?? null, reminderProfile: base.reminderProfile,
        linkedField: base.linkedField, autoCompleteOnField: base.autoCompleteOnField, assignedTo: base.assignedTo,
        ...(plan ? { hire: { kind: plan[k].kind, from: plan[k].from, to: plan[k].to, days: plan[k].days, paidUpToSet: false } } : {}),
        history: [{ at: now, by: user ? user._id : null, field: 'created', note: plan ? `Hire payment #${n} generated (${plan[k].from} to ${plan[k].to}, ${plan[k].days} day${plan[k].days === 1 ? '' : 's'})` : `Recurring task #${n} generated (every ${base.recurrence.everyDays} days)`, auto: true }],
        createdBy: user ? user._id : null,
      });
    });
    // Instances beyond the (new) end of the cycle are no longer needed; ones closed by an earlier, shorter
    // cycle are opened again when the cycle grows back (re-delivery moved later again)
    for (const t of tasks) {
      if (t.recurrenceIndex > 0 && t.recurrenceIndex < dates.length && t.status === 'NA' && t.naReason === CYCLE_ENDED) {
        const k = t.recurrenceIndex;
        t.history.push({ at: now, by: user ? user._id : null, field: 'status', from: 'NA', to: 'NOT_STARTED', note: 'Needed again: the recurring cycle grew (re-delivery moved later)', auto: true });
        t.status = 'NOT_STARTED';
        t.naReason = '';
        t.dueDate = dates[k];
        t.reminderSent = [];
        if (plan) {
          t.hire = { kind: plan[k].kind, from: plan[k].from, to: plan[k].to, days: plan[k].days, paidUpToSet: false };
          const label = hire.nameOf(plan[k], base.baseName || base.name);
          t.baseName = label;
          t.name = pc && pc.port ? `${pc.port.name} – ${label}` : label;
        }
        await t.save({ session });
        reopened++;
        continue;
      }
      if (t.recurrenceIndex > 0 && t.recurrenceIndex >= dates.length && dates.length && ['NOT_STARTED', 'INITIATED', 'AWAITING'].includes(t.status)) {
        t.history.push({ at: now, by: user ? user._id : null, field: 'status', from: t.status, to: 'NA', note: 'After the end of the recurring cycle (re-delivery moved)', auto: true });
        t.status = 'NA';
        t.naReason = CYCLE_ENDED;
        const stopped = stopOnClose(t);
        if (stopped) t.history.push(stopped);
        await t.save({ session });
        closed++;
      }
    }
  }
  if (docs.length) await VoyageTask.insertMany(docs, { session });
  return { created: docs.length, closed, reopened };
}

module.exports = { generateRecurring };
