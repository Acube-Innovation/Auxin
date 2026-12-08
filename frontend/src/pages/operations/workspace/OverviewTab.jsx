import React from "react";
import RotationTimeline from "../../../components/operations/RotationTimeline";
import ActivatePanel from "./ActivatePanel";
import TodayChecksCard from "./TodayChecksCard";
import { BUCKETS, HIRE_KIND_LABEL, REDELIVERY_SOURCE_LABEL, formatInstant, formatInstantDate, formatLocalDate, hireTermsText, laycanText } from "../../../utils/opsFormat";
import { TASK_STATUS_LABEL } from "../../../services/OpsTaskService";
import styles from "../masters/Masters.module.css";
import ws from "./Workspace.module.css";

const dash = (v) => (v === null || v === undefined || v === "" ? "—" : v);
const Row = ({ label, children }) => (
  <div className={ws.kv}><div>{label}</div><div>{children}</div></div>
);

// Overview tab: rotation timeline, task counts, today's checks, parties, fixture, cargo, delivery / re-delivery, bunkers
function OverviewTab({ voyage, officeTz, canEdit, onOpenTasks, onActivated, onOpenChecks, refreshKey }) {
  const f = voyage.fixture || {};
  const at = (iso, tz) => (iso ? formatInstant(iso, tz) : "—");
  const counts = voyage.tasks?.byBucket || {};
  return (
    <div>
      <div className={styles.card} style={{ marginBottom: 14 }}>
        <div className={ws.sectionTitle}>Rotation</div>
        <RotationTimeline voyage={voyage} />
      </div>

      {voyage.status === "DRAFT" ? (
        <div className={styles.card} style={{ marginBottom: 14 }}>
          <div className={ws.sectionTitle}>Tasks</div>
          <ActivatePanel voyage={voyage} canEdit={canEdit} onActivated={onActivated} />
        </div>
      ) : (
        <div className={styles.card} style={{ marginBottom: 14 }}>
          <div className={ws.sectionTitle}>Tasks <span className={styles.subtle} style={{ fontWeight: 400 }}>· {voyage.tasks?.total || 0} in total</span></div>
          <div className={ws.bucketRow}>
            {BUCKETS.map((b) => (
              <button key={b.key} className={ws.bucketCard} style={{ borderColor: b.border || b.color, color: b.color, background: b.bg }} onClick={() => onOpenTasks(b.key)} aria-label={`${b.label}: ${counts[b.key] || 0}`}>
                <div className={ws.bucketCount}>{counts[b.key] || 0}</div>
                <div>{b.label}</div>
              </button>
            ))}
          </div>
        </div>
      )}

      {voyage.status === "ACTIVE" && <TodayChecksCard voyage={voyage} officeTz={officeTz} refreshKey={refreshKey} onOpen={onOpenChecks} />}

      <div className={ws.grid2}>
        <div className={styles.card}>
          <div className={ws.sectionTitle}>Parties</div>
          <Row label="Vessel">{voyage.vessel?.name || <span className={styles.subtle}>not chosen yet</span>}{voyage.vessel?.imo ? ` · IMO ${voyage.vessel.imo}` : ""}{voyage.vessel?.type ? ` · ${voyage.vessel.type}` : ""}</Row>
          <Row label="Master">{[voyage.master?.name, voyage.master?.email, voyage.master?.phone].filter(Boolean).join(" · ") || "—"}</Row>
          <Row label="Customer">{[voyage.customer?.client?.companyName, voyage.customer?.contactName, voyage.customer?.email, voyage.customer?.phone].filter(Boolean).join(" · ") || "—"}</Row>
          <Row label="Charterer">{dash(voyage.charterers?.companyName)}</Row>
          <Row label="Owners">{dash(voyage.owners?.companyName)}</Row>
          <Row label="Brokers">{(voyage.brokers || []).map((b) => b.companyName).join(", ") || "—"}</Row>
          <Row label="Operators">{(voyage.operators || []).map((o) => o.employeeName).join(", ") || "—"}</Row>
        </div>
        <div className={styles.card}>
          <div className={ws.sectionTitle}>Fixture <span className={styles.subtle} style={{ fontWeight: 400 }}>· office time</span></div>
          <Row label="Vessel fixed">{f.vesselFixedAt ? formatInstantDate(f.vesselFixedAt, officeTz) : "—"}</Row>
          <Row label="Cargo laycan">{laycanText(f.cargoLaycanFrom, f.cargoLaycanTo, officeTz) || "—"}</Row>
          <Row label="Vessel laycan">{laycanText(f.vesselLaycanFrom, f.vesselLaycanTo, officeTz) || "—"}</Row>
          <Row label="CP date">{f.cpDate ? formatInstantDate(f.cpDate, officeTz) : "—"}</Row>
        </div>
        <div className={styles.card}>
          <div className={ws.sectionTitle}>Cargo</div>
          {(voyage.cargo || []).length === 0 ? <div className={styles.subtle}>No cargo lines</div> : voyage.cargo.map((c) => (
            <Row key={c._id} label={c.description}>{c.quantity != null ? `${c.quantity.toLocaleString("en-IN")} ${c.unit}` : "—"}{c.packages ? ` · ${c.packages} ${c.packageUnit || "pkgs"}` : ""}</Row>
          ))}
        </div>
        <div className={styles.card}>
          <div className={ws.sectionTitle}>Delivery, re-delivery and bunkers</div>
          {[["Delivery", voyage.delivery], ["Re-delivery", voyage.redelivery]].map(([label, h]) => (
            <Row key={label} label={label}>
              {[h?.place, h?.port?.name].filter(Boolean).join(" · ") || "—"}
              <div className={styles.note}>Est. {at(h?.estimated, h?.timeZone)}{h?.actual ? ` · Actual ${at(h.actual, h.timeZone)}` : ""}</div>
              {label === "Re-delivery" && voyage.redeliveryUsed?.at && (
                <div className={styles.note} data-testid="redelivery-used">
                  <b>Used for re-delivery tasks and hire:</b> {at(voyage.redeliveryUsed.at, voyage.redeliveryUsed.timeZone)}
                  {" "}({REDELIVERY_SOURCE_LABEL[voyage.redeliveryUsed.source] || voyage.redeliveryUsed.source}{voyage.redeliveryUsed.port ? `, ${voyage.redeliveryUsed.port}` : ""})
                </div>
              )}
            </Row>
          ))}
          <Row label="Bunkers">
            {[voyage.portCalls.find((p) => p._id === voyage.bunker?.portCall)?.port?.name, voyage.bunker?.supplier?.companyName, voyage.bunker?.grade, voyage.bunker?.quantity != null ? `${voyage.bunker.quantity} MT` : null].filter(Boolean).join(" · ") || "—"}
            <div className={styles.note}>Booked: {voyage.bunker?.bookedOn ? formatInstantDate(voyage.bunker.bookedOn, officeTz) : "not yet"}</div>
          </Row>
        </div>
      </div>

      {voyage.hirePlan && (
        <div className={styles.card} style={{ marginTop: 14 }} data-testid="hire-plan">
          <div className={ws.sectionTitle}>Hire payments <span className={styles.subtle} style={{ fontWeight: 400 }}>· {hireTermsText(voyage.hirePlan.terms)}</span></div>
          {voyage.hirePlan.payments.length === 0 ? <div className={styles.subtle}>The schedule starts once the delivery date is entered.</div> : (
            <table className={styles.table}>
              <thead><tr><th>#</th><th>Payment</th><th>Due</th><th>Covers</th><th>Status</th></tr></thead>
              <tbody>{voyage.hirePlan.payments.map((p) => (
                <tr key={p.index}>
                  <td>{p.index + 1}</td>
                  <td>{HIRE_KIND_LABEL[p.kind]}</td>
                  <td>{formatLocalDate(p.dueDate)}</td>
                  <td>{formatLocalDate(p.from)} → paid up to {formatLocalDate(p.to)} ({p.days} day{p.days === 1 ? "" : "s"}){p.paidUpToSet ? " · entered by hand" : ""}</td>
                  <td>{p.taskId ? (TASK_STATUS_LABEL[p.status] || p.status) : <span className={styles.subtle}>task appears a week before it is due</span>}</td>
                </tr>
              ))}</tbody>
            </table>
          )}
          {voyage.hirePlan.openEnded && <div className={styles.note}>Re-delivery is not known yet: only the first payments are listed.</div>}
          <div className={styles.note}>Payments follow the re-delivery date above. Enter “Hire paid up to” on a payment (task panel) when a different period was paid; the next payments start from it.</div>
        </div>
      )}
    </div>
  );
}

export default OverviewTab;
