// Unit tests for the pure logic and the record merge. Run with: node --test tests/
import test from "node:test";
import assert from "node:assert/strict";
import * as L from "../js/logic.js";
import { merge } from "../js/data.js";

const today = L.todayISO();
const slot = { id: "A1", exerciseId: "bench", blocks: [{ sets: [3, 3, 3, 3], reps: ["10", "10", "8", "8"] }] };
const cycle = (over = {}) => ({ id: "c1", number: 1, startDate: L.addDays(today, -10), weeks: 4, sheets: { A: [slot] }, overrides: {}, ...over });

test("resolveSlot: a frozen schema survives removing the override", () => {
  const schema = [{ sets: [2, 2, 2, 2], reps: ["12", "12", "12", "12"] }];
  const c = cycle({ overrides: { A1: { exerciseId: "fly", fromWeek: 1, schema } } });
  const s = { week: 2, entries: { A1: { exerciseId: "fly", substitution: "permanent", schema, sets: [] } } };
  assert.deepEqual(L.resolveSlot(c, slot, s).blocks, schema);
  c.overrides = {};
  assert.deepEqual(L.resolveSlot(c, slot, s).blocks, schema);
});

test("freezeSubstitutionSchemas copies the override scheme into old entries", () => {
  const schema = [{ sets: [2, 2, 2, 2], reps: ["12", "12", "12", "12"] }];
  const d = { cycles: [cycle({ overrides: { A1: { exerciseId: "fly", fromWeek: 1, schema } } })], sessions: [{ id: "s", cycleId: "c1", week: 2, entries: { A1: { exerciseId: "fly", substitution: "permanent", sets: [] } } }] };
  assert.equal(L.freezeSubstitutionSchemas(d, "now"), true);
  assert.deepEqual(d.sessions[0].entries.A1.schema, schema);
  assert.equal(L.freezeSubstitutionSchemas(d, "now"), false);
});

test("currentCycle waits for a program that starts in the future", () => {
  const d = { cycles: [cycle(), cycle({ id: "c2", number: 2, startDate: L.addDays(today, 4) })] };
  assert.equal(L.currentCycle(d).id, "c1");
  d.cycles[1].startDate = today;
  assert.equal(L.currentCycle(d).id, "c2");
});

test("closeSupersededCycles closes the old cycle only once the new one has started", () => {
  const d = { cycles: [cycle(), cycle({ id: "c2", number: 2, startDate: L.addDays(today, 4) })] };
  assert.equal(L.closeSupersededCycles(d, "now"), false);
  d.cycles[1].startDate = L.addDays(today, -1);
  assert.equal(L.closeSupersededCycles(d, "now"), true);
  assert.equal(d.cycles[0].closed, true);
  d.cycles[0].closed = false; d.cycles[0].keepOpen = true;
  assert.equal(L.closeSupersededCycles(d, "now"), false, "a cycle reopened by hand stays open");
});

test("nextSuggestion moves to the next sheet, then to the next week", () => {
  const c = cycle({ sheets: { A: [slot], B: [{ ...slot, id: "B1" }] } });
  const done = (sheet, week, date) => ({ id: sheet + week, cycleId: "c1", sheet, week, date, createdAt: date, finishedAt: date, entries: {} });
  assert.deepEqual(L.nextSuggestion({ sessions: [] }, c), { sheet: "A", week: 1 });
  assert.deepEqual(L.nextSuggestion({ sessions: [done("A", 1, "2026-01-01")] }, c), { sheet: "B", week: 1 });
  assert.deepEqual(L.nextSuggestion({ sessions: [done("A", 1, "2026-01-01"), done("B", 1, "2026-01-02")] }, c), { sheet: "A", week: 2 });
});

test("historyFor follows the programme: a week-1 session logged late still comes before week 2", () => {
  const c = cycle({ sheets: { A: [slot], C: [{ ...slot, id: "C1" }] } });
  const set = { done: true, reps: 10, load: 50 };
  const ses = (id, sheet, week, date) => ({ id, cycleId: "c1", sheet, week, date, createdAt: date, finishedAt: date, entries: { [sheet + "1"]: { sets: [set] } } });
  const a1 = ses("a1", "A", 1, "2026-01-01"), c1 = ses("c1s", "C", 1, "2026-01-09"), a2 = ses("a2", "A", 2, "2026-01-08");
  const d = { cycles: [c], sessions: [a1, c1, a2] };
  assert.deepEqual(L.historyFor(d, "bench", { before: a2 }).map((h) => h.session.id), ["c1s", "a1"]);
  assert.deepEqual(L.historyFor(d, "bench").map((h) => h.session.id), ["a2", "c1s", "a1"]);
});

test("recordOf: heavier load, or more reps at a load already lifted", () => {
  const earlier = [{ load: 100, reps: 8 }, { load: 90, reps: 10 }, { load: 80, reps: 12 }];
  assert.equal(L.recordOf({ load: 105, reps: 3 }, earlier).kind, "load");
  assert.deepEqual(L.recordOf({ load: 100, reps: 10 }, earlier), { kind: "reps", prev: { load: 100, reps: 8 } });
  assert.equal(L.recordOf({ load: 100, reps: 8 }, earlier), null, "same reps is not a record");
  assert.equal(L.recordOf({ load: 90, reps: 9 }, earlier), null);
  assert.equal(L.recordOf({ load: 80, reps: 10 }, earlier), null, "10×90 already beats it");
  assert.equal(L.recordOf({ load: 95, reps: 12 }, earlier), null, "a load never lifted is not a reps record");
  assert.equal(L.recordOf({ load: 50, reps: 5 }, []), null, "the first time is never a record");
  const best = L.bestRecord([{ load: 100, reps: 9 }, { load: 100, reps: 11 }, { load: 90, reps: 12 }], earlier);
  assert.deepEqual([best.index, best.rec.kind], [1, "reps"]);
  assert.equal(L.recordText({ load: 100, reps: 11 }, best.rec), "11×100 kg (prima 8×100 kg)");
});

test("chart ranges: calendar week, month, quarter and year", () => {
  assert.deepEqual(L.rangeWindow("2026-11-06", "W"), { from: "2026-11-02", to: "2026-11-08", title: "2 – 8 nov 2026" });
  assert.equal(L.rangeWindow("2026-11-06", "W", 1).title, "26 ott – 1 nov 2026");
  assert.deepEqual(L.rangeWindow("2026-11-06", "M", 1), { from: "2026-10-01", to: "2026-10-31", title: "Ottobre 2026" });
  assert.deepEqual(L.rangeWindow("2026-11-06", "Q"), { from: "2026-10-01", to: "2026-12-31", title: "ott – dic 2026" });
  assert.equal(L.rangeWindow("2026-11-06", "Q", 4).title, "ott – dic 2025");
  assert.deepEqual(L.rangeWindow("2026-03-31", "M", 1), { from: "2026-02-01", to: "2026-02-28", title: "Febbraio 2026" });
  assert.equal(L.rangeWindow("2026-11-06", "Y", 1).title, "2025");
});

test("chartSeries: days sit on a time axis, empty days leave no point", () => {
  const pts = [{ date: "2026-10-02", v: 65.7 }, { date: "2026-10-14", v: 65.45 }, { date: "2026-10-14", v: 65.55 }, { date: "2026-11-03", v: 66 }];
  const oct = L.chartSeries(pts, "M", 1, { today: "2026-11-06" });
  assert.equal(oct.days, 31);
  assert.deepEqual(oct.buckets.map((b) => [b.start, b.pos, +b.v.toFixed(2), b.n]), [["2026-10-02", 1.5, 65.7, 1], ["2026-10-14", 13.5, 65.5, 2]]);
  assert.deepEqual(oct.ticks.map((t) => t.label), ["5", "12", "19", "26"]);
  assert.equal(oct.when, "mese scorso");
  assert.equal(oct.hasNewer && !oct.hasOlder, true);
  const nov = L.chartSeries(pts, "M", 0, { today: "2026-11-06" });
  assert.equal(nov.title, "Novembre 2026");
  assert.equal(nov.when, "questo mese");
  const wk = L.chartSeries(pts, "W", 0, { today: "2026-11-06" });
  assert.deepEqual(wk.ticks.map((t) => t.label), ["lun 2", "mar 3", "mer 4", "gio 5", "ven 6", "sab 7", "dom 8"]);
  const q = L.chartSeries(pts, "Q", 0, { today: "2026-11-06", best: true });
  assert.equal(q.step, "W");
  assert.deepEqual(q.buckets.map((b) => b.v), [65.7, 65.55, 66]); // best of each week, not the average
  assert.deepEqual(q.ticks.map((t) => t.label), ["ott", "nov", "dic"]);
  const all = L.chartSeries(pts, "all", 0, { today: "2026-11-06" });
  assert.equal(all.from, "2026-10-02");
  assert.equal(all.hasOlder, false);
});

test("windowAgo says how far back a window is", () => {
  assert.equal(L.windowAgo("2026-11-02", "W", "2026-11-06"), "questa settimana");
  assert.equal(L.windowAgo("2026-10-26", "W", "2026-11-06"), "settimana scorsa");
  assert.equal(L.windowAgo("2026-10-12", "W", "2026-11-06"), "3 settimane fa");
  assert.equal(L.windowAgo("2026-08-01", "M", "2026-11-06"), "3 mesi fa");
  assert.equal(L.windowAgo("2026-07-01", "Q", "2026-11-06"), "trimestre scorso");
  assert.equal(L.windowAgo("2025-10-01", "Q", "2026-11-06"), "4 trimestri fa");
  assert.equal(L.windowAgo("2024-01-01", "Y", "2026-11-06"), "2 anni fa");
});

test("deadline and dueText count down, then count the days overdue", () => {
  assert.equal(L.dueText(L.deadline(L.addDays(today, 2), 3)), "scade tra 2 gg");
  assert.equal(L.dueText(L.deadline(L.addDays(today, 1), 3)), "scade domani");
  assert.equal(L.dueText(L.deadline(today, 3)), "scade oggi");
  assert.equal(L.dueText(L.deadline(L.addDays(today, -3), 3), "e"), "scadute da 3 gg");
  assert.equal(L.deadline(L.addDays(today, 9), 3).state, "ok");
  assert.equal(L.deadline(null, 3).state, "over");
});

test("coaching: next instalment due 30 days after the last payment", () => {
  const d = { plans: [{ id: "p", number: 1, startDate: "2026-10-13", endDate: "2027-10-12", total: 1300, count: 4 }], payments: [{ id: "q", planId: "p", date: "2026-10-13", amount: 325 }] };
  const st = L.planStatus(d);
  assert.equal(st.next, 2);
  assert.equal(st.dueBy, "2026-11-12");
  assert.equal(st.paid, 325);
});

test("merge keeps the newer version of each record, deletions included", () => {
  const a = { cycles: [], weights: [{ id: "w1", kg: 78, updatedAt: "2026-10-01" }, { id: "w2", kg: 77, updatedAt: "2026-10-05" }] };
  const b = { cycles: [], weights: [{ id: "w1", kg: 77.5, updatedAt: "2026-10-03" }, { id: "w2", kg: 77, deleted: true, updatedAt: "2026-10-02" }], plans: [{ id: "p", updatedAt: "2026-10-04" }] };
  const m = merge(a, b);
  assert.equal(m.weights.find((w) => w.id === "w1").kg, 77.5);
  assert.equal(m.weights.find((w) => w.id === "w2").deleted, undefined);
  assert.equal(m.plans.length, 1);
});

test("fmtSet writes reps first, then kg", () => {
  assert.equal(L.fmtSet({ reps: 3, load: 45 }), "3×45 kg");
  assert.equal(L.fmtSet({ reps: 18, load: null }), "18 rip");
});

test("similarity and catalogMatches: same name, similar name, new", () => {
  assert.equal(L.similarity("Row machine (presa stretta)", "row machine presa stretta"), 1);
  assert.ok(L.similarity("Row machine (presa stretta)", "Row machine stretta") < 1);
  const cat = [{ id: "a", name: "Row machine stretta" }, { id: "b", name: "Row machine (presa stretta)", deleted: true }, { id: "c", name: "Squat" }];
  const m = L.catalogMatches(cat, "Row machine (presa stretta)");
  assert.equal(m.kind, "sim");
  assert.deepEqual(m.cands.map((c) => c.ex.id), ["a"], "deleted exercises are never offered");
  assert.equal(L.catalogMatches(cat, "squat").kind, "ok");
  assert.equal(L.catalogMatches([], "Squat").kind, "new");
  assert.equal(L.catalogMatches(cat, "Leg raises a terra").kind, "new");
});

test("cycleEnd: a cycle closed early ends on its endDate, and plans only the weeks it lasted", () => {
  const c = cycle({ startDate: "2026-10-19", weeks: 4, sheets: { A: [slot], B: [{ ...slot, id: "B1" }] } });
  assert.equal(L.cycleEnd(c), "2026-11-15");
  const cut = { ...c, endDate: "2026-10-23", closed: true };
  assert.equal(L.cycleEnd(cut), "2026-10-23");
  assert.equal(L.plannedSessions({ sessions: [] }, cut), 2, "one week of two sheets");
});

test("schemaLabel leaves out blocks with 0 sets that week", () => {
  const blocks = [{ mav: true, sets: [3, 3], reps: ["7", "7"] }, { sets: [3, 0], reps: ["4", ""] }];
  assert.equal(L.schemaLabel(blocks, 1), "MAV 7 + 3×4");
  assert.equal(L.schemaLabel(blocks, 2), "MAV 7");
  assert.equal(L.targetsFor(blocks, 2).length, 3);
});

test("toggleFeedback: Leggero and Pesante exclude each other, the rest add up", () => {
  assert.deepEqual(L.toggleFeedback([], "heavy"), ["heavy"]);
  assert.deepEqual(L.toggleFeedback(["heavy", "pain"], "light"), ["light", "pain"]);
  assert.deepEqual(L.toggleFeedback(["pain", "shortRest"], "technique"), ["shortRest", "technique", "pain"]);
  assert.deepEqual(L.toggleFeedback(["shortRest"], "shortRest"), []);
});

test("feedbackLine joins the feedback given, the pain zone and the note", () => {
  const entry = { feedback: ["heavy", "pain"], painWhere: "spalla dx", note: "panca stretta", sets: [{ reps: 2, load: 40, done: true }] };
  assert.equal(L.feedbackText(entry), "Pesante · Fastidio: spalla dx");
  assert.equal(L.feedbackLine(entry), "Pesante · Fastidio: spalla dx · panca stretta");
  assert.equal(L.feedbackLine({ sets: [] }), "");
  assert.equal(L.feedbackText({ feedback: ["pain"] }), "Fastidio");
});

test("painZones lists the zones used before, most recent first, without repeats", () => {
  const s = (date, painWhere, fb = ["pain"]) => ({ id: date + painWhere, date, entries: { a: { feedback: fb, painWhere } } });
  const d = { sessions: [s("2026-11-01", "Spalla dx"), s("2026-11-05", "gomito sx"), s("2026-11-08", "spalla dx"), s("2026-11-09", "polso", ["heavy"])] };
  assert.deepEqual(L.painZones(d), ["spalla dx", "gomito sx"]);
});

test("cycleComplete: every sheet of the last week done", () => {
  const cycle = { id: "c1", weeks: 2, sheets: { A: [], B: [] } };
  const s = (sheet, week) => ({ id: sheet + week, cycleId: "c1", sheet, week, date: "2026-11-0" + week, finishedAt: "x", entries: {} });
  assert.equal(L.cycleComplete({ sessions: [s("A", 1), s("B", 1), s("A", 2)] }, cycle), false);
  assert.equal(L.cycleComplete({ sessions: [s("A", 1), s("B", 1), s("A", 2), s("B", 2)] }, cycle), true);
});

test("cycleCheckin: short answers to the coach's end-of-cycle questions", () => {
  const ex = (id, name, district) => ({ id, name, district });
  const exercises = [ex("panca", "Panca", "P"), ex("row", "Row", "D"), ex("alzate", "Alzate", "S"), ex("squat", "Squat", "Q"), ex("military", "Military", "S")];
  const slot = (id, exerciseId, reps) => ({ id, exerciseId, blocks: [{ sets: [3, 3, 3, 3], reps: [reps, reps, reps, reps] }] });
  const cycle = { id: "c2", number: 2, startDate: "2026-11-16", weeks: 4,
    sheets: { A: [slot("A1", "panca", "6"), slot("A2", "row", "10-12")], B: [slot("B1", "alzate", "12"), slot("B2", "squat", "8"), slot("B3", "military", "10")] } };
  const set = (reps, load) => ({ reps, load, done: true });
  const s3 = (reps, load) => [set(reps, load), set(reps, load), set(reps, load)];
  let n = 0;
  const sess = (sheet, week, entries) => ({ id: `s${n++}`, cycleId: "c2", sheet, week, date: `2026-11-${16 + (week - 1) * 7 + (sheet === "A" ? 0 : 2)}`, createdAt: "", finishedAt: "x", entries });
  const sessions = [
    // Panca: up every week, then one set short in week 3. Row: steady, Leggero in week 2.
    sess("A", 1, { A1: { sets: s3(6, 60) }, A2: { sets: s3(10, 50) } }),
    sess("A", 2, { A1: { sets: s3(6, 65) }, A2: { sets: s3(10, 50), feedback: ["light"] } }),
    sess("A", 3, { A1: { sets: [set(6, 70), set(6, 70), set(4, 70)], feedback: ["heavy", "pain"], painWhere: "spalla dx" }, A2: { sets: s3(10, 50) } }),
    // Alzate: fewer reps at the same load in week 2 (regress), with Recupero breve. Squat: reps over target.
    // Military: 46×10 then 44×8 is a lighter load, not a regress.
    sess("B", 1, { B1: { sets: s3(12, 10) }, B2: { sets: s3(8, 80) }, B3: { sets: s3(10, 46) } }),
    sess("B", 2, { B1: { sets: s3(10, 10), feedback: ["shortRest", "pain"], painWhere: "Spalla dx" }, B2: { sets: s3(10, 80) }, B3: { sets: s3(8, 44) } }),
  ];
  const d = { exercises, cycles: [cycle], sessions };
  const a = L.cycleCheckin(d, cycle, { minutes: (s) => [60, 70, 80, 50, 75][+s.id.slice(1)], today: "2026-12-02" }).map((x) => x.a);
  assert.equal(a[0], [
    "- Fallite: Panca (4 rip su 6, 3ª serie, sett. 3); Alzate (10 rip su 12, 1ª serie, sett. 2); Military (8 rip su 10, 1ª serie, sett. 2).",
    "- Regressi: Alzate (sett. 2: da 10 kg × 12 a 10 kg × 10).",
    "- Stallo (massimale fermo): Row.",
    "- Margine (Leggero o sopra le rip previste): Row, Squat.",
    "- Migliorati (massimale stimato): Panca +17%, Squat +5%.",
  ].join("\n"));
  assert.equal(a[1], "Più affaticati: Petto (1 Pesante), Spalle (1 Recupero breve).\nDa spingere: Dorsali (1 Leggero).");
  assert.equal(a[2], "Spalla dx: Alzate (sett. 2), Panca (sett. 3).");
  assert.equal(a[3], "5 allenamenti su 6 previsti (sett. 3: 1/2). Durata media: Scheda A 1 h 10 min, Scheda B 1 h 03 min.");
  assert.equal(a[4], "No, settimana 3 di 4 del ciclo 2 (16 nov – 13 dic 2026).");
  const empty = L.cycleCheckin({ exercises, cycles: [cycle], sessions: [] }, cycle, { today: "2026-12-20" }).map((x) => x.a);
  assert.deepEqual(empty, ["Niente da segnalare: progressioni rispettate.", "Niente da segnalare.", "Nessun dolore articolare.",
    "0 allenamenti su 8 previsti (sett. 1: 0/2, sett. 2: 0/2, sett. 3: 0/2, sett. 4: 0/2).", "Ciclo 2 concluso (16 nov – 13 dic 2026, 4 settimane)."]);
});

test("weightWindow starts the day after the previous check, else the last 7 days", () => {
  const m = (date) => ({ id: date, date, values: {} });
  const d = { measurements: [m("2026-11-20"), m("2026-12-01"), m("2026-12-12"), { ...m("2026-12-05"), deleted: true }] };
  assert.deepEqual(L.weightWindow(d, "2026-12-12"), { from: "2026-12-02", since: "2026-12-01" }); // check taken on the export day
  assert.deepEqual(L.weightWindow(d, "2026-12-10"), { from: "2026-12-02", since: "2026-12-01" }); // exported before the new check
  assert.deepEqual(L.weightWindow(d, "2026-11-20"), { from: "2026-11-14", since: null });
  assert.deepEqual(L.weightWindow({ measurements: [] }, "2026-12-12"), { from: "2026-12-06", since: null });
});
