import { suggestTimes } from "../../../utils/opsSuggest";

// Form model of the New Voyage wizard: conversion between the API voyage and the form, payloads, step checks.
// Times in the form are UTC ISO strings; the inputs show them in the port's / office's local time.

let seq = 0;
export const newKey = () => `k${Date.now().toString(36)}${(seq++).toString(36)}`;

export const STEPS = ["Cargo", "Vessel", "Port Rotation", "Review & Activate"];

// Which step's task list a generated task belongs to (by its stage): Cargo, Vessel or Port Rotation
const CARGO_STAGES = ["CARGO_FIXED", "BEFORE_SUBS"];
export const stepOfTask = (task) => {
  const st = task.stage || {};
  if (CARGO_STAGES.includes(st.code)) return 1;
  if (st.scope === "PORT_CALL" || st.code === "BUNKER_BOOKED") return 3;
  return 2;
};

export const clientOption = (c) => (c ? { value: c._id, label: c.companyName } : null);
export const employeeOption = (e) => (e ? { value: e._id, label: e.employeeName } : null);
export const portOption = (p) => (p ? { value: p._id, label: `${p.name}, ${p.country || ""}`.replace(/, $/, ""), name: p.name, timeZone: p.timeZone, defaultAgents: p.defaultAgents || [] } : null);
export const vesselOption = (v) => (v ? { value: v._id, label: v.name + (v.imo ? ` (IMO ${v.imo})` : ""), name: v.name, owners: v.owners, ownersBroker: v.ownersBroker } : null);

const emptyTimes = () => ({ eta: null, etb: null, etc: null, ets: null });
export const emptyRow = (type = "LOADING") => ({ key: newKey(), _id: null, port: null, type, agent: null, cargoQty: "", ratePerDay: "", planned: emptyTimes(), manual: { etb: false, etc: false, ets: false }, remarks: "" });
export const emptyCargo = () => ({ key: newKey(), description: "", quantity: "", unit: "MT", packages: "", packageUnit: "", remarks: "" });
const emptyHandover = () => ({ place: "", port: null, estimated: null });
const emptyCustomer = () => ({ client: null, contactName: "", email: "", phone: "" });
// Hire payment terms (client change 8-Dec-2026). All empty = the template's fixed cycle.
const emptyHire = () => ({ firstPeriodDays: "", firstDueDays: "", nextPeriodDays: "", payBeforeDays: "" });
const HIRE_KEYS = ["firstPeriodDays", "firstDueDays", "nextPeriodDays", "payBeforeDays"];

export function emptyForm() {
  return {
    voyageType: "TC_TRIP",
    vessel: null,
    master: { name: "", email: "", phone: "" },
    charterers: null,
    owners: null,
    brokers: [],
    customer: emptyCustomer(),
    cargoAssignee: null,
    operators: [],
    fixture: { cargoFixedAt: null, vesselFixedAt: null, cargoLaycanFrom: null, cargoLaycanTo: null, vesselLaycanFrom: null, vesselLaycanTo: null, cpDate: null },
    cargo: [emptyCargo()],
    rows: [emptyRow("LOADING"), emptyRow("DISCHARGING")],
    delivery: emptyHandover(),
    redelivery: emptyHandover(),
    hire: emptyHire(),
    remarks: "",
  };
}

// Populated API voyage -> form
export function fromVoyage(v) {
  const rows = (v.portCalls || []).filter((pc) => pc.status !== "CANCELLED").map((pc) => ({
    key: newKey(),
    _id: pc._id,
    port: portOption(pc.port),
    type: pc.type,
    agent: clientOption(pc.agent),
    cargoQty: pc.cargoQty ?? "",
    ratePerDay: pc.ratePerDay ?? "",
    planned: { ...emptyTimes(), ...(pc.planned || {}) },
    manual: { etb: false, etc: false, ets: false, ...(pc.manual || {}) },
    remarks: pc.remarks || "",
  }));
  const handover = (h) => ({ place: h?.place || "", port: h?.port ? portOption(h.port) : null, estimated: h?.estimated || null });
  return {
    voyageType: v.voyageType || "TC_TRIP",
    vessel: v.vessel ? { value: v.vessel._id, label: v.vessel.name + (v.vessel.imo ? ` (IMO ${v.vessel.imo})` : "") } : null,
    master: { name: v.master?.name || "", email: v.master?.email || "", phone: v.master?.phone || "" },
    charterers: clientOption(v.charterers),
    owners: clientOption(v.owners),
    brokers: (v.brokers || []).map(clientOption),
    customer: { client: clientOption(v.customer?.client), contactName: v.customer?.contactName || "", email: v.customer?.email || "", phone: v.customer?.phone || "" },
    operators: (v.operators || []).map(employeeOption),
    cargoAssignee: employeeOption(v.cargoAssignee),
    fixture: { ...emptyForm().fixture, ...(v.fixture || {}) },
    cargo: (v.cargo || []).length ? v.cargo.map((c) => ({ key: newKey(), description: c.description, quantity: c.quantity ?? "", unit: c.unit || "MT", packages: c.packages ?? "", packageUnit: c.packageUnit || "", remarks: c.remarks || "" })) : [emptyCargo()],
    rows: rows.length ? rows : [emptyRow("LOADING"), emptyRow("DISCHARGING")], // a draft saved from Cargo has none yet
    delivery: handover(v.delivery),
    redelivery: handover(v.redelivery),
    hire: Object.fromEntries(HIRE_KEYS.map((k) => [k, v.hire?.[k] ?? ""])),
    remarks: v.remarks || "",
  };
}

const num = (v) => (v === "" || v === null || v === undefined ? null : Number(v));
const val = (o) => (o ? o.value : null);

// Voyage fields for POST / PUT. Bunkers are not part of the form: the voyage keeps whatever it has.
export function voyagePayload(form) {
  return {
    voyageType: form.voyageType,
    vessel: val(form.vessel),
    master: form.master,
    charterers: val(form.charterers),
    owners: val(form.owners),
    brokers: form.brokers.map(val),
    customer: { client: val(form.customer.client), contactName: form.customer.contactName, email: form.customer.email, phone: form.customer.phone },
    operators: form.operators.map(val),
    cargoAssignee: val(form.cargoAssignee),
    fixture: form.fixture,
    cargo: form.cargo.filter((c) => String(c.description).trim()).map((c) => ({
      description: c.description.trim(), quantity: num(c.quantity), unit: c.unit || "MT", packages: num(c.packages), packageUnit: c.packageUnit, remarks: c.remarks,
    })),
    delivery: { place: form.delivery.place, port: val(form.delivery.port), estimated: form.delivery.estimated },
    redelivery: { place: form.redelivery.place, port: val(form.redelivery.port), estimated: form.redelivery.estimated },
    hire: Object.fromEntries(HIRE_KEYS.map((k) => [k, num(form.hire[k])])),
    remarks: form.remarks,
  };
}

// One port call. Suggested (not manual) ETB / ETC / ETS are sent as null so the server keeps suggesting them.
export function rowPayload(row) {
  return {
    port: val(row.port),
    type: row.type,
    agent: val(row.agent),
    cargoQty: num(row.cargoQty),
    ratePerDay: num(row.ratePerDay),
    remarks: row.remarks,
    planned: {
      eta: row.planned.eta || null,
      etb: row.manual.etb ? row.planned.etb : null,
      etc: row.manual.etc ? row.planned.etc : null,
      ets: row.manual.ets ? row.planned.ets : null,
    },
  };
}

// Problems that stop the user leaving a step or activating (null = fine). Vessel, operators and port calls are
// optional: a voyage can be activated from the Cargo step and completed later. Only what was entered is checked.
export function stepError(step, form, { settings } = {}) {
  const f = form.fixture;
  if (step === 1) {
    const bad = form.cargo.find((c) => !String(c.description).trim() && (c.quantity !== "" || c.packages !== ""));
    if (bad) return "Every cargo line with a quantity needs a description";
    if (form.customer.email && !/^\S+@\S+\.\S+$/.test(form.customer.email)) return "The customer's email is not valid";
    if (f.cargoLaycanFrom && f.cargoLaycanTo && f.cargoLaycanTo < f.cargoLaycanFrom) return "Cargo laycan 'to' is before 'from'";
  }
  if (step === 2) {
    if (form.master.email && !/^\S+@\S+\.\S+$/.test(form.master.email)) return "The Master's email is not valid";
    if (f.vesselLaycanFrom && f.vesselLaycanTo && f.vesselLaycanTo < f.vesselLaycanFrom) return "Vessel laycan 'to' is before 'from'";
    const d = form.delivery.estimated;
    const r = form.redelivery.estimated;
    if (d && r && r < d) return "Re-delivery cannot be before delivery";
    const h = form.hire;
    for (const [k, label, min] of [["firstPeriodDays", "First hire period", 1], ["firstDueDays", "First hire due", 0], ["nextPeriodDays", "Later hire period", 1], ["payBeforeDays", "Later hire due", 0]]) {
      if (h[k] !== "" && !(Number.isInteger(Number(h[k])) && Number(h[k]) >= min)) return `${label}: enter a whole number of days (${min} or more)`;
    }
    if (HIRE_KEYS.some((k) => h[k] !== "") && (h.firstPeriodDays === "" || h.nextPeriodDays === "")) return "Hire terms: enter both the first hire period and the later hire period, or leave the hire fields empty";
  }
  if (step === 3) {
    // Rows without a port are not saved; a row with dates or quantities but no port is a mistake
    const i = form.rows.findIndex((r) => !r.port && (r.planned.eta || r.agent || r.cargoQty !== "" || r.ratePerDay !== "" || r.remarks));
    if (i >= 0) return `Port call ${i + 1}: choose the port`;
    for (const [n, r] of form.rows.entries()) {
      if (!r.port) continue;
      const p = suggestTimes(r, settings); // typed values and suggestions together
      const order = [["ETA", p.eta, "ETB", p.etb], ["ETB", p.etb, "ETC", p.etc], ["ETC", p.etc, "ETS", p.ets]];
      for (const [a, av, b, bv] of order) if (av && bv && bv < av) return `Port call ${n + 1}: ${b} cannot be before ${a}`;
    }
  }
  return null;
}
