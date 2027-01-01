import { AuthError, Demo, Remote } from "./data.js";
import { addMonths, agenda, averages, daysBetween, forecast, isDue, nextDue, parse, parseAmount, settledKeys, today, total } from "./logic.js";

const cfg = window.PAGAMENTS_CONFIG || {};
const store = cfg.supabaseUrl && cfg.supabaseKey ? new Remote(cfg.supabaseUrl, cfg.supabaseKey) : new Demo();
const $ = (s) => document.querySelector(s);
const app = $("#app"), tabs = $("#tabs"), add = $("#add"), dlg = $("#dlg");
const EVERY = { 1: "Mensual", 2: "Cada 2 mesos", 3: "Trimestral", 6: "Semestral", 12: "Anual", 0: "Puntual" };
const KINDS = { all: "Tot", payment: "Pagaments", income: "Cobraments" };

const EMPTY = { items: [], entries: [] };
let db = EMPTY, tab = "ara", filter = "all", picked = null, shown = 6;

// ---------------------------------------------------------------- Format
const esc = (v) => String(v ?? "").replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const EUR = new Intl.NumberFormat("ca-ES", { style: "currency", currency: "EUR", useGrouping: "always" });
const eur = (n) => EUR.format(n);
const signed = (r) => `${r.kind === "income" ? "+" : "−"}${eur(r.amount)}`;
const date = (s, o) => parse(s).toLocaleDateString("ca-ES", o);
const day = (s) => date(s, s.slice(0, 4) === today().slice(0, 4) ? { day: "numeric", month: "short" } : { day: "numeric", month: "numeric", year: "numeric" });
const month = (m) => date(`${m}-01`, { month: "long", year: "numeric" });
const long = (s) => date(s, { day: "numeric", month: "long", ...(s.slice(0, 4) !== today().slice(0, 4) && { year: "numeric" }) });
// El dia ja surt al quadret: la data sencera només cal si és d'un altre mes.
const when = (s) => {
  const n = daysBetween(today(), s), far = s.slice(0, 7) !== today().slice(0, 7);
  return `${far ? `${day(s)} · ` : ""}${n === 0 ? "avui" : n === 1 ? "demà" : n === -1 ? "ahir" : n < 0 ? `fa ${-n} dies` : `d'aquí a ${n} dies`}`;
};
// «gener» si és d'aquest any; si no, «desembre del 2026».
const monthName = (m) => (m.slice(0, 4) === today().slice(0, 4) ? date(`${m}-01`, { month: "long" }) : month(m));
const ofKind = (r) => filter === "all" || r.kind === filter;
const TICK = `<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="9"/></svg>`;
const BELL = `<svg class="bell" viewBox="0 0 24 24" aria-hidden="true"><path d="M6 16v-5a6 6 0 0 1 12 0v5l2 2H4zM10 21h4"/></svg><span class="sr">, avís al mòbil</span>`;

// ---------------------------------------------------------------- Peces
const tiles = (pay, inc, a, b) => `<dl class="tiles"><div><dt><i class="k"></i>${a}</dt><dd>${eur(pay)}</dd></div><div><dt><i class="k income"></i>${b}</dt><dd>${eur(inc)}</dd></div></dl>`;
const seg = () => `<div class="seg" role="group" aria-label="Què es mostra">${Object.entries(KINDS).map(([k, t]) => `<button data-do="filter" data-k="${k}" aria-pressed="${k === filter}">${t}</button>`).join("")}</div>`;
const head = (title, side = "") => `<div class="head"><h2 class="cap">${title}</h2><span>${side}</span></div>`;
const list = (title, rows, side) => (rows.length ? `<section class="list">${head(title, side)}<ul>${rows.join("")}</ul></section>` : "");
const tile = (s) => `<span class="tile" aria-hidden="true">${Number(s.slice(8))}</span>`;
const occurrence = (o, note = when(o.due)) => `<li class="${o.kind} ${o.due <= today() ? "late" : ""}"><button class="it" data-do="edit" data-id="${esc(o.item.id)}">${tile(o.due)}<span><strong>${esc(o.concept)}</strong>${note ? `<small>${note}</small>` : ""}</span><b>${signed(o)}</b></button><button class="tick" data-do="done" data-id="${esc(o.item.id)}" data-due="${o.due}" aria-label="Marcar com a fet: ${esc(o.concept)}, ${day(o.due)}">${TICK}</button></li>`;
// Un requadre per mes de l'any: marcats, els mesos en què cau el concepte.
const strip = (i) => {
  const first = Number(i.first_due.slice(5, 7)) - 1, on = new Set(Array.from({ length: 12 }, (_, k) => (first + k * i.months) % 12));
  return `<span class="strip" aria-hidden="true">${Array.from({ length: 12 }, (_, m) => `<i${on.has(m) ? ` class="on"` : ""}></i>`).join("")}</span>`;
};

// ---------------------------------------------------------------- Pantalles
const screens = {
  ara() {
    const now = forecast(db.items, db.entries, today(), 1)[0], g = agenda(db.items, db.entries, today());
    const done = db.entries.filter((e) => !e.skipped && e.done_on.slice(0, 7) === today().slice(0, 7));
    const part = (cls, title, left, kind, word) => {
      const made = total(done, kind);
      return `<div class="${cls}"><dt>${title}</dt><dd><strong>${eur(left)}</strong><progress value="${made}" max="${made + left || 1}" aria-label="${eur(made)} ${word}"></progress><small>${eur(made)} ${word}</small></dd></div>`;
    };
    const lists = [["Ja toca", g.due], ["Aquest mes", g.open], ["Més endavant", g.ahead]].map(([t, rows]) => list(t, rows.filter(ofKind).map((o) => occurrence(o)))).join("");
    return `<header><h1 class="cap">${date(today(), { month: "long" })}</h1><span>${date(today(), { weekday: "long" })} ${Number(today().slice(8))}</span></header>${demoNote()}
      <section class="hero"><dl>${part("payment", "Queda per pagar", now.pay, "payment", "ja pagats")}${part("income", "Per cobrar", now.inc, "income", "rebuts")}</dl></section>
      ${notice(g.due)}${db.items.length ? seg() : ""}
      ${lists || `<section><p class="empty">${db.items.length ? "Aquest mes ja ho tens tot fet." : "Encara no hi ha res. Toca + per afegir el primer pagament o cobrament."}</p></section>`}`;
  },
  previsio() {
    const f = forecast(db.items, db.entries, today()), sum = (k) => f.reduce((t, x) => t + x[k], 0), { aside } = averages(db.items, db.entries);
    picked ??= dearest(f);
    return `<header><h1>Previsió</h1><span>12 mesos</span></header>${demoNote()}
      <section>${tiles(sum("pay"), sum("inc"), "Pagaràs", "Cobraràs")}
        ${chart(f)}
        <details><summary>Veure-ho en taula</summary><table><thead><tr><th>Mes</th><th>Pagaments</th><th>Cobraments</th></tr></thead><tbody>${f.map((x) => `<tr><td>${month(x.month)}</td><td>${eur(x.pay)}</td><td>${eur(x.inc)}</td></tr>`).join("")}</tbody></table></details></section>
      ${aside ? `<p class="tip">Guarda <b>${eur(aside)} cada mes</b> i tindràs coberts els pagaments que no són mensuals.</p>` : ""}
      <section class="list" id="month" aria-live="polite">${monthDetail(f)}</section>`;
  },
  conceptes() {
    const settled = settledKeys(db.entries), a = averages(db.items, db.entries);
    const rows = db.items.filter(ofKind).map((i) => ({ ...i, next: nextDue(i, settled) })).sort((x, y) => (x.next ?? "").localeCompare(y.next ?? "") || x.concept.localeCompare(y.concept, "ca"));
    const line = (i) => {
      const spaced = i.next && i.months > 1, late = i.next && i.next <= today();
      const note = [!i.next ? "Acabat" : late ? `Pendent: ${long(i.next)}` : `Pròxim: ${long(i.next)}`, i.next && i.until && i.months && `fins al ${day(i.until)}`].filter(Boolean).join(" · ");
      return `<li class="${i.kind} ${i.next ? "" : "off"} ${late ? "late" : ""}"><button class="it ${spaced ? "year" : ""}" data-do="edit" data-id="${esc(i.id)}">${spaced ? "" : tile(i.next ?? i.first_due)}<span><strong>${esc(i.concept)}${i.notify ? BELL : ""}</strong><small>${spaced ? `<span class="sr">${EVERY[i.months]}. </span>` : ""}${note}</small></span><b>${signed(i)}</b>${spaced ? strip(i) : ""}</button></li>`;
    };
    const live = rows.filter((i) => i.next), spaced = live.filter((i) => i.months > 1);
    const blocks = list(spaced.some((i) => i.months < 6) ? "Cada uns quants mesos" : "Un o dos cops l'any", spaced.map(line), "de gener a desembre")
      + list("Cada mes", live.filter((i) => i.months === 1).map(line)) + list("Puntuals", live.filter((i) => !i.months).map(line));
    return `<header><h1>Conceptes</h1></header>${demoNote()}${seg()}
      ${blocks || `<section><p class="empty">Cap concepte actiu.</p></section>`}
      ${list("Acabats", rows.filter((i) => !i.next).map(line))}
      <section><h2>Els fixos, de mitjana cada mes</h2>${tiles(a.pay, a.inc, "Pagaments", "Cobraments")}</section>
      ${pushBox()}
      <p class="foot"><button data-do="backup">Baixar una còpia de les dades</button>${store.demo ? "" : `<br><button data-do="logout">Sortir</button>`}</p>`;
  },
  fets() {
    const by = new Map();
    for (const e of db.entries.filter(ofKind).sort((a, b) => b.done_on.localeCompare(a.done_on) || b.due.localeCompare(a.due))) {
      const m = e.done_on.slice(0, 7);
      by.set(m, [...(by.get(m) ?? []), e]);
    }
    const line = (e) => {
      const note = e.skipped ? `No tocava · venciment ${day(e.due)}` : e.due === e.done_on ? "" : `venciment ${day(e.due)}`;
      return `<li class="${e.kind} ${e.skipped ? "off" : ""}"><button class="it" data-do="undo" data-id="${esc(e.id)}">${tile(e.done_on)}<span><strong>${esc(e.concept)}</strong>${note ? `<small>${note}</small>` : ""}</span><b>${e.skipped ? "—" : signed(e)}</b></button></li>`;
    };
    const months = [...by];
    return `<header><h1>Fets</h1></header>${demoNote()}${seg()}
      ${months.slice(0, shown).map(([m, rows]) => {
        const real = rows.filter((e) => !e.skipped);
        return list(monthName(m), rows.map(line), [["payment", "−"], ["income", "+"]].filter(([k]) => filter === "all" || k === filter).map(([k, t]) => `${t}${eur(total(real, k))}`).join(" / "));
      }).join("") || `<section><p class="empty">Aquí sortirà tot el que marquis com a fet.</p></section>`}
      ${months.length ? `<p class="foot">Toca un moviment per desfer-lo.</p>` : ""}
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

// El mes amb més pagaments: és el que s'obre d'entrada.
const dearest = (f) => f.reduce((best, m, i) => (m.pay > f[best].pay ? i : best), 0);
function monthDetail(f) {
  const m = f[picked], now = today(), late = picked ? 0 : m.rows.filter((o) => o.due < now).length, net = m.inc - m.pay;
  return `${head(`${monthName(m.month)}${m.pay && picked === dearest(f) ? ", el mes més car" : ""}`, `−${eur(m.pay)}`)}
    <p class="muted">${picked ? "" : "El que queda. "}Cobraments ${eur(m.inc)} · Diferència ${net < 0 ? "−" : "+"}${eur(Math.abs(net))}${late ? `. Inclou ${late} ${late === 1 ? "endarrerit" : "endarrerits"}` : ""}.</p>
    ${m.rows.length ? `<ul>${m.rows.map((o) => occurrence(o, o.due < now ? when(o.due) : "")).join("")}</ul>` : ""}`;
}

// Dues barres per mes, del mateix eix. Tocar un mes n'ensenya el detall a sota.
function chart(f) {
  const W = 340, H = 186, top = 8, base = 156, slot = W / f.length, w = 9;
  const max = Math.max(1, ...f.flatMap((m) => [m.pay, m.inc]));
  const y = (v) => base - (v / max) * (base - top);
  const bar = (x, v, cls) => {
    const h = base - y(v), r = Math.min(3, h);
    return v ? `<path class="${cls}" d="M${x} ${base}v${-(h - r)}q0 ${-r} ${r} ${-r}h${w - 2 * r}q${r} 0 ${r} ${r}v${h - r}z"/>` : "";
  };
  return `<svg class="chart" viewBox="0 0 ${W} ${H}" role="group" aria-label="Pagaments i cobraments per mes">
<line x1="0" x2="${W}" y1="${base}" y2="${base}"/>
    ${f.map((m, i) => {
      const x = i * slot, mid = x + slot / 2;
      return `<g class="hit ${i === picked ? "on" : ""}" data-do="pick" data-i="${i}" tabindex="0" role="button" aria-pressed="${i === picked}" aria-label="${month(m.month)}: pagaments ${eur(m.pay)}, cobraments ${eur(m.inc)}"><title>${month(m.month)}: −${eur(m.pay)} / +${eur(m.inc)}</title><rect x="${x}" y="0" width="${slot}" height="${H}" rx="8"/>${bar(mid - w - 1, m.pay, "pay")}${bar(mid + 1, m.inc, "inc")}<text x="${mid}" y="${H - 9}">${date(`${m.month}-01`, { month: "long" })[0].toUpperCase()}</text></g>`;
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
function openForm(title, body, { sub = "", ok = "Desar", run, msg = "Desat", extra = [] }) {
  dlg.innerHTML = `<form method="dialog"><div class="top"><div><h2 id="dlg-title" tabindex="-1">${title}</h2>${sub}</div><button type="button" data-x="close" aria-label="Tancar"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18"/></svg></button></div>${body}<p class="error" role="alert"></p>
    <div class="actions">${run ? `<button class="main wide">${ok}</button>` : ""}${extra.map((x, i) => `<button type="button" class="plain ${x.sure ? "danger" : ""}" data-x="${i}">${x.text}</button>`).join("")}</div></form>`;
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
    `<div class="big">${money(i.amount)}</div>${field(pay ? "Pagat el dia" : "Cobrat el dia", "done_on", today(), `type="date" required`)}
    ${i.months ? `<label class="check"><input type="checkbox" name="keep" value="1">Fes servir aquest import a partir d'ara</label>` : ""}`,
    {
      sub: `<p class="${due <= today() ? "overdue" : "muted"}">Venciment: ${long(due)}</p>`, ok: pay ? "Pagat" : "Cobrat", msg: pay ? "Marcat com a pagat" : "Marcat com a cobrat",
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
    $("#month").innerHTML = monthDetail(forecast(db.items, db.entries, today()));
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
  picked = null;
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
