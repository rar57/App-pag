// Accés a les dades: Supabase (real) o dades d'exemple desades al navegador.
import { addDays, addMonths, today } from "./logic.js";

export class AuthError extends Error {}
const SESSION = "pagaments.session", DEMO = "pagaments.demo", PAGE = 1000;

export class Remote {
  constructor(url, key) {
    this.url = url.replace(/\/+$/, "");
    this.key = key;
    this.demo = false;
    this.session = JSON.parse(localStorage.getItem(SESSION) || "null");
  }
  get loggedIn() { return !!this.session; }

  #setSession(s) {
    this.session = s && {
      access: s.access_token, refresh: s.refresh_token, expires: Date.now() + (s.expires_in - 60) * 1000,
    };
    if (this.session) localStorage.setItem(SESSION, JSON.stringify(this.session));
    else localStorage.removeItem(SESSION);
  }
  async #token(grant, body) {
    const r = await fetch(`${this.url}/auth/v1/token?grant_type=${grant}`, {
      method: "POST",
      headers: { apikey: this.key, "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
    if (r.status >= 500 || r.status === 429) throw new Error("Supabase no respon ara mateix. Torna-ho a provar.");
    if (!r.ok) throw new AuthError("Correu o contrasenya incorrectes.");
    this.#setSession(await r.json());
  }
  login(email, password) { return this.#token("password", { email, password }); }
  // Tanca la sessió també al servidor, no només en aquest mòbil.
  logout() {
    const access = this.session?.access;
    this.#setSession(null);
    if (access) fetch(`${this.url}/auth/v1/logout?scope=local`, { method: "POST", headers: { apikey: this.key, Authorization: `Bearer ${access}` } }).catch(() => {});
  }

  // Una sola renovació encara que hi hagi diverses peticions alhora.
  async #fresh() {
    if (!this.session) throw new AuthError("Cal entrar.");
    if (Date.now() < this.session.expires) return;
    this.refreshing ??= this.#token("refresh_token", { refresh_token: this.session.refresh })
      .catch((e) => { if (e instanceof AuthError) { this.#setSession(null); throw new AuthError("La sessió ha caducat. Torna a entrar."); } throw e; })
      .finally(() => { this.refreshing = null; });
    await this.refreshing;
  }
  async #rest(path, opts = {}) {
    await this.#fresh();
    const r = await fetch(`${this.url}/rest/v1/${path}`, {
      ...opts,
      headers: {
        apikey: this.key, Authorization: `Bearer ${this.session.access}`,
        "Content-Type": "application/json", Prefer: "return=representation",
      },
    });
    if (r.status === 401) { this.#setSession(null); throw new AuthError("La sessió ha caducat. Torna a entrar."); }
    if (!r.ok) {
      const e = await r.json().catch(() => ({}));
      throw new Error(e.code === "23505" ? "Aquest venciment ja està marcat." : e.message || `Error ${r.status}`);
    }
    return r.json();
  }
  // Supabase talla a 1000 files: si en faltessin, un pagament fet tornaria a sortir pendent.
  async #all(table) {
    const rows = [];
    for (;;) {
      const page = await this.#rest(`${table}?order=created_at.asc,id.asc&limit=${PAGE}&offset=${rows.length}`);
      rows.push(...page);
      if (page.length < PAGE) return rows;
    }
  }
  async load() {
    const [items, entries] = await Promise.all([this.#all("items"), this.#all("entries")]);
    return { items, entries };
  }
  // Funció de Supabase que porta les notificacions.
  async push(body) {
    await this.#fresh();
    const r = await fetch(`${this.url}/functions/v1/remind`, {
      method: "POST",
      headers: { apikey: this.key, Authorization: `Bearer ${this.session.access}`, "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
    if (r.status === 401) { this.#setSession(null); throw new AuthError("La sessió ha caducat. Torna a entrar."); }
    if (!r.ok) throw new Error("No s'han pogut canviar els avisos. Torna-ho a provar.");
    return r.json();
  }
  async save(table, row) {
    const { id, ...body } = row;
    const rows = id
      ? await this.#rest(`${table}?id=eq.${encodeURIComponent(id)}`, { method: "PATCH", body: JSON.stringify(body) })
      : await this.#rest(table, { method: "POST", body: JSON.stringify(body) });
    if (!rows.length) throw new Error("No s'ha desat: aquest usuari no hi té permís.");
    return rows[0];
  }
  async remove(table, id) { await this.#rest(`${table}?id=eq.${encodeURIComponent(id)}`, { method: "DELETE" }); }
}

export class Demo {
  demo = true;
  loggedIn = true;
  async load() {
    this.db ??= JSON.parse(localStorage.getItem(DEMO) || "null") ?? sample();
    return structuredClone(this.db);
  }
  #persist() { localStorage.setItem(DEMO, JSON.stringify(this.db)); }
  async save(table, row) {
    const list = this.db[table];
    if (row.id) Object.assign(list.find((x) => x.id === row.id), row);
    else list.push({ ...row, id: crypto.randomUUID() });
    this.#persist();
  }
  async remove(table, id) {
    this.db[table] = this.db[table].filter((x) => x.id !== id);
    if (table === "items") this.db.entries.forEach((e) => { if (e.item_id === id) e.item_id = null; });
    this.#persist();
  }
}

// Noms i imports inventats: aquest fitxer és públic.
function sample() {
  const now = today(), items = [], entries = [];
  const add = (concept, kind, amount, months, next, { remind = 7, paid = 0, until = null } = {}) => {
    const id = `demo-${items.length}`, step = months || 1;
    items.push({ id, concept, kind, amount, months, first_due: addMonths(next, -paid * step), until, remind_days: remind, notes: null });
    for (let k = paid; k > 0; k--) {
      const due = addMonths(next, -k * step);
      entries.push({ id: `${id}-${k}`, item_id: id, due, done_on: due, concept, kind, amount, skipped: false });
    }
  };
  add("Assegurança cotxe", "payment", 320, 12, addDays(now, -6), { remind: 30, paid: 1 });
  add("Lloguer garatge", "income", 75, 1, addDays(now, -3), { paid: 5 });
  add("Hipoteca", "payment", 540, 1, addDays(now, 4), { paid: 5 });
  add("Telèfon i internet", "payment", 45.9, 1, addDays(now, 11), { paid: 5 });
  add("Préstec", "payment", 150, 1, addDays(now, 14), { paid: 4, until: addMonths(now, 8) });
  add("Comunitat", "payment", 210, 6, addDays(now, 24), { remind: 30, paid: 1 });
  add("Revisió caldera", "payment", 95, 0, addDays(now, 48));
  add("IBI", "payment", 410.35, 12, addMonths(now, 5), { remind: 30 });
  add("Assegurança llar", "payment", 265, 12, addMonths(now, 8), { remind: 30 });
  add("Devolució renda", "income", 380, 0, addMonths(now, 6));
  return { items, entries };
}
