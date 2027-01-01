// Càlculs: venciments, previsió i mitjanes. Sense pantalla ni xarxa, per poder-ho provar sol.

export const iso = (d) =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
export const parse = (s) => { const [y, m, d] = s.slice(0, 10).split("-").map(Number); return new Date(y, m - 1, d); };
export const addDays = (s, n) => { const d = parse(s); d.setDate(d.getDate() + n); return iso(d); };
export const daysBetween = (a, b) => Math.round((parse(b) - parse(a)) / 864e5);
export const today = () => iso(new Date());
// Suma mesos. Si el dia no existeix (31 de febrer), agafa l'últim del mes.
export const addMonths = (s, n) => {
  const [y, m, d] = s.split("-").map(Number), last = new Date(y, m + n, 0).getDate();
  return iso(new Date(y, m - 1 + n, Math.min(d, last)));
};
export const cents = (n) => Math.round(n * 100) / 100;
export const total = (rows, kind) => cents(rows.filter((r) => r.kind === kind).reduce((t, r) => t + Number(r.amount), 0));

// Accepta «1.234,56», «1234.56», «415» i «€ 60». Torna null si no és un import.
export function parseAmount(text) {
  let s = String(text ?? "").replace(/[€\s]/g, "");
  if (s.includes(",")) s = s.replace(/\.(?=\d{3}(\D|$))/g, "").replace(",", ".");
  else if (/^\d{1,3}(\.\d{3})+$/.test(s)) s = s.replaceAll(".", "");
  return /^\d+(\.\d{1,2})?$/.test(s) ? Number(s) : null;
}

// Concepte: { id, concept, kind, amount, months (0 = puntual), first_due, until, remind_days }.
// Moviment: un venciment ja resolt { item_id, due, ... }.
const key = (id, due) => `${id}|${due}`;
export const settledKeys = (entries) => new Set(entries.filter((e) => e.item_id).map((e) => key(e.item_id, e.due)));

function* dues(item) {
  // 1200 repeticions: 100 anys d'un pagament mensual.
  for (let k = 0; k < 1200; k++) {
    const due = addMonths(item.first_due, k * item.months);
    if (item.until && due > item.until) return;
    yield due;
    if (!item.months) return;
  }
}
export const isDue = (item, due) => { for (const d of dues(item)) if (d >= due) return d === due; return false; };
export function nextDue(item, settled) {
  for (const due of dues(item)) if (!settled.has(key(item.id, due))) return due;
  return null;
}
// Tot el que queda per fer fins a la data «to», inclòs el que està endarrerit.
export function pending(items, entries, to) {
  const settled = settledKeys(entries), out = [];
  for (const item of items) for (const due of dues(item)) {
    if (due > to) break;
    if (!settled.has(key(item.id, due))) out.push({ item, due, kind: item.kind, amount: Number(item.amount), concept: item.concept });
  }
  return out.sort((a, b) => a.due.localeCompare(b.due) || a.concept.localeCompare(b.concept, "ca"));
}

// Notificació al mòbil: 4 setmanes abans, un sol cop per venciment. Els mensuals no en tenen.
export const NOTICE_DAYS = 28;
export function phoneNotices(items, entries, sent, now) {
  const before = settledKeys(sent);
  return pending(items.filter((i) => i.notify && i.months !== 1), entries, addDays(now, NOTICE_DAYS))
    .filter((o) => o.due >= now && !before.has(key(o.item.id, o.due)))
    .map((o) => ({ ...o, left: daysBetween(now, o.due) }));
}

// due: ja ha arribat el venciment i no està fet (és l'avís de l'app).
// open: la resta del mes, oberta des del dia 1.
// ahead: mesos següents, només el que no és mensual i ja és dins del marge d'avís.
const margin = (i) => Math.max(i.remind_days ?? 0, i.notify ? NOTICE_DAYS : 0);
export function agenda(items, entries, now) {
  const end = addDays(addMonths(`${now.slice(0, 7)}-01`, 1), -1);
  const far = addDays(now, Math.max(0, ...items.map(margin)));
  const g = { due: [], open: [], ahead: [] };
  for (const o of pending(items, entries, far > end ? far : end)) {
    if (o.due <= now) g.due.push(o);
    else if (o.due <= end) g.open.push(o);
    else if (o.item.months !== 1 && daysBetween(now, o.due) <= margin(o.item)) g.ahead.push(o);
  }
  return g;
}

// n mesos a partir de l'actual. El que està endarrerit compta al mes actual, perquè encara s'ha de pagar.
export function forecast(items, entries, now, n = 12) {
  const first = `${now.slice(0, 7)}-01`;
  const months = Array.from({ length: n }, (_, i) => ({ month: addMonths(first, i).slice(0, 7), rows: [] }));
  const at = new Map(months.map((m) => [m.month, m]));
  for (const o of pending(items, entries, addDays(addMonths(first, n), -1))) (at.get(o.due.slice(0, 7)) ?? months[0]).rows.push(o);
  return months.map((m) => ({ ...m, pay: total(m.rows, "payment"), inc: total(m.rows, "income") }));
}

// Mitjana mensual dels fixos actius. «aside» = què cal guardar cada mes per als que no són mensuals.
export function averages(items, entries) {
  const settled = settledKeys(entries), live = items.filter((i) => i.months && nextDue(i, settled));
  const sum = (f) => cents(live.filter(f).reduce((t, i) => t + Number(i.amount) / i.months, 0));
  return { pay: sum((i) => i.kind === "payment"), inc: sum((i) => i.kind === "income"), aside: sum((i) => i.kind === "payment" && i.months > 1) };
}
