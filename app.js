import { AuthError, Demo, Remote } from "./data.js";
import { addMonths, agenda, averages, daysBetween, forecast, isDue, nextDue, parse, parseAmount, settledKeys, today, total } from "./logic.js";

const cfg = window.PAGAMENTS_CONFIG || {};
const store = cfg.supabaseUrl && cfg.supabaseKey ? new Remote(cfg.supabaseUrl, cfg.supabaseKey) : new Demo();
const $ = (s) => document.querySelector(s);
const app = $("#app"), tabs = $("#tabs"), add = $("#add"), dlg = $("#dlg");
const EVERY = { 1: "Mensual", 2: "Cada 2 mesos", 3: "Trimestral", 6: "Semestral", 12: "Anual", 0: "Puntual" };
const KINDS = { all: "Tot", payment: "Pagaments", income: "Cobraments" };

const EMPTY = { items: [], entries: [] };
let db = EMPTY, tab = "ara", filter = "all", picked = 0, shown = 6;

// ---------------------------------------------------------------- Format
const esc = (v) => String(v ?? "").replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const EUR = new Intl.NumberFormat("ca-ES", { style: "currency", currency: "EUR", useGrouping: "always" });
const eur = (n) => EUR.format(n);
const signed = (r) => `${r.kind === "income" ? "+" : "−"}${eur(r.amount)}`;
const date = (s, o) => parse(s).toLocaleDateString("ca-ES", o);
const day = (s) => date(s, s.slice(0, 4) === today().slice(0, 4) ? { day: "numeric", month: "short" } : { day: "numeric", month: "numeric", year: "numeric" });
const month = (m) => date(`${m}-01`, { month: "long", year: "numeric" });
const when = (s) => {
  const n = daysBetween(today(), s);
  return `${day(s)} · ${n === 0 ? "avui" : n === 1 ? "demà" : n === -1 ? "ahir" : n < 0 ? `fa ${-n} dies` : `d'aquí a ${n} dies`}`;
};
const ofKind = (r) => filter === "all" || r.kind === filter;
const TICK = `<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M8 12l3 3 5-6"/></svg>`;

// ---------------------------------------------------------------- Peces
const tiles = (pay, inc, a, b) => `<dl class="tiles"><div><dt><i class="k"></i>${a}</dt><dd>${eur(pay)}</dd></div><div><dt><i class="k income"></i>${b}</dt><dd>${eur(inc)}</dd></div></dl>`;
const seg = () => `<div class="seg" role="group" aria-label="Què es mostra">${Object.entries(KINDS).map(([k, t]) => `<button data-do="filter" data-k="${k}" aria-pressed="${k === filter}">${t}</button>`).join("")}</div>`;
const occurrence = (o, note = when(o.due)) => `<li class="${o.kind}"><button class="it" data-do="edit" data-id="${esc(o.item.id)}"><span><strong>${esc(o.concept)}</strong><small>${note}</small></span><b>${signed(o)}</b></button><button class="tick" data-do="done" data-id="${esc(o.item.id)}" data-due="${o.due}" aria-label="Marcar com a fet: ${esc(o.concept)}, ${day(o.due)}">${TICK}</button></li>`;
const group = (title, rows, cls = "") => (rows.length ? `<section class="list ${cls}"><div class="head"><h2>${title}</h2><span>${rows.length}</span></div><ul>${rows.map((o) => occurrence(o)).join("")}</ul></section>` : "");

// ---------------------------------------------------------------- Pantalles
const screens = {
  ara() {
    const now = forecast(db.items, db.entries, today(), 1)[0], g = agenda(db.items, db.entries, today());
    const lists = group("Ja toca", g.due.filter(ofKind), "late") + group("Obert aquest mes", g.open.filter(ofKind)) + group("Més endavant", g.ahead.filter(ofKind));
    return `<h1>Ara</h1>${demoNote()}${notice(g.due)}
      <section>${tiles(now.pay, now.inc, "Queda per pagar", "Queda per cobrar")}<small>Aquest mes${now.rows.some((o) => o.due < `${today().slice(0, 7)}-01`) ? ", comptant el que ve d'abans" : ""}.</small></section>
      ${db.items.length ? seg() : ""}
      ${lists || `<section><p class="empty">${db.items.length ? "Aquest mes ja ho tens tot fet." : "Encara no hi ha res. Toca + per afegir el primer pagament o cobrament."}</p></section>`}`;
  },
  previsio() {
    const f = forecast(db.items, db.entries, today()), m = f[picked], sum = (k) => f.reduce((t, x) => t + x[k], 0);
    return `<h1>Previsió</h1>${demoNote()}
      <section><h2>Els propers 12 mesos</h2>${tiles(sum("pay"), sum("inc"), "Pagaments", "Cobraments")}
        ${chart(f)}
        <details><summary>Veure-ho en taula</summary><table><thead><tr><th>Mes</th><th>Pagaments</th><th>Cobraments</th></tr></thead><tbody>${f.map((x) => `<tr><td>${month(x.month)}</td><td>${eur(x.pay)}</td><td>${eur(x.inc)}</td></tr>`).join("")}</tbody></table></details></section>
      <section class="list" id="month" aria-live="polite">${monthDetail(m)}</section>`;
  },
  conceptes() {
    const settled = settledKeys(db.entries), a = averages(db.items, db.entries);
    const rows = db.items.filter(ofKind).map((i) => ({ ...i, next: nextDue(i, settled) })).sort((x, y) => (x.next ?? "").localeCompare(y.next ?? "") || x.concept.localeCompare(y.concept, "ca"));
    const line = (i) => `<li class="${i.kind} ${i.next ? "" : "off"}"><button class="it" data-do="edit" data-id="${esc(i.id)}"><span><strong>${esc(i.concept)}</strong><small>${i.next ? `Pròxim: ${day(i.next)}${i.until && i.months ? ` · fins al ${day(i.until)}` : ""}${i.notify ? " · avís al mòbil" : ""}` : "Acabat"}</small></span><b>${signed(i)}</b></button></li>`;
    const block = (title, list) => (list.length ? `<section class="list"><div class="head"><h2>${title}</h2><span>${list.length}</span></div><ul>${list.map(line).join("")}</ul></section>` : "");
    return `<h1>Conceptes</h1>${demoNote()}
      <section><h2>Els fixos, de mitjana cada mes</h2>${tiles(a.pay, a.inc, "Pagaments", "Cobraments")}
        ${a.aside ? `<p>Guarda uns <b>${eur(a.aside)}</b> cada mes i tindràs coberts els pagaments que no són mensuals.</p>` : ""}</section>
      ${seg()}
      ${[1, 2, 3, 6, 12, 0].map((n) => block(n ? EVERY[n] : "Puntuals", rows.filter((i) => i.months === n && i.next))).join("") || `<section><p class="empty">Cap concepte actiu.</p></section>`}
      ${block("Acabats", rows.filter((i) => !i.next))}
      ${pushBox()}
      <p class="foot"><button data-do="backup">Baixar una còpia de les dades</button>${store.demo ? "" : `<br><button data-do="logout">Sortir</button>`}</p>`;
  },
  fets() {
    const by = new Map();
    for (const e of db.entries.filter(ofKind).sort((a, b) => b.done_on.localeCompare(a.done_on) || b.due.localeCompare(a.due))) {
      const m = e.done_on.slice(0, 7);
      by.set(m, [...(by.get(m) ?? []), e]);
    }
    const line = (e) => `<li class="${e.kind} ${e.skipped ? "off" : ""}"><button class="it" data-do="undo" data-id="${esc(e.id)}"><span><strong>${esc(e.concept)}</strong><small>${e.skipped ? `No tocava · venciment ${day(e.due)}` : `${day(e.done_on)}${e.due === e.done_on ? "" : ` · venciment ${day(e.due)}`}`}</small></span><b>${e.skipped ? "—" : signed(e)}</b></button></li>`;
    const months = [...by];
    return `<h1>Fets</h1>${demoNote()}${seg()}
      ${months.slice(0, shown).map(([m, list]) => {
        const real = list.filter((e) => !e.skipped);
        return `<section class="list"><h2 class="cap">${month(m)}</h2><small class="head">${[["payment", "Pagat"], ["income", "Cobrat"]].filter(([k]) => filter === "all" || k === filter).map(([k, t]) => `${t}: ${eur(total(real, k))}`).join(" · ")}</small><ul>${list.map(line).join("")}</ul></section>`;
      }).join("") || `<section><p class="empty">Aquí sortirà tot el que marquis com a fet.</p></section>`}
      ${months.length > shown ? `<button class="wide" data-do="older">Mostrar mesos anteriors</button>` : ""}`;
  },
};
// Avís del que ja hauria d'estar fet.
function notice(list) {
  if (!list.length) return "";
  const n = (k) => list.filter((o) => o.kind === k).length, pay = n("payment"), inc = n("income");
  const text = [pay && `${pay} ${pay === 1 ? "pagament" : "pagaments"}`, inc && `${inc} ${inc === 1 ? "cobrament" : "cobraments"}`].filter(Boolean).join(" i ");
  return `<p class="notice" role="status"><b>Avís:</b> tens ${text} sense marcar com a ${inc ? "fet" : "pagat"}.</p>`;
}
const demoNote = () => (store.demo ? `<p class="demo">Dades d'exemple. Els canvis només es desen en aquest navegador.</p>` : "");

function monthDetail(m) {
  const now = today(), late = picked ? 0 : m.rows.filter((o) => o.due < now).length, net = m.inc - m.pay;
  return `<h2 class="cap">${month(m.month)}</h2>
    <p class="muted">${picked ? "" : "El que queda. "}Pagaments ${eur(m.pay)} · Cobraments ${eur(m.inc)} · Diferència ${net < 0 ? "−" : "+"}${eur(Math.abs(net))}${late ? `. Inclou ${late} ${late === 1 ? "endarrerit" : "endarrerits"}` : ""}.</p>
    ${m.rows.length ? `<ul>${m.rows.map((o) => occurrence(o, o.due < now ? when(o.due) : day(o.due))).join("")}</ul>` : ""}`;
}

// Dues barres per mes, del mateix eix. Tocar un mes n'ensenya el detall a sota.
function chart(f) {
  const W = 340, H = 190, top = 10, base = 164, left = 34, slot = (W - left) / f.length, w = 9;
  const max = Math.max(1, ...f.flatMap((m) => [m.pay, m.inc]));
  const mag = 10 ** Math.floor(Math.log10(max / 2)), step = Math.max(1, [1, 2, 2.5, 5, 10].map((k) => k * mag).find((s) => s * 2 >= max));
  const y = (v) => base - (v / (step * 2)) * (base - top);
  const bar = (x, v, cls) => {
    const h = base - y(v), r = Math.min(3, h);
    return v ? `<path class="${cls}" d="M${x} ${base}v${-(h - r)}q0 ${-r} ${r} ${-r}h${w - 2 * r}q${r} 0 ${r} ${r}v${h - r}z"/>` : "";
  };
  return `<svg class="chart" viewBox="0 0 ${W} ${H}" role="group" aria-label="Pagaments i cobraments per mes">
    ${[0, 1, 2].map((k) => `<line class="${k ? "" : "zero"}" x1="${left}" x2="${W}" y1="${y(k * step)}" y2="${y(k * step)}"/><text class="y" x="0" y="${y(k * step) + 4}">${(k * step).toLocaleString("ca-ES")}</text>`).join("")}
    ${f.map((m, i) => {
      const x = left + i * slot, mid = x + slot / 2;
      return `<g class="hit ${i === picked ? "on" : ""}" data-do="pick" data-i="${i}" tabindex="0" role="button" aria-pressed="${i === picked}" aria-label="${month(m.month)}: pagaments ${eur(m.pay)}, cobraments ${eur(m.inc)}"><title>${month(m.month)}: −${eur(m.pay)} / +${eur(m.inc)}</title><rect x="${x}" y="0" width="${slot}" height="${H}" rx="5"/>${bar(mid - w - 1, m.pay, "pay")}${bar(mid + 1, m.inc, "inc")}<text x="${mid}" y="${H - 9}">${date(`${m.month}-01`, { month: "narrow" }).toUpperCase()}</text></g>`;
    }).join("")}</svg>`;
}

function render() {
  const inside = store.loggedIn;
  tabs.hidden = add.hidden = !inside;
  tabs.querySelectorAll("button").forEach((b) => (b.dataset.tab === tab ? b.setAttribute("aria-current", "page") : b.removeAttribute("aria-current")));
  const n = inside ? agenda(db.items, db.entries, today()).due.length : 0, badge = tabs.querySelector(".badge");
  badge.hidden = !n;
  badge.innerHTML = `${n}<span class="sr"> pendents</span>`;
  app.innerHTML = inside ? screens[tab]()
    : `<form id="login"><h1>Pagaments</h1>
        <label>Correu<input name="email" type="email" autocomplete="username" required></label>
        <label>Contrasenya<input name="password" type="password" autocomplete="current-password" required></label>
        <p class="error" role="alert"></p><button class="main wide">Entrar</button></form>`;
}

// ---------------------------------------------------------------- Avisos al mòbil
// on: aquest mòbil té els avisos activats. Només es desa aquí; qui els envia és Supabase.
const PUSH = "pagaments.push";
const push = { busy: false, note: "" };
function pushBox() {
  if (store.demo) return "";
  const can = "serviceWorker" in navigator && "PushManager" in window && "Notification" in window;
  const on = can && Notification.permission === "granted" && localStorage.getItem(PUSH);
  const body = !can ? `<p>Per activar-los, obre l'app des de la icona de la pantalla d'inici, no des de Safari.</p>`
    : Notification.permission === "denied" ? `<p>Estan bloquejats. Activa'ls a Configuració → Notificacions → Pagaments.</p>`
    : on ? `<p>Activats en aquest mòbil.</p><div class="actions"><button data-do="push-on" ${push.busy ? "disabled" : ""}>Enviar una prova</button><button data-do="push-off" ${push.busy ? "disabled" : ""}>Desactivar</button></div>`
    : `<button class="main wide" data-do="push-on" ${push.busy ? "disabled" : ""}>Activar avisos</button>`;
  return `<section id="push"><h2>Avisos al mòbil</h2><p class="muted">Un avís 4 setmanes abans dels conceptes marcats, com els seguros.</p>${body}<p role="status">${esc(push.note)}</p></section>`;
}
function paintPush(busy, note = "") {
  Object.assign(push, { busy, note });
  const el = $("#push");
  if (el) el.outerHTML = pushBox();
}
async function pushOn() {
  // El permís s'ha de demanar de seguida després del toc: si no, l'iPhone no el mostra.
  const permission = await Notification.requestPermission();
  if (permission !== "granted") return paintPush(false, permission === "denied" ? "" : "No s'han activat.");
  paintPush(true, "Activant…");
  try {
    const { key } = await store.push({ action: "key" });
    const reg = await navigator.serviceWorker.ready;
    const raw = Uint8Array.from(atob(key.replaceAll("-", "+").replaceAll("_", "/")), (c) => c.charCodeAt(0));
    const sub = await reg.pushManager.getSubscription() ?? await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: raw });
    const { sent } = await store.push({ action: "subscribe", sub: sub.toJSON() });
    if (!sent) {
      // Subscripció caducada: es llença perquè el proper intent en creï una de nova.
      await sub.unsubscribe();
      throw new Error("L'avís de prova no ha arribat. Torna-ho a provar.");
    }
    localStorage.setItem(PUSH, "1");
    paintPush(false, "T'hauria d'arribar un avís de prova ara mateix.");
  } catch (e) {
    if (e instanceof AuthError) return fail(e);
    paintPush(false, e instanceof TypeError ? "No s'ha pogut connectar. Torna-ho a provar." : e.message);
  }
}
async function pushOff() {
  paintPush(true);
  try {
    const sub = await (await navigator.serviceWorker.ready).pushManager.getSubscription();
    if (sub) { await store.push({ action: "unsubscribe", endpoint: sub.endpoint }); await sub.unsubscribe(); }
    localStorage.removeItem(PUSH);
    paintPush(false, "Desactivats.");
  } catch (e) {
    if (e instanceof AuthError) return fail(e);
    paintPush(false, "No s'han pogut desactivar. Torna-ho a provar.");
  }
}

// ---------------------------------------------------------------- Formularis
const field = (label, name, v, attrs = "") => `<label>${label}<input name="${name}" value="${esc(v)}" ${attrs}></label>`;
const select = (label, name, opts, v) => `<label>${label}<select name="${name}">${opts.map(([k, t]) => `<option value="${k}" ${String(k) === String(v) ? "selected" : ""}>${t}</option>`).join("")}</select></label>`;
const money = (v) => field("Import (€)", "amount", v == null ? "" : Number(v).toLocaleString("ca-ES", { minimumFractionDigits: 2, useGrouping: false }), `inputmode="decimal" autocomplete="off" required`);
const amountOf = (v) => {
  const n = parseAmount(v.amount);
  if (n == null) throw new Error("L'import no és correcte. Exemple: 415 o 79,62.");
  return n;
};

// extra: altres botons { text, run, msg, sure }. Els que porten «sure» demanen un segon toc.
function openForm(title, body, { ok = "Desar", run, msg = "Desat", extra = [] }) {
  dlg.innerHTML = `<form method="dialog"><h2 id="dlg-title" tabindex="-1">${title}</h2>${body}<p class="error" role="alert"></p>
    <div class="actions">${run ? `<button class="main">${ok}</button>` : ""}${extra.map((x, i) => `<button type="button" class="${x.sure ? "danger" : ""}" data-x="${i}">${x.text}</button>`).join("")}<button type="button" data-x="close">Cancel·lar</button></div></form>`;
  const form = dlg.firstElementChild, error = form.querySelector(".error");
  const act = async (fn, text) => {
    const buttons = form.querySelectorAll("button");
    buttons.forEach((b) => (b.disabled = true));
    error.textContent = "";
    try {
      await fn();
      dlg.close();
      toast(text);
      await reload();
    } catch (e) {
      if (!dlg.open || e instanceof AuthError) { dlg.close(); return fail(e); }
      error.textContent = e instanceof TypeError ? "No s'ha pogut connectar. Torna-ho a provar." : e.message;
      buttons.forEach((b) => (b.disabled = false));
    }
  };
  form.onsubmit = (e) => {
    e.preventDefault();
    if (!run) return;
    const v = Object.fromEntries([...new FormData(form)].map(([k, x]) => [k, x.trim() || null]));
    act(async () => run(v), msg);
  };
  form.querySelector("[data-x=close]").onclick = () => dlg.close();
  extra.forEach((x, i) => {
    const b = form.querySelector(`[data-x="${i}"]`);
    b.onclick = () => {
      if (x.sure && !b.dataset.sure) { b.dataset.sure = "1"; b.textContent = x.sure; return; }
      act(x.run, x.msg);
    };
  });
  dlg.showModal();
  dlg.scrollTop = 0;
  dlg.querySelector("#dlg-title").focus({ preventScroll: true });
}

function itemForm(i) {
  const settled = settledKeys(db.entries), next = i.id ? nextDue(i, settled) ?? i.first_due : i.first_due;
  openForm(i.id ? "Editar concepte" : "Nou concepte",
    field("Concepte", "concept", i.concept, `required maxlength="120" autocomplete="off"`) +
    `<fieldset class="radio" aria-label="Tipus">${["payment", "income"].map((k) => `<label><input type="radio" name="kind" value="${k}" ${k === i.kind ? "checked" : ""}><span>${k === "payment" ? "Pagament" : "Cobrament"}</span></label>`).join("")}</fieldset>
    <div class="two">${money(i.amount)}${select("Cada quant", "months", [1, 2, 3, 6, 12, 0].map((n) => [n, EVERY[n]]), i.months)}</div>
    <div class="two">${field("Pròxim venciment", "due", next, `type="date" required`)}<div id="until">${field("Fins quan (opcional)", "until", i.until, `type="date"`)}</div></div>` +
    `<div id="remind">${select("Ensenya-ho a «Ara»", "remind_days", [[0, "El mes que toca"], [3, "3 dies abans"], [7, "1 setmana abans"], [15, "15 dies abans"], [30, "1 mes abans"], [60, "2 mesos abans"]], i.remind_days)}
      <label class="check"><input type="checkbox" name="notify" value="1" ${i.notify ? "checked" : ""}>Avisa'm al mòbil 4 setmanes abans</label></div>` +
    `<label>Comentaris<textarea name="notes" rows="2">${esc(i.notes)}</textarea></label>`,
    {
      run: (v) => {
        const months = Number(v.months), until = months ? v.until : null;
        // La data d'origen només canvia si es toca: així no reapareixen venciments ja fets.
        const moved = !i.id || v.due !== next || months !== i.months;
        if (moved && i.id && settled.has(`${i.id}|${v.due}`)) throw new Error("El venciment d'aquesta data ja està fet. Posa la data del pròxim.");
        if (until && until < v.due) throw new Error("«Fins quan» ha de ser posterior al pròxim venciment.");
        return store.save("items", {
          ...(i.id && { id: i.id }), concept: v.concept, kind: v.kind, amount: amountOf(v), months, until,
          ...(moved && { first_due: v.due }), remind_days: Number(v.remind_days), notify: months !== 1 && !!v.notify, notes: v.notes,
        });
      },
      extra: i.id ? [{ text: "Esborrar", sure: "Segur? Toca per esborrar", msg: "Esborrat", run: () => store.remove("items", i.id) }] : [],
    });
  const months = dlg.querySelector("[name=months]"), paint = () => {
    dlg.querySelector("#until").hidden = months.value === "0";
    dlg.querySelector("#remind").hidden = months.value === "1";  // Els mensuals s'obren el dia 1.
  };
  months.onchange = paint;
  paint();
}

function doneForm(i, due) {
  const pay = i.kind === "payment";
  const entry = (o) => store.save("entries", { item_id: i.id, due, concept: i.concept, kind: i.kind, skipped: false, ...o });
  openForm(esc(i.concept),
    `<p class="muted">Venciment: ${day(due)}</p><div class="two">${money(i.amount)}${field(pay ? "Pagat el dia" : "Cobrat el dia", "done_on", today(), `type="date" required`)}</div>
    ${i.months ? `<label class="check"><input type="checkbox" name="keep" value="1">Fes servir aquest import a partir d'ara</label>` : ""}`,
    {
      ok: pay ? "Pagat" : "Cobrat", msg: pay ? "Marcat com a pagat" : "Marcat com a cobrat",
      run: async (v) => {
        const amount = amountOf(v);
        // Primer l'import: si falla la segona petició, es pot repetir sense duplicar res.
        if (v.keep) await store.save("items", { id: i.id, amount });
        await entry({ amount, done_on: v.done_on });
      },
      extra: [{ text: "Aquest cop no toca", msg: "Saltat", run: () => entry({ amount: 0, done_on: today(), skipped: true }) }],
    });
}

function undoForm(e) {
  const i = db.items.find((x) => x.id === e.item_id), back = i && isDue(i, e.due);
  openForm(esc(e.concept),
    `<p>${e.skipped ? "No tocava" : `${signed(e)} · ${day(e.done_on)}`}. Venciment: ${day(e.due)}.</p>
    <p class="muted">${back ? "Si ho desfàs, tornarà a sortir com a pendent." : i ? "Si ho treus, no tornarà a sortir com a pendent, perquè les dates del concepte han canviat." : "El concepte ja no existeix. Si ho treus, desapareix de l'històric."}</p>`,
    { extra: [{ text: back ? "Desfer" : "Treure de l'històric", sure: back ? "Segur? Toca per desfer" : "Segur? Toca per treure-ho", msg: back ? "Torna a estar pendent" : "Tret", run: () => store.remove("entries", e.id) }] });
}

// ---------------------------------------------------------------- Accions
// Venciment habitual: el dia 7.
const nextSeventh = () => { const d = `${today().slice(0, 7)}-07`; return d >= today() ? d : addMonths(d, 1); };
const itemOf = (d) => db.items.find((i) => i.id === d.id);
const actions = {
  filter: (d) => { filter = d.k; render(); app.querySelector(`[data-k="${d.k}"]`).focus({ preventScroll: true }); },
  new: () => itemForm({ kind: filter === "income" ? "income" : "payment", months: 1, first_due: nextSeventh(), remind_days: 30 }),
  edit: (d) => itemForm(itemOf(d)),
  done: (d) => doneForm(itemOf(d), d.due),
  undo: (d) => undoForm(db.entries.find((e) => e.id === d.id)),
  pick: (d) => {
    picked = Number(d.i);
    app.querySelectorAll(".hit").forEach((g, i) => { g.classList.toggle("on", i === picked); g.setAttribute("aria-pressed", i === picked); });
    $("#month").innerHTML = monthDetail(forecast(db.items, db.entries, today())[picked]);
  },
  older: () => { shown += 12; render(); },
  backup: () => {
    const file = new File([JSON.stringify({ date: today(), ...db }, null, 2)], `pagaments-${today()}.json`, { type: "application/json" });
    const a = Object.assign(document.createElement("a"), { href: URL.createObjectURL(file), download: file.name });
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 60000);
  },
  "push-on": pushOn,
  "push-off": pushOff,
  logout: () => { store.logout(); db = EMPTY; tab = "ara"; render(); },
  retry: () => start(),
};
const onAction = (e) => {
  const el = e.target.closest("[data-do]");
  if (el) actions[el.dataset.do](el.dataset);
};
app.addEventListener("click", onAction);
add.addEventListener("click", onAction);
app.addEventListener("keydown", (e) => {
  if (e.target.closest(".hit") && (e.key === "Enter" || e.key === " ")) { e.preventDefault(); onAction(e); }
});
app.addEventListener("submit", async (e) => {
  e.preventDefault();
  const f = e.target, b = f.querySelector("button");
  b.disabled = true;
  try { await store.login(f.email.value.trim(), f.password.value); } catch (err) {
    f.querySelector(".error").textContent = err instanceof TypeError ? "No s'ha pogut connectar." : err.message;
    b.disabled = false;
    return;
  }
  start();
});
tabs.addEventListener("click", (e) => {
  const b = e.target.closest("[data-tab]");
  if (!b) return;
  tab = b.dataset.tab;
  picked = 0;
  render();
  scrollTo(0, 0);
  app.focus({ preventScroll: true });
});

let toastTimer;
function toast(msg) {
  $("#toast").textContent = msg;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => ($("#toast").textContent = ""), 2500);
}
function fail(e) {
  if (e instanceof AuthError) { db = EMPTY; render(); app.querySelector(".error").textContent = e.message; return; }
  app.innerHTML = `<section><h1>No s'han pogut carregar les dades</h1><p class="muted">${esc(navigator.onLine ? e.message : "No hi ha connexió a internet.")}</p><button class="main" data-do="retry">Tornar-ho a provar</button></section>`;
}
async function reload() { db = await store.load(); render(); }
async function start() {
  if (!store.loggedIn) return render();
  try { await reload(); } catch (e) { fail(e); }
}

// En tornar a obrir l'app, actualitza les dates i el que hagi canviat des d'un altre lloc.
let hiddenAt = 0;
document.addEventListener("visibilitychange", () => {
  if (document.hidden) hiddenAt = Date.now();
  else if (Date.now() - hiddenAt > 60000 && !dlg.open) start();
});
if ("serviceWorker" in navigator && location.protocol === "https:") navigator.serviceWorker.register("sw.js");
start();
