// One-off after the 8-Dec-2026 update: recalculates the open tasks of every ACTIVE voyage, so that the
// re-delivery tasks (T093–T099, T121, T123–T126) follow the last discharge port ETS and hire payments follow
// the hire terms. Without it, a voyage moves to the new rule only the next time it or a port call is saved.
// Done tasks, N/A tasks and due dates set by hand never move. Safe to re-run.
//
//   node scripts/recalcOpsVoyages.js           check only: lists what would move, writes nothing
//   node scripts/recalcOpsVoyages.js --apply   make the changes
//
// Run from the server/ folder. Uses MONGO_URI from .env, or from the environment.
require('dotenv').config({ quiet: true });
const mongoose = require('mongoose');
const Voyage = require('../models/ops/Voyage');
const taskEngine = require('../services/ops/taskEngine');

const APPLY = process.argv.includes('--apply');
const CHECK_ONLY = new Error('check only');
const REASON = 'Update 8-Dec-2026: re-delivery follows the last discharge port ETS; hire terms';

(async () => {
  await mongoose.connect(process.env.MONGO_URI);
  console.log(`${APPLY ? 'APPLY' : 'CHECK ONLY (add --apply to save)'} · database ${mongoose.connection.name}`);
  const voyages = await Voyage.find({ status: 'ACTIVE' }).select('voyageNo vesselName').lean();
  let total = 0;
  for (const v of voyages) {
    let result = null;
    const session = await mongoose.startSession();
    try {
      await session.withTransaction(async () => {
        result = await taskEngine.recalculate(v._id, { session, reason: REASON });
        if (!APPLY) throw CHECK_ONLY; // roll back
      });
    } catch (e) {
      if (e !== CHECK_ONLY) { console.log(`  ${v.voyageNo || v._id}: FAILED ${e.message}`); continue; }
    } finally {
      await session.endSession();
    }
    const moved = (result && result.movedTasks) || [];
    total += moved.length;
    console.log(`\n${v.voyageNo || v._id}: ${moved.length} open task(s) ${APPLY ? 'moved' : 'would move'}`);
    for (const m of moved) {
      const d = (x) => (x ? new Date(x).toISOString().slice(0, 10) : '—');
      console.log(`  ${m.code}  ${d(m.from)} → ${d(m.to)}  ${m.name}`);
    }
  }
  console.log(`\n${voyages.length} active voyage(s), ${total} task(s) ${APPLY ? 'moved' : 'would move'}.`);
  await mongoose.disconnect();
})().catch(async (e) => { console.error(e); await mongoose.disconnect(); process.exit(1); });
