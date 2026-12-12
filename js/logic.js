// Pure helpers: dates, targets, substitutions, history, logbook and report figures.
import { live } from "./data.js";

/* ---------- Dates and formatting ---------- */
export const DAYS = ["dom", "lun", "mar", "mer", "gio", "ven", "sab"];
export const MONTHS = ["gen", "feb", "mar", "apr", "mag", "giu", "lug", "ago", "set", "ott", "nov", "dic"];
const pad = (n) => String(n).padStart(2, "0");

export const toISO = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
export const todayISO = () => toISO(new Date());
export function parseISO(s) { const [y, m, d] = s.split("-").map(Number); return new Date(y, m - 1, d, 12); }
export function addDays(s, n) { const d = parseISO(s); d.setDate(d.getDate() + n); return toISO(d); }
export function daysBetween(a, b) { return Math.round((parseISO(b) - parseISO(a)) / 86400000); }

export function fmtDate(s, { weekday = true, year = false } = {}) {
  if (!s) return "";
  const d = parseISO(s);
  return `${weekday ? DAYS[d.getDay()] + " " : ""}${d.getDate()} ${MONTHS[d.getMonth()]}${year ? " " + d.getFullYear() : ""}`;
}
export function fmtRange(a, b) { return `${fmtDate(a, { weekday: false })} – ${fmtDate(b, { weekday: false, year: true })}`; }
export function fmtRest(sec) {
  if (sec == null) return "";
  if (sec < 60) return `${sec} s`;
  const m = Math.floor(sec / 60), s = sec % 60;
  return s ? `${m}:${pad(s)} min` : `${m} min`;
}
export const fmtNum = (n) => (n == null || n === "" ? "" : String(Math.round(n * 100) / 100).replace(".", ","));
/** Signed difference; `decimals` fixed when given (body weight uses 2), otherwise rounded to one. */
export function fmtDelta(a, b, decimals = null) {
  if (a == null || b == null) return "–";
  const f = 10 ** (decimals ?? 1), d = Math.round((a - b) * f) / f;
  const abs = decimals != null ? Math.abs(d).toFixed(decimals).replace(".", ",") : fmtNum(Math.abs(d));
  return (d > 0 ? "+" : d < 0 ? "−" : "±") + abs;
}
/** Body weight, always with two decimals (77,85). */
export const fmtKg = (n) => (n == null ? "" : n.toFixed(2).replace(".", ","));
export function parseNum(v) {
  if (v == null) return null;
  const s = String(v).trim().replace(",", ".");
  if (s === "") return null;
  const n = Number(s);
  return Number.isFinite(n) ? n : null;
}
export const norm = (s) => String(s || "").toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/[^a-z0-9 ]/g, " ").replace(/\s+/g, " ").trim();
export const slug = (s) => norm(s).replace(/ /g, "-");

/* ---------- Catalog ---------- */
const letterPairs = (s) => { const t = s.replace(/ /g, ""), out = []; for (let i = 0; i < t.length - 1; i++) out.push(t.slice(i, i + 2)); return out; };
/** How alike two exercise names are, 0..1: 1 only for the same normalised name, else the better of shared letter pairs and shared words. */
export function similarity(a, b) {
  a = norm(a); b = norm(b);
  if (a === b) return 1;
  const pa = letterPairs(a), left = letterPairs(b), total = pa.length + left.length;
  let hit = 0;
  for (const p of pa) { const i = left.indexOf(p); if (i >= 0) { hit++; left.splice(i, 1); } }
  const wa = new Set(a.split(" ")), wb = new Set(b.split(" "));
  const words = [...wa].filter((w) => wb.has(w)).length / Math.max(wa.size, wb.size);
  return Math.max(total ? (2 * hit) / total : 0, words) * 0.98;
}
/** Catalog exercises for a coach name: "ok" (same name), "sim" (up to 3 similar, best first) or "new". */
export function catalogMatches(exercises, name) {
  const cands = live(exercises).map((ex) => ({ ex, score: similarity(name, ex.name) })).filter((c) => c.score >= 0.5)
    .sort((x, y) => y.score - x.score).slice(0, 3);
  return { kind: !cands.length ? "new" : cands[0].score === 1 ? "ok" : "sim", cands };
}
export const exerciseOf = (d, id) => d.exercises.find((e) => e.id === id);
export const exName = (d, id) => exerciseOf(d, id)?.name || "Esercizio rimosso";
export const barOf = (d, id) => d.bars.find((b) => b.id === id);

/* ---------- Cycles ---------- */
export const cyclesSorted = (d) => live(d.cycles).sort((a, b) => a.number - b.number);
/**
 * Weigh-ins for the measures sheet as of `date`: from the day after the previous circumference check
 * (the last one before `date`) so none is left out between two checks; the last 7 days when there is none.
 */
export function weightWindow(d, date) {
  const prev = live(d.measurements).filter((m) => m.date < date).sort((a, b) => (a.date > b.date ? 1 : -1)).pop();
  return { from: prev ? addDays(prev.date, 1) : addDays(date, -6), since: prev?.date || null };
}

/** The cycle in progress: the newest one already started and not closed (a program imported ahead of its start waits). */
export function currentCycle(d) {
  const cs = cyclesSorted(d), today = todayISO();
  const started = cs.filter((c) => c.startDate <= today);
  return started.filter((c) => !c.closed).pop() || started.pop() || cs[0] || null;
}
/** A cycle imported ahead of its start, still waiting: the Home says when it begins. */
export function upcomingCycle(d) {
  const today = todayISO();
  return cyclesSorted(d).find((c) => c.startDate > today) || null;
}
/** Close every open cycle once a newer one has started (unless reopened by hand); returns true when something changed. */
export function closeSupersededCycles(d, now) {
  const today = todayISO();
  let changed = false;
  for (const c of cyclesSorted(d)) {
    const next = cyclesSorted(d).find((x) => x.number > c.number && x.startDate <= today);
    if (!c.closed && !c.keepOpen && next) { c.closed = true; c.closedAt = now; c.updatedAt = now; changed = true; }
  }
  return changed;
}
/**
 * Older data: a session using a permanent substitution read its scheme from the cycle override, so removing
 * the override rewrote history. Freeze the scheme into each such entry; returns true when something changed.
 */
export function freezeSubstitutionSchemas(d, now) {
  let changed = false;
  for (const s of live(d.sessions)) {
    const c = d.cycles.find((x) => x.id === s.cycleId);
    for (const [slotId, e] of Object.entries(s.entries || {})) {
      const ov = c?.overrides?.[slotId];
      if (e.substitution && !e.schema && ov?.schema && ov.exerciseId === e.exerciseId) { e.schema = ov.schema; s.updatedAt = now; changed = true; }
    }
  }
  return changed;
}
export const sheetLetters = (c) => Object.keys(c?.sheets || {});
/** Last day of a cycle: its planned weeks, or the day it was closed early when a new program started sooner. */
export const cycleEnd = (c) => c.endDate || addDays(c.startDate, c.weeks * 7 - 1);
export function weekForDate(c, date) {
  const w = Math.floor(daysBetween(c.startDate, date) / 7) + 1;
  return Math.min(Math.max(w, 1), c.weeks);
}

/* ---------- Blocks and targets ---------- */
export const atWeek = (arr, w) => (Array.isArray(arr) ? arr[Math.min(w, arr.length) - 1] : arr);

/** Flat list of the sets expected in week `w`, one item per set. */
export function targetsFor(blocks, w) {
  const out = [];
  (blocks || []).forEach((b, bi) => {
    const n = Number(atWeek(b.sets, w)) || 0;
    const reps = String(atWeek(b.reps, w) ?? "");
    for (let j = 0; j < n; j++) {
      out.push({ block: bi, reps, mav: !!b.mav, role: b.mav ? (j === n - 1 ? "mav" : "warm") : "", index: j, n });
    }
  });
  return out;
}
/** Set indices that count in stats: MAV warm-up sets are left out. */
export const countedIdx = (blocks, w) => targetsFor(blocks, w).map((t, i) => (t.role === "warm" ? -1 : i)).filter((i) => i >= 0);
/** Set indices written in the coach logbook: the whole MAV block is left out. */
export const logbookIdx = (blocks, w) => targetsFor(blocks, w).map((t, i) => (t.mav ? -1 : i)).filter((i) => i >= 0);

export function blockLabel(b, w) {
  const n = atWeek(b.sets, w), r = atWeek(b.reps, w);
  return b.mav ? `MAV ${r}` : `${n}×${r}`;
}
/** The week's scheme, e.g. "MAV 7 + 3×4"; blocks with 0 sets that week are left out. */
export const schemaLabel = (blocks, w) => (blocks || []).filter((b) => ![0, "0"].includes(atWeek(b.sets, w))).map((b) => blockLabel(b, w)).join(" + ") || "–";
export const isNumericReps = (r) => /^\d+$/.test(String(r));

/* ---------- Slots and substitutions ---------- */
/**
 * Which exercise and which scheme a slot uses in a given session.
 * A session entry wins; otherwise a permanent override from its starting week; otherwise the coach's exercise.
 */
export function resolveSlot(cycle, slot, session) {
  const ov = cycle.overrides?.[slot.id];
  const ovActive = !!ov && (!session || session.week >= ov.fromWeek);
  const entry = session?.entries?.[slot.id];
  if (entry?.exerciseId) {
    if (entry.exerciseId === slot.exerciseId) return { exerciseId: slot.exerciseId, blocks: slot.blocks, substitution: null };
    const fromOverride = ov && ov.exerciseId === entry.exerciseId ? ov.schema : null;
    return { exerciseId: entry.exerciseId, blocks: entry.schema || fromOverride || slot.blocks, substitution: entry.substitution || "today" };
  }
  if (ovActive) return { exerciseId: ov.exerciseId, blocks: ov.schema || slot.blocks, substitution: "permanent" };
  return { exerciseId: slot.exerciseId, blocks: slot.blocks, substitution: null };
}

/* ---------- Sessions ---------- */
const sessionKey = (s) => `${s.date}|${s.createdAt || ""}`;
/**
 * Training order: cycle, then week, then date. A week-1 session logged late (or dated after a week-2 one)
 * still comes before week 2, so history, prefill and "last time" follow the programme, not the calendar.
 */
const pad4 = (n) => String(n ?? 0).padStart(4, "0");
export const sessionOrder = (d, s) => `${pad4(d.cycles?.find((c) => c.id === s.cycleId)?.number)}|${pad4(s.week)}|${sessionKey(s)}`;
export const sessionsOf = (d, cycleId) => live(d.sessions).filter((s) => s.cycleId === cycleId).sort((a, b) => (sessionOrder(d, a) > sessionOrder(d, b) ? 1 : -1));
export const doneSets = (entry) => (entry?.sets || []).filter((s) => s && s.done);
export const sessionHasWork = (s) => Object.values(s.entries || {}).some((e) => doneSets(e).length > 0);
export const openSession = (d) => live(d.sessions).filter((s) => !s.finishedAt).sort((a, b) => (sessionKey(a) > sessionKey(b) ? -1 : 1))[0] || null;

export function nextSuggestion(d, cycle) {
  const L = sheetLetters(cycle);
  const done = sessionsOf(d, cycle.id).filter((s) => s.finishedAt || sessionHasWork(s));
  if (!done.length) return { sheet: L[0], week: 1 };
  const last = done[done.length - 1];
  const i = L.indexOf(last.sheet);
  if (i >= 0 && i < L.length - 1) return { sheet: L[i + 1], week: last.week };
  return { sheet: L[0], week: Math.min(last.week + 1, cycle.weeks) };
}
/** Every sheet of the last week done: nothing left to suggest in this cycle. */
export const cycleComplete = (d, cycle) => sheetLetters(cycle).length > 0 && sheetLetters(cycle).every((l) => doneInWeek(d, cycle, l, cycle.weeks));
export const doneInWeek = (d, cycle, sheet, week) => sessionsOf(d, cycle.id).some((s) => s.sheet === sheet && s.week === week && (s.finishedAt || sessionHasWork(s)));

/* ---------- History ---------- */
/** Every logged appearance of an exercise, newest first, across all cycles. */
export function historyFor(d, exerciseId, { before = null } = {}) {
  const out = [], limit = before && sessionOrder(d, before);
  for (const s of live(d.sessions)) {
    if (before && (s.id === before.id || sessionOrder(d, s) >= limit)) continue;
    const c = d.cycles.find((x) => x.id === s.cycleId && !x.deleted);
    if (!c) continue;
    for (const slot of c.sheets[s.sheet] || []) {
      const e = s.entries?.[slot.id];
      if (!e || !doneSets(e).length) continue;
      const r = resolveSlot(c, slot, s);
      if (r.exerciseId !== exerciseId) continue;
      out.push({ session: s, cycle: c, slot, entry: e, blocks: r.blocks });
    }
  }
  return out.sort((a, b) => (sessionOrder(d, a.session) > sessionOrder(d, b.session) ? -1 : 1));
}
/** Extra sets added beyond the coach's targets sit after the planned ones. */
export function extraIdx(entry, blocks, w) {
  const n = targetsFor(blocks, w).length, out = [];
  for (let i = n; i < n + (entry?.extra || 0); i++) out.push(i);
  return out;
}
export function countedSets(item) {
  const idx = [...countedIdx(item.blocks, item.session.week), ...extraIdx(item.entry, item.blocks, item.session.week)];
  return idx.map((i) => item.entry.sets?.[i]).filter((s) => s && s.done);
}
/** Every counted set (warm-ups excluded) with a load, logged on an exercise before a given session. */
export function loadedSetsBefore(d, exerciseId, session) {
  return historyFor(d, exerciseId, { before: session }).flatMap((h) => countedSets(h)).filter((st) => st.load != null);
}
/**
 * Whether a set is a personal record against earlier sets: a load heavier than ever ("load"), or a load already
 * lifted done for more reps than ever at that load or heavier ("reps": 10×100 after 8×100, but not 8×90 after
 * 10×100). Returns { kind, prev } with the set it beats, or null. The first time on an exercise is never a record.
 */
export function recordOf(set, earlier) {
  if (!set || set.load == null || !earlier.length) return null;
  const top = bestSet(earlier);
  if (set.load > top.load) return { kind: "load", prev: top };
  if (set.reps == null) return null;
  const same = earlier.filter((e) => e.load === set.load);
  if (!same.length) return null;
  const heavier = earlier.filter((e) => e.load >= set.load);
  if (set.reps <= Math.max(...heavier.map((e) => e.reps ?? 0))) return null;
  return { kind: "reps", prev: same.reduce((b, e) => ((e.reps ?? 0) > (b.reps ?? 0) ? e : b)) };
}
/** The best record among some sets (heaviest, then most reps, the earlier one on a full tie): { set, index, rec } or null. */
export function bestRecord(sets, earlier) {
  let out = null;
  sets.forEach((set, index) => {
    const rec = recordOf(set, earlier);
    if (!rec) return;
    if (!out || set.load > out.set.load || (set.load === out.set.load && (set.reps ?? 0) > (out.set.reps ?? 0))) out = { set, index, rec };
  });
  return out;
}
/** "105 kg (prima 100 kg)" for a heavier load, "10×100 kg (prima 8×100 kg)" for more reps. */
export const recordText = (set, rec) => (rec.kind === "load" ? `${fmtNum(set.load)} kg (prima ${fmtNum(rec.prev.load)} kg)` : `${fmtSet(set)} (prima ${fmtSet(rec.prev)})`);
export function bestSet(sets) {
  return (sets || []).reduce((b, s) => (!b || (s.load ?? 0) > (b.load ?? 0) || ((s.load ?? 0) === (b.load ?? 0) && (s.reps ?? 0) > (b.reps ?? 0)) ? s : b), null);
}
/** One set as "reps×kg": repetitions first, then the plate load with its unit. */
export const fmtSet = (s) => (s.load == null ? `${s.reps ?? "–"} rip` : `${s.reps ?? "–"}×${fmtNum(s.load)} kg`);

/* ---------- Exercise variants (e.g. progressive steps of the same movement) ---------- */
/** Variant used in a logged entry; entries logged before variants were set count as the first one. */
export const variantOf = (d, entry) => entry?.variant || exerciseOf(d, entry?.exerciseId)?.variants?.[0] || "";
/** "S1–2 a terra · S3 alla sbarra" from { week: variant }, merging consecutive weeks with the same variant. */
export function variantSummary(byWeek) {
  const weeks = Object.keys(byWeek).map(Number).sort((a, b) => a - b), out = [];
  for (const w of weeks) {
    const g = out[out.length - 1];
    if (g && g.v === byWeek[w] && g.to === w - 1) g.to = w; else out.push({ from: w, to: w, v: byWeek[w] });
  }
  return out.map((g) => `S${g.from}${g.to > g.from ? `–${g.to}` : ""} ${g.v}`).join(" · ");
}

/* ---------- Exercise feedback ---------- */
/** Quick feedback on an exercise, toggled after doing it. "Leggero" and "Pesante" exclude each other. */
export const FEEDBACK = [
  { k: "light", label: "Leggero" }, { k: "heavy", label: "Pesante" }, { k: "shortRest", label: "Recupero breve" },
  { k: "technique", label: "Tecnica calata" }, { k: "pain", label: "Fastidio" },
];
const FEEDBACK_EXCLUDES = { light: "heavy", heavy: "light" };
/** The feedback list with `k` switched on or off, in the fixed order of FEEDBACK. */
export function toggleFeedback(list, k) {
  const on = new Set(list || []);
  if (on.has(k)) on.delete(k); else { on.add(k); on.delete(FEEDBACK_EXCLUDES[k]); }
  return FEEDBACK.map((f) => f.k).filter((x) => on.has(x));
}
/** "Pesante · Fastidio: spalla dx", or "" with no feedback. */
export function feedbackText(entry) {
  return (entry?.feedback || []).map((k) => {
    const f = FEEDBACK.find((x) => x.k === k);
    if (!f) return "";
    return k === "pain" && entry.painWhere ? `${f.label}: ${entry.painWhere}` : f.label;
  }).filter(Boolean).join(" · ");
}
/** One line for the logbook: the feedback given and the note of that day. */
export const feedbackLine = (entry) => [feedbackText(entry), entry?.note || ""].filter(Boolean).join(" · ");
/** Where pain was felt before, most recent first and without repeats: offered as one-tap choices. */
export function painZones(d, limit = 4) {
  const seen = new Map();
  for (const s of live(d.sessions).slice().sort((a, b) => (b.date || "").localeCompare(a.date || "") || (b.createdAt || "").localeCompare(a.createdAt || ""))) {
    for (const e of Object.values(s.entries || {})) {
      const z = (e.feedback || []).includes("pain") && String(e.painWhere || "").trim();
      if (z && !seen.has(z.toLowerCase())) seen.set(z.toLowerCase(), z);
    }
  }
  return [...seen.values()].slice(0, limit);
}

/* ---------- Coach logbook ---------- */
export function logbookRows(d, cycle, sheet) {
  const sessions = sessionsOf(d, cycle.id).filter((s) => s.sheet === sheet);
  const rows = [];
  for (const slot of cycle.sheets[sheet] || []) {
    const ids = [slot.exerciseId];
    for (const s of sessions) {
      if (!s.entries?.[slot.id]) continue;
      const r = resolveSlot(cycle, slot, s);
      if (!ids.includes(r.exerciseId)) ids.push(r.exerciseId);
    }
    const ov = cycle.overrides?.[slot.id];
    if (ov && !ids.includes(ov.exerciseId)) ids.push(ov.exerciseId);
    for (const exId of ids) {
      const weeks = {}, variants = {}, feedback = {};
      for (const s of sessions) {
        const e = s.entries?.[slot.id];
        if (!e) continue;
        const r = resolveSlot(cycle, slot, s);
        if (r.exerciseId !== exId) continue;
        const sets = [...logbookIdx(r.blocks, s.week), ...extraIdx(e, r.blocks, s.week)].map((i) => e.sets?.[i]).filter((x) => x && x.done);
        if (sets.length) { weeks[s.week] = sets; const v = variantOf(d, e); if (v) variants[s.week] = v; }
        const fb = feedbackLine(e);
        if (fb) feedback[s.week] = fb;
      }
      rows.push({ slotId: slot.id, exerciseId: exId, isSub: exId !== slot.exerciseId, originalId: slot.exerciseId, weeks, variants, feedback });
    }
  }
  return rows;
}

/* ---------- Body measurements ---------- */
export const MEASURES = [
  { k: "neck", name: "Collo", hint: "Metro a metà del collo", line: [92, 50, 108, 50] },
  { k: "shoulders", name: "Spalle", hint: "Nel punto più ampio delle spalle", line: [50, 68, 150, 68] },
  { k: "chest", name: "Petto", hint: "Sotto le ascelle, nel punto più ampio tra dorsale e petto", line: [60, 94, 140, 94] },
  { k: "arm", name: "Braccio destro", hint: "Nel punto più ampio del braccio", line: [38, 102, 64, 102] },
  { k: "waist", name: "Vita", hint: "Nel punto più stretto del girovita", line: [62, 140, 138, 140] },
  { k: "hips", name: "Fianchi", hint: "Due dita sotto l'ombelico", line: [64, 163, 136, 163] },
  { k: "glutes", name: "Gluteo", hint: "Nel punto più ampio del gluteo", line: [62, 186, 138, 186] },
  { k: "thigh", name: "Coscia destra", hint: "Nel punto più ampio della coscia", line: [62, 224, 98, 224] },
];
export const DISTRICTS = ["P", "T", "D", "S", "B", "TB", "Q", "E", "G", "A", "Z"];
export const DISTRICT_NAMES = { P: "Petto", T: "Trazioni / dorso", D: "Dorsali", S: "Spalle", B: "Bicipiti", TB: "Tricipiti", Q: "Quadricipiti", E: "Femorali / glutei", G: "Glutei", A: "Addome", Z: "Polpacci" };

/* ---------- Report ---------- */
export function plannedSessions(d, c) {
  const L = sheetLetters(c).length;
  if (c.closed) return Math.min(weekForDate(c, cycleEnd(c)), c.weeks) * L;
  const done = sessionsOf(d, c.id).filter(sessionHasWork).length;
  const w = Math.min(weekForDate(c, todayISO()), c.weeks);
  return Math.max(done, (w - 1) * L);
}

export function reportData(d, cycleIds) {
  const cycles = cyclesSorted(d).filter((c) => cycleIds.includes(c.id));
  const items = [];
  for (const c of cycles) {
    for (const s of sessionsOf(d, c.id)) {
      for (const slot of c.sheets[s.sheet] || []) {
        const e = s.entries?.[slot.id];
        if (!e || !doneSets(e).length) continue;
        const r = resolveSlot(c, slot, s);
        const item = { session: s, cycle: c, slot, entry: e, blocks: r.blocks, exerciseId: r.exerciseId };
        item.sets = countedSets(item);
        if (item.sets.length) items.push(item);
      }
    }
  }
  const sessionsDone = cycles.reduce((n, c) => n + sessionsOf(d, c.id).filter(sessionHasWork).length, 0);
  const planned = cycles.reduce((n, c) => n + plannedSessions(d, c), 0);

  const exIds = [...new Set(items.map((i) => i.exerciseId))];
  const compare = exIds.map((id) => ({
    exerciseId: id,
    name: exName(d, id),
    perCycle: cycles.map((c) => {
      const its = items.filter((i) => i.exerciseId === id && i.cycle.id === c.id);
      if (!its.length) return null;
      const weeks = its.map((i) => i.session.week);
      const first = its.filter((i) => i.session.week === Math.min(...weeks)).flatMap((i) => i.sets);
      const last = its.filter((i) => i.session.week === Math.max(...weeks)).flatMap((i) => i.sets);
      return { first: bestSet(first)?.load ?? null, last: bestSet(last)?.load ?? null };
    }),
  })).sort((a, b) => a.name.localeCompare(b.name, "it"));

  const volume = {};
  for (const i of items) {
    const dist = exerciseOf(d, i.exerciseId)?.district || "?";
    (volume[dist] ??= {})[i.cycle.id] = (volume[dist][i.cycle.id] || 0) + i.sets.length;
  }

  const history = {};
  for (const i of items) {
    (history[i.exerciseId] ??= []).push({ cycle: i.cycle, week: i.session.week, date: i.session.date, best: bestSet(i.sets), count: i.sets.length });
  }
  Object.values(history).forEach((h) => h.sort((a, b) => (a.date > b.date ? 1 : -1)));

  return { cycles, sessionsDone, planned, compare, volume, history, exerciseIds: exIds };
}

/* ---------- End-of-cycle check-in ---------- */
// Short answers to the coach's end-of-cycle questions, to paste in the form. Only work sets count (no MAV), and a
// change under 2.5% of the estimated max is not a change: one rep more or less is noise, not progress or regress.
const CHANGE = 0.025;
/** Estimated one-rep max (Epley); with no load, the reps. Lets 3×7 and 3×4 weeks be compared. */
const estMax = (st) => (st.load ? st.load * (1 + (st.reps || 0) / 30) : st.reps || 0);
const signedPct = (x) => `${x >= 0 ? "+" : "−"}${Math.abs(Math.round(x * 100))}%`;
/** "sett. 2", "sett. 2 e 3", "sett. 1, 2 e 4". */
const weeksText = (ws) => `sett. ${ws.length < 2 ? ws.join("") : `${ws.slice(0, -1).join(", ")} e ${ws[ws.length - 1]}`}`;
/** "55 min", "1 h 05 min". */
const durationText = (m) => (m < 60 ? `${m} min` : `${Math.floor(m / 60)} h ${String(m % 60).padStart(2, "0")} min`);
/** A set as "10,5 kg × 12", or "12 rip" with no load (load 0). */
const spoken = (st) => (st.load ? `${fmtNum(st.load)} kg × ${st.reps}` : `${st.reps} rip`);
/** Lower and upper reps of a target like "6" or "10-12"; null for "max" or text. */
function repRange(reps) {
  const m = /^\s*(\d+)\s*(?:-\s*(\d+))?\s*$/.exec(reps || "");
  return m && { min: +m[1], max: +(m[2] || m[1]) };
}

/** Per exercise and week: best estimated max, most reps at each load, variant, reps under target, reps over target, feedback. */
function cycleWork(d, c) {
  const byEx = new Map();
  for (const s of sessionsOf(d, c.id)) {
    for (const slot of c.sheets[s.sheet] || []) {
      const e = s.entries?.[slot.id];
      if (!e) continue;
      const r = resolveSlot(c, slot, s), w = s.week, targets = targetsFor(r.blocks, w);
      const ex = byEx.get(r.exerciseId) || { exerciseId: r.exerciseId, weeks: new Map() };
      byEx.set(r.exerciseId, ex);
      const wk = ex.weeks.get(w) || { best: 0, byLoad: new Map(), variant: variantOf(d, e), missed: [], over: true, anyOver: false, feedback: [] };
      ex.weeks.set(w, wk);
      wk.feedback.push(...(e.feedback || []));
      const idx = [...logbookIdx(r.blocks, w), ...extraIdx(e, r.blocks, w)];
      idx.forEach((i, n) => {
        const st = e.sets?.[i];
        if (!st?.done || !Number.isFinite(st.reps)) return;
        wk.best = Math.max(wk.best, estMax(st));
        const range = targets[i] && repRange(targets[i].reps);
        // Most reps at each load, with the target's top reps: a regress is only fewer reps at the same load.
        const atLoad = wk.byLoad.get(st.load || 0);
        if (!atLoad || st.reps > atLoad.reps) wk.byLoad.set(st.load || 0, { load: st.load || 0, reps: st.reps, max: range?.max ?? null });
        if (!range) return;
        // `set` counts work sets only (MAV left out), as the coach's sheet does.
        if (st.reps < range.min) wk.missed.push({ reps: st.reps, min: range.min, set: n + 1, week: w });
        if (st.reps < range.max) wk.over = false; else if (st.reps > range.max) wk.anyOver = true;
      });
    }
  }
  return [...byEx.values()].map((x) => ({ ...x, name: exName(d, x.exerciseId), weeks: [...x.weeks].sort((a, b) => a[0] - b[0]).filter(([, wk]) => wk.best || wk.feedback.length) }));
}

/** The five check-in answers for a cycle, in the order of the coach's form. minutes(session) gives a session's length. */
export function cycleCheckin(d, c, { minutes = () => null, today = todayISO() } = {}) {
  const work = cycleWork(d, c);

  // Progressions: failed (reps under the minimum), regress, stall, margin, fastest. One short line each, for a form field.
  const failed = [], regress = [], stall = [], margin = [], growth = [];
  for (const x of work) {
    const ws = x.weeks.filter(([, wk]) => wk.best > 0);
    // Failed: the worst set of the cycle ("Panca (4 rip su 6, 3ª serie, sett. 3)"), ranked by how many weeks fell short.
    const missed = x.weeks.filter(([, wk]) => wk.missed.length);
    if (missed.length) {
      const worst = missed.flatMap(([, wk]) => wk.missed).reduce((a, b) => (a.reps / a.min <= b.reps / b.min ? a : b));
      failed.push({ n: missed.length, text: `${x.name} (${worst.reps} rip su ${worst.min}, ${worst.set}ª serie, sett. ${worst.week})` });
    }
    // Regress: fewer reps than the week before at the same load and variant, and under this week's target
    // (8 reps when the plan drops from 10 to 8 is the plan, not a regress). The biggest drop is shown.
    let drop = null;
    for (let i = 1; i < ws.length; i++) {
      const [w, wk] = ws[i], [, prev] = ws[i - 1];
      if (wk.variant !== prev.variant) continue;
      for (const [load, now] of wk.byLoad) {
        const before = prev.byLoad.get(load);
        if (!before || now.reps >= before.reps || now.max == null || now.reps >= now.max) continue;
        const g = now.reps / before.reps - 1;
        if (!drop || g < drop.g) drop = { g, w, from: before, to: now };
      }
    }
    if (drop) regress.push({ n: -drop.g, text: `${x.name} (sett. ${drop.w}: da ${spoken(drop.from)} a ${spoken(drop.to)})` });
    // Margin: Leggero, or every target set above the rep range.
    const easy = x.weeks.filter(([, wk]) => wk.feedback.includes("light") || (wk.best && wk.over && wk.anyOver)).length;
    if (easy) margin.push({ n: easy, text: x.name });
    // First and last week compared only on the same variant (a harder variant is not a regress).
    const [first, last] = [ws[0]?.[1], ws[ws.length - 1]?.[1]];
    if (ws.length >= 2 && first.variant === last.variant) {
      const g = last.best / first.best - 1;
      if (Math.abs(g) < CHANGE && ws.length >= 3) stall.push({ n: 0, text: x.name });
      else if (g >= CHANGE) growth.push({ n: g, text: `${x.name} ${signedPct(g)}` });
    }
  }
  /** "- Regressi: Alzate (…); Panca (…); e altri 2.": the most recurring first, at most four exercises. */
  const line = (label, xs, sep = ", ") => {
    if (!xs.length) return "";
    const items = xs.slice().sort((a, b) => b.n - a.n).map((x) => x.text);
    return `- ${label}: ${items.slice(0, 4).join(sep)}${items.length > 4 ? `${sep}e altri ${items.length - 4}` : ""}.`;
  };
  const progress = [
    line("Fallite", failed, "; "),
    line("Regressi", regress, "; "),
    line("Stallo (massimale fermo)", stall),
    line("Margine (Leggero o sopra le rip previste)", margin),
    line("Migliorati (massimale stimato)", growth.slice(0, 3)),
  ]
    .filter(Boolean).join("\n") || "Niente da segnalare: progressioni rispettate.";

  // Muscles: feedback by district, tiring ones (Pesante, Recupero breve, Tecnica calata) and ones to push (Leggero).
  const tired = {}, push = {};
  for (const x of work) {
    const dist = DISTRICT_NAMES[exerciseOf(d, x.exerciseId)?.district] || "Altro";
    for (const [, wk] of x.weeks) for (const k of wk.feedback) {
      if (k === "light") push[dist] = (push[dist] || 0) + 1;
      else if (k !== "pain") ((tired[dist] ??= {})[k] = (tired[dist][k] || 0) + 1);
    }
  }
  const total = (o) => Object.values(o).reduce((a, b) => a + b, 0);
  const tiredText = Object.entries(tired).sort((a, b) => total(b[1]) - total(a[1]))
    .map(([dist, ks]) => `${dist} (${FEEDBACK.filter((f) => ks[f.k]).map((f) => `${ks[f.k]} ${f.label}`).join(", ")})`);
  const pushText = Object.entries(push).sort((a, b) => b[1] - a[1]).map(([dist, n]) => `${dist} (${n} Leggero)`);
  const muscles = [tiredText.length && `Più affaticati: ${tiredText.join(", ")}.`, pushText.length && `Da spingere: ${pushText.join(", ")}.`]
    .filter(Boolean).join("\n") || "Niente da segnalare.";

  // Joint pain: every "Fastidio" by zone, with exercise and weeks.
  const zones = new Map();
  for (const s of sessionsOf(d, c.id)) {
    for (const slot of c.sheets[s.sheet] || []) {
      const e = s.entries?.[slot.id];
      if (!(e?.feedback || []).includes("pain")) continue;
      const zone = String(e.painWhere || "").trim() || "zona non indicata", key = zone.toLowerCase();
      const z = zones.get(key) || { zone, ex: new Map() };
      zones.set(key, z);
      const name = exName(d, resolveSlot(c, slot, s).exerciseId), ws = z.ex.get(name) || new Set();
      z.ex.set(name, ws.add(s.week));
    }
  }
  const pain = [...zones.values()].map((z) => `${z.zone.replace(/^./, (ch) => ch.toUpperCase())}: ${[...z.ex].map(([n, ws]) => `${n} (${weeksText([...ws].sort((a, b) => a - b))})`).join(", ")}.`)
    .join("\n") || "Nessun dolore articolare.";

  // Workouts: done against planned (only the weeks so far), and how long they lasted.
  const lastWeek = today > cycleEnd(c) ? Math.min(weekForDate(c, cycleEnd(c)), c.weeks) : weekForDate(c, today);
  const per = sheetLetters(c).length, done = sessionsOf(d, c.id).filter(sessionHasWork);
  const short = [];
  for (let w = 1; w <= lastWeek; w++) { const n = done.filter((s) => s.week === w).length; if (n < per) short.push(`sett. ${w}: ${n}/${per}`); }
  // One average length per sheet (A, B, C, D), sheets with no timed session left out.
  const avgs = sheetLetters(c).map((l) => {
    const mins = done.filter((s) => s.sheet === l).map(minutes).filter((m) => m > 0);
    return mins.length ? `Scheda ${l} ${durationText(Math.round(mins.reduce((a, b) => a + b, 0) / mins.length))}` : "";
  }).filter(Boolean);
  const sessionsText = [
    `${done.length} allenamenti su ${per * lastWeek} previsti${short.length ? ` (${short.join(", ")})` : ", nessuno saltato"}.`,
    avgs.length ? `Durata media: ${avgs.join(", ")}.` : "",
  ].filter(Boolean).join(" ");

  // Last week of the program?
  const range = fmtRange(c.startDate, cycleEnd(c));
  const where = today > cycleEnd(c) ? `Ciclo ${c.number} concluso (${range}, ${lastWeek} settimane).`
    : `${lastWeek === c.weeks ? "Sì" : "No"}, settimana ${lastWeek} di ${c.weeks} del ciclo ${c.number} (${range}).`;

  return [
    { q: "Progressioni fallite, regressi, esercizi con margine", a: progress },
    { q: "Muscoli affaticati o da spingere", a: muscles },
    { q: "Dolori articolari", a: pain },
    { q: "Numero e durata degli allenamenti", a: sessionsText },
    { q: "Sei all'ultima settimana di programmazione?", a: where },
  ];
}

/* ---------- Chart ranges ---------- */
/**
 * What a chart shows at once: one calendar week, month, quarter or year, or the whole history.
 * `step` is what one point stands for: a day, a week (Monday to Sunday) or a month.
 */
export const RANGES = [
  { k: "W", name: "S", full: "Settimana", step: "D" },
  { k: "M", name: "M", full: "Mese", step: "D" },
  { k: "Q", name: "3M", full: "Trimestre", step: "W" },
  { k: "Y", name: "A", full: "Anno", step: "M" },
  { k: "all", name: "Tutto", full: "Tutto lo storico" },
];
const MONTH_FULL = ["gennaio", "febbraio", "marzo", "aprile", "maggio", "giugno", "luglio", "agosto", "settembre", "ottobre", "novembre", "dicembre"];
const cap = (s) => s.replace(/^./, (c) => c.toUpperCase());
const addMonths = (date, n) => { const d = parseISO(date); d.setDate(1); d.setMonth(d.getMonth() + n); return toISO(d); };
const monthEnd = (date) => addDays(addMonths(date, 1), -1);
const monthYear = (date) => { const d = parseISO(date); return `${MONTHS[d.getMonth()]} ${d.getFullYear()}`; };

/** First day (ISO date) of the day, week (Monday) or month that contains `date`. */
export function bucketStart(date, step) {
  if (step === "D") return date;
  const d = parseISO(date);
  if (step === "W") { d.setDate(d.getDate() - ((d.getDay() + 6) % 7)); return toISO(d); }
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-01`;
}
const bucketEnd = (start, step) => (step === "D" ? start : step === "W" ? addDays(start, 6) : monthEnd(start));
export function bucketLabel(start, step) {
  if (step === "D") return fmtDate(start);
  if (step === "W") return `sett. ${spanText(start, addDays(start, 6), false)}`;
  const d = parseISO(start);
  return `${MONTH_FULL[d.getMonth()]} ${d.getFullYear()}`;
}
/** "2 – 8 nov 2026", "26 ott – 1 nov 2026", "29 dic 2025 – 4 gen 2026". */
function spanText(from, to, year = true) {
  const f = parseISO(from), t = parseISO(to), y = (d) => (year ? ` ${d.getFullYear()}` : "");
  if (f.getFullYear() !== t.getFullYear()) return `${f.getDate()} ${MONTHS[f.getMonth()]}${y(f)} – ${t.getDate()} ${MONTHS[t.getMonth()]}${y(t)}`;
  return `${f.getDate()}${f.getMonth() === t.getMonth() ? "" : ` ${MONTHS[f.getMonth()]}`} – ${t.getDate()} ${MONTHS[t.getMonth()]}${y(t)}`;
}

/** The calendar week, month, quarter or year `offset` periods before the one that contains `date`. */
export function rangeWindow(date, k, offset = 0) {
  if (k === "W") { const from = addDays(bucketStart(date, "W"), -7 * offset), to = addDays(from, 6); return { from, to, title: spanText(from, to) }; }
  if (k === "M") { const from = addMonths(bucketStart(date, "M"), -offset), d = parseISO(from); return { from, to: monthEnd(from), title: `${cap(MONTH_FULL[d.getMonth()])} ${d.getFullYear()}` }; }
  if (k === "Q") {
    const d = parseISO(date), from = addMonths(`${d.getFullYear()}-${pad(Math.floor(d.getMonth() / 3) * 3 + 1)}-01`, -3 * offset), to = addDays(addMonths(from, 3), -1);
    return { from, to, title: `${MONTHS[parseISO(from).getMonth()]} – ${monthYear(to)}` };
  }
  const y = parseISO(date).getFullYear() - offset;
  return { from: `${y}-01-01`, to: `${y}-12-31`, title: String(y) };
}

/** Where the date labels go. `pos` counts days from the start of the window; `edge` ticks sit on a month or year boundary. */
function rangeTicks(from, to, k) {
  // Month and year ticks: the line on the first day, the name in the middle of the month (or year) when it is spelled out.
  const out = [], days = daysBetween(from, to) + 1, at = (date, label, edge = false, mid = null) => out.push({ pos: daysBetween(from, date) + (edge ? 0 : 0.5), label, edge, mid });
  const mondays = (label) => { for (let d = bucketStart(from, "W"); d <= to; d = addDays(d, 7)) if (d >= from) at(d, label(parseISO(d))); };
  const months = (label, every = 1) => { let i = 0; for (let d = bucketStart(from, "M"); d <= to; d = addMonths(d, 1), i++) if (d >= from && i % every === 0) at(d, label(parseISO(d)), true); };
  if (k === "W") for (let i = 0; i < 7; i++) { const d = parseISO(addDays(from, i)); at(addDays(from, i), `${DAYS[d.getDay()]} ${d.getDate()}`); }
  else if (k === "M") mondays((d) => String(d.getDate()));
  else if (k === "Q" || k === "Y") for (let d = from; d <= to; d = addMonths(d, 1)) {
    const m = parseISO(d).getMonth();
    at(d, k === "Q" ? MONTHS[m] : MONTHS[m][0].toUpperCase(), true, (daysBetween(from, d) + daysBetween(from, monthEnd(d)) + 1) / 2);
  }
  else if (days <= 62) mondays((d) => `${d.getDate()} ${MONTHS[d.getMonth()]}`);
  else if (days <= 400) months((d) => (d.getMonth() ? MONTHS[d.getMonth()] : String(d.getFullYear())), days > 240 ? 2 : 1);
  else { const years = parseISO(to).getFullYear() - parseISO(from).getFullYear(), every = Math.ceil(years / 6) || 1; for (let y = parseISO(from).getFullYear() + 1, i = 0; y <= parseISO(to).getFullYear(); y++, i++) if (i % every === 0) at(`${y}-01-01`, String(y), true); }
  return out;
}

/**
 * One window of a dated series (`{ date, v, alt }`), ready to draw on a time axis.
 * `offset` 0 is the window with the newest value (never an empty one); 1 the one before, and so on.
 * Each point is the average of its day, week or month, or its best value with `best` (exercise loads).
 */
export function chartSeries(points, k, offset = 0, { best = false, today = todayISO() } = {}) {
  if (!points.length) return null;
  const dates = points.map((p) => p.date).sort(), oldest = dates[0], latest = dates[dates.length - 1];
  const range = RANGES.find((r) => r.k === k) || RANGES[1];
  let win, step;
  if (range.k === "all") {
    const span = daysBetween(oldest, latest);
    step = span <= 62 ? "D" : span <= 270 ? "W" : "M";
    win = { from: oldest, to: latest, title: oldest === latest ? fmtDate(oldest, { weekday: false, year: true }) : span <= 62 ? spanText(oldest, latest) : `${monthYear(oldest)} – ${monthYear(latest)}` };
  } else { step = range.step; win = rangeWindow(latest, range.k, offset); }
  const groups = new Map();
  for (const p of points) {
    if (p.date < win.from || p.date > win.to) continue;
    const key = bucketStart(p.date, step), g = groups.get(key) || { sum: 0, n: 0, max: -Infinity, alt: 0 };
    g.sum += p.v; g.n++; g.max = Math.max(g.max, p.v); if (p.alt) g.alt++;
    groups.set(key, g);
  }
  const buckets = [...groups].sort((a, b) => (a[0] > b[0] ? 1 : -1)).map(([start, g]) => {
    // The point sits in the middle of its day, week or month (the part inside the window).
    const a = start < win.from ? win.from : start, e = bucketEnd(start, step), b = e > win.to ? win.to : e;
    return { start, pos: (daysBetween(win.from, a) + daysBetween(win.from, b) + 1) / 2, v: best ? g.max : g.sum / g.n, n: g.n, alt: g.alt, label: bucketLabel(start, step) };
  });
  return { ...win, step, days: daysBetween(win.from, win.to) + 1, buckets, ticks: rangeTicks(win.from, win.to, range.k), when: windowAgo(win.from, range.k, today), hasOlder: range.k !== "all" && win.from > oldest, hasNewer: offset > 0 };
}

/** How far back a window is from today, in words: "questa settimana", "mese scorso", "2 trimestri fa". */
const AGO = { W: ["questa settimana", "settimana scorsa", "settimane"], M: ["questo mese", "mese scorso", "mesi"], Q: ["questo trimestre", "trimestre scorso", "trimestri"], Y: ["quest'anno", "anno scorso", "anni"] };
export function windowAgo(from, k, today = todayISO()) {
  if (!AGO[k]) return "";
  const a = parseISO(from), t = parseISO(today), months = (t.getFullYear() - a.getFullYear()) * 12 + t.getMonth() - a.getMonth();
  const n = k === "W" ? Math.round(daysBetween(from, bucketStart(today, "W")) / 7) : k === "M" ? months : k === "Q" ? Math.floor(t.getMonth() / 3) - Math.floor(a.getMonth() / 3) + (t.getFullYear() - a.getFullYear()) * 4 : t.getFullYear() - a.getFullYear();
  if (n < 0) return "";
  return n < 2 ? AGO[k][n] : `${n} ${AGO[k][2]} fa`;
}
export function daysSince(date) { return date ? daysBetween(date, todayISO()) : Infinity; }

/* ---------- Coaching payments ---------- */
const LATE_AFTER_DAYS = 30, SOON_DAYS = 3;
/** Coaching programs, newest first. */
export const plansOf = (d) => live(d.plans || []).sort((a, b) => b.number - a.number);
/** Paid instalments of a program and the next one: due 30 days after the previous payment (or the program start). */
export function statusOf(d, plan) {
  const pays = live(d.payments || []).filter((p) => p.planId === plan.id).sort((a, b) => (a.date > b.date ? 1 : -1));
  const paid = pays.reduce((a, p) => a + (p.amount || 0), 0);
  const ref = pays.length ? pays[pays.length - 1].date : plan.startDate;
  const left = Math.max(0, plan.count - pays.length);
  const dueBy = addDays(ref, LATE_AFTER_DAYS);
  return { plan, pays, paid, left, next: pays.length + 1, dueBy, due: left ? deadline(dueBy, SOON_DAYS) : { state: "ok" } };
}
/** Status of the current (newest) program, or null. */
export function planStatus(d) {
  const plan = plansOf(d)[0];
  return plan ? statusOf(d, plan) : null;
}

/* ---------- Deadlines (reminders) ---------- */
/** Days left until `due` (negative once overdue) and state: "ok", "soon" within `window` days, "over" after; no date counts as overdue. */
export function deadline(due, window) {
  if (!due) return { left: null, state: "over" };
  const left = daysBetween(todayISO(), due);
  return { left, state: left < 0 ? "over" : left <= window ? "soon" : "ok" };
}
/** "scade tra 3 gg", "scade domani", "scade oggi", "scaduto da 2 gg"; `ending` agrees the words with the subject (o, a, e = plural). */
export function dueText({ left }, ending = "o", long = false) {
  const days = (n) => (long ? `${n} ${n === 1 ? "giorno" : "giorni"}` : `${n} gg`);
  if (left == null) return `mai registrat${ending}`;
  const verb = ending === "e" ? "scadono" : "scade";
  if (left > 1) return `${verb} tra ${days(left)}`;
  if (left === 1) return `${verb} domani`;
  if (left === 0) return `${verb} oggi`;
  return `scadut${ending} da ${days(-left)}`;
}
