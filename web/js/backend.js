/* Rilevazioni Scaffale - collegamento al server dati (Supabase).
   Espone window.Backend con tre servizi usati dall'app:
   - db:        collezioni di documenti JSON sincronizzate in tempo reale (stessa forma del prototipo)
   - sample:    analisi foto con Claude, tramite la funzione server "analizza-foto"
   - downloads: salvataggio di Excel/PDF (browser, iPhone, app desktop Tauri)
   Gestisce anche login, cache locale per lavorare senza rete e coda delle modifiche non ancora inviate.
   Piu' clienti: ogni utente lavora su un cliente alla volta (con il suo ruolo); tutte le letture e scritture
   sono filtrate per quel cliente. Se il database non ha ancora la migrazione "clienti_ruoli" l'app funziona
   come prima (un solo archivio, nessun ruolo). */
(function () {
  "use strict";
  const cfg = window.RILEVAZIONI_CONFIG || {};
  const configured = /^https?:\/\//.test(cfg.supabaseUrl || "") && !/INSERISCI/.test(cfg.supabaseUrl + cfg.supabaseAnonKey);
  const TABLE = "documenti";
  const isTauri = !!window.__TAURI__;
  let recovering = /type=(recovery|invite)/.test(location.hash); // link "password dimenticata" o invito

  const lsGet = k => { try { return JSON.parse(localStorage.getItem(k)); } catch { return null; } };
  const lsSet = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch {} };
  const err = (code, message) => Object.assign(new Error(message || code), { code });

  const sb = configured ? window.supabase.createClient(cfg.supabaseUrl, cfg.supabaseAnonKey, {
    auth: { persistSession: true, autoRefreshToken: true, storageKey: "ril-auth", detectSessionInUrl: true },
  }) : null;

  /* ---------------- interfaccia di accesso ---------------- */
  const css = `
  #bk-gate{position:fixed;inset:0;z-index:50;background:var(--bg,#f3f5f7);display:grid;place-items:center;padding:24px;font-family:var(--f-body,system-ui)}
  #bk-gate form,#bk-gate .card{width:min(380px,100%);background:var(--surface,#fff);border:1px solid var(--line,#d6dee5);border-radius:12px;padding:24px;display:grid;gap:12px;color:var(--fg,#13202b)}
  #bk-gate h1{margin:0;font-family:var(--f-display,system-ui);font-size:1.3rem}
  #bk-gate label{display:grid;gap:4px;font-size:.9rem;color:var(--muted,#5a6a77)}
  #bk-gate input{font:inherit;padding:10px 12px;border-radius:8px;border:1px solid var(--line,#d6dee5);background:var(--surface,#fff);color:var(--fg,#13202b)}
  #bk-gate button{font:inherit;padding:10px 14px;border-radius:8px;border:0;background:var(--accent,#1f4e8c);color:var(--accent-fg,#fff);font-weight:600;cursor:pointer}
  #bk-gate button.link{background:none;color:var(--accent,#1f4e8c);padding:0;font-weight:500;justify-self:start}
  #bk-gate .msg{font-size:.9rem;color:var(--bad,#b42318)} #bk-gate .msg.ok{color:var(--ok,#1d7a46)}
  #bk-sync{position:fixed;left:50%;transform:translateX(-50%);bottom:calc(12px + env(safe-area-inset-bottom,0px));z-index:40;background:var(--warn-bg,#fff3dc);color:var(--warn,#8a5300);border:1px solid currentColor;border-radius:999px;padding:6px 14px;font:500 13px var(--f-body,system-ui)}`;
  const style = document.createElement("style"); style.textContent = css; document.head.append(style);

  function h(tag, attrs, ...kids) {
    const n = document.createElement(tag);
    for (const [k, v] of Object.entries(attrs || {})) {
      if (k === "text") n.textContent = v; else if (k.startsWith("on")) n.addEventListener(k.slice(2), v); else n.setAttribute(k, v);
    }
    for (const c of kids.flat()) if (c != null) n.append(c.nodeType ? c : String(c));
    return n;
  }
  function gate(content) {
    let g = document.getElementById("bk-gate");
    if (!content) { g?.remove(); return; }
    if (!g) { g = h("div", { id: "bk-gate" }); document.body.append(g); }
    g.replaceChildren(content);
  }

  function loginForm(note) {
    const email = h("input", { type: "email", autocomplete: "username", required: "", inputmode: "email" });
    const pass = h("input", { type: "password", autocomplete: "current-password", required: "" });
    const msg = h("div", { class: "msg" + (note?.ok ? " ok" : ""), role: "status", text: note?.text || "" });
    const form = h("form", {
      onsubmit: async e => {
        e.preventDefault(); msg.className = "msg"; msg.textContent = "Accesso in corso…";
        const { error } = await sb.auth.signInWithPassword({ email: email.value.trim(), password: pass.value });
        if (error) msg.textContent = /invalid/i.test(error.message) ? "Email o password non corretti." : "Accesso non riuscito: controlla la connessione e riprova.";
      },
    },
      h("h1", { text: "Rilevazioni Scaffale" }),
      h("label", null, "Email", email),
      h("label", null, "Password", pass),
      h("button", { type: "submit", text: "Entra" }),
      h("button", {
        type: "button", class: "link", text: "Password dimenticata?",
        onclick: async () => {
          if (!email.value.trim()) { msg.textContent = "Scrivi prima la tua email."; return; }
          const redirectTo = cfg.webAppUrl || (location.protocol.startsWith("http") ? location.origin + location.pathname : undefined);
          const { error } = await sb.auth.resetPasswordForEmail(email.value.trim(), redirectTo ? { redirectTo } : undefined);
          msg.className = error ? "msg" : "msg ok";
          msg.textContent = error ? "Invio non riuscito, riprova tra poco." : "Ti abbiamo mandato un'email con il link per scegliere una nuova password.";
        },
      }),
      msg);
    gate(form); setTimeout(() => email.focus(), 50);
  }
  function newPasswordForm() {
    const pass = h("input", { type: "password", autocomplete: "new-password", required: "", minlength: "8" });
    const msg = h("div", { class: "msg", role: "status" });
    gate(h("form", {
      onsubmit: async e => {
        e.preventDefault();
        const { error } = await sb.auth.updateUser({ password: pass.value });
        if (error) { msg.textContent = "Password non salvata: usane una di almeno 8 caratteri."; return; }
        recovering = false; history.replaceState(null, "", location.pathname); afterLogin();
      },
    }, h("h1", { text: "Scegli una nuova password" }), h("label", null, "Nuova password (almeno 8 caratteri)", pass), h("button", { type: "submit", text: "Salva e entra" }), msg));
  }
  function message(title, text, action) {
    gate(h("div", { class: "card" }, h("h1", { text: title }), h("p", { text }), action || null));
  }

  /* ---------------- clienti e ruoli ---------------- */
  let CLIENTI, SCELTO, owner, scope, clienti = [];
  function identify(id) {
    if (!id || (owner && owner !== id)) { location.reload(); return false; }
    owner = id;
    const prefix = "ril:" + cfg.supabaseUrl + ":" + id + ":";
    CLIENTI = prefix + "clienti"; SCELTO = prefix + "scelto";
    clienti = lsGet(CLIENTI) || [];
    scegli();
    return true;
  }
  let attuale = null;                    // cliente in uso; null = database senza clienti (versione precedente)
  let legacy = false;
  const RUOLI = { amministratore: "Amministratore", responsabile: "Responsabile", rilevatore: "Rilevatore", lettura: "Sola lettura" };
  function scegli() {
    const id = attuale?.id || lsGet(SCELTO); // mai cambiare cliente di nascosto mentre si lavora
    attuale = clienti.find(c => c.id === id) || clienti[0] || null;
  }

  async function caricaClienti() {
    const { data, error } = await sb.rpc("miei_clienti");
    if (started && !error && !data?.some(c => c.id === cid())) {
      location.reload(); throw err("scope");
    }
    if (error) {
      if (error.code === "PGRST202") { attuale = null; legacy = true; return "legacy"; }
      return "offline"; // senza rete si usa l'elenco salvato
    }
    legacy = false; lsSet(CLIENTI + ":legacy", false); clienti = data || []; lsSet(CLIENTI, clienti); scegli();
    return clienti.length ? "ok" : "nessuno";
  }
  function sceltaCliente() {
    gate(h("div", { class: "card" },
      h("h1", { text: "Scegli il cliente" }),
      ...clienti.map(c => h("button", { type: "button", onclick: () => { lsSet(SCELTO, c.id); attuale = c; entra(); } }, `${c.nome} · ${RUOLI[c.ruolo] || c.ruolo}`)),
      h("button", { type: "button", class: "link", text: "Esci", onclick: () => logout() })));
  }

  /* ---------------- avvio e sessione ---------------- */
  let resolveReady; const ready = new Promise(r => resolveReady = r);
  let started = false;
  async function afterLogin(session) {
    const id = (session?.user || await user())?.id;
    if (started) { if (owner !== id) location.reload(); return; }
    if (!identify(id)) return;
    const esito = await caricaClienti();
    if (esito === "offline" && !attuale && !lsGet(CLIENTI + ":legacy")) {
      return message("Accesso da verificare", "Collegati alla rete per il primo accesso.", h("button", {text:"Riprova", onclick: () => location.reload()}));
    }
    legacy = esito === "legacy" || (esito === "offline" && !attuale);
    if (esito === "legacy") {
      const { data, error } = await sb.rpc("autorizzato");
      if (error || data !== true) return nonAbilitato();
      lsSet(CLIENTI + ":legacy", true);
    }
    if (esito === "nessuno") return nonAbilitato();
    if (!legacy && clienti.length > 1 && !clienti.some(c => c.id === lsGet(SCELTO)) && !started) return sceltaCliente();
    entra();
  }
  function nonAbilitato() {
    message("Account non abilitato", "Questo account non è ancora collegato a nessun cliente. Chiedi a un responsabile di aggiungerti dalle Impostazioni.",
      h("button", { text: "Esci", onclick: () => logout() }));
  }
  function entra() {
    // senza rete si entra comunque con i dati in cache
    if (attuale) lsSet(SCELTO, attuale.id);
    scope = CLIENTI + ":" + (cid() || "legacy");
    PENDING = scope + ":pending";
    try { loadPending(); } catch { return message("Archivio locale non leggibile", "Conserva i dati del browser e contatta l’assistenza.", h("button", {text:"Esci", onclick: logout})); }
    syncBadge();
    gate(null);
    if (!started) { started = true; resolveReady(true); }
  }
  async function boot() {
    await window.Avvio; // schermata di avvio e controllo aggiornamenti
    if (!configured) { message("App da configurare", "Inserisci l'indirizzo e la chiave del server dati nel file config.js."); resolveReady(false); return; }
    sb.auth.onAuthStateChange((event, session) => {
      if (event === "PASSWORD_RECOVERY") { recovering = true; newPasswordForm(); return; }
      if (event === "SIGNED_IN" && session && !recovering) afterLogin(session);
      if (event === "SIGNED_OUT") { if (started) location.reload(); else loginForm(); }
      if (event === "TOKEN_REFRESHED") resubscribeAll();
    });
    const { data } = await sb.auth.getSession();
    if (recovering) { if (data.session) newPasswordForm(); return; }
    if (data.session) afterLogin(data.session); else loginForm();
  }
  async function logout() {
    for (const k of Object.keys(localStorage)) {
      if (k.startsWith("ril-cache:" + CLIENTI + ":") || k === CLIENTI || k === SCELTO || k === CLIENTI + ":legacy") localStorage.removeItem(k);
    }
    for (const c of cols.values()) clearTimeout(c.timer);
    await sb.auth.signOut();
  }
  async function user() { const { data } = await sb.auth.getSession(); return data.session?.user || null; }
  async function updateProfile(dati) { const { data, error } = await sb.auth.updateUser({ data: dati }); if (error) throw error; return data.user; }
  async function changePassword(password) { const { error } = await sb.auth.updateUser({ password }); if (error) throw error; }

  /* ---------------- database: collezioni sincronizzate ---------------- */
  const cols = new Map();      // nome -> { docs: Map(id -> dati), listeners: Set, live: bool }
  let channel = null;
  let PENDING, pending = [];
  const cid = () => attuale?.id || null;
  const cacheKey = name => "ril-cache:" + scope + ":" + name;
  function loadPending() {
    const rows = JSON.parse(localStorage.getItem(PENDING) || "[]");
    if (!Array.isArray(rows) || rows.some(p => p.owner !== owner || p.cli !== cid())) throw err("scope");
    pending = rows;
  }
  function commit(rows) {
    try { localStorage.setItem(PENDING, JSON.stringify(rows)); }
    catch { throw err("storage"); }
    pending = rows;
    syncBadge();
  }
  let serial = Promise.resolve();
  function locked(fn) {
    const run = () => { loadPending(); return fn(); };
    const task = () => navigator.locks ? navigator.locks.request(PENDING, run) : run();
    const result = serial.then(task, task);
    serial = result.catch(() => {});
    return result;
  }
  const perCliente = q => cid() ? q.eq("cliente_id", cid()) : q;
  function col(name) {
    let c = cols.get(name);
    if (!c) {
      const cached = lsGet(cacheKey(name));
      c = { name, docs: new Map(Object.entries(cached?.docs || {})), revisions: new Map(Object.entries(cached?.revisions || {})), generation: 0, listeners: new Set(), live: false, hasCache: !!cached || pending.some(p => p.col === name) };
      cols.set(name, c);
    }
    return c;
  }
  function persist(c) {
    c.generation++;
    clearTimeout(c.timer);
    c.timer = setTimeout(() => {
      if (started) lsSet(cacheKey(c.name), {docs: Object.fromEntries(c.docs), revisions: Object.fromEntries(c.revisions)});
    }, 100);
  }
  function emit(c) {
    const docs = [...c.docs].map(([id, d]) => ({ id, data: () => structuredClone(d) }));
    const snap = { docs, metadata: { fromCache: !c.live } };
    for (const l of c.listeners) try { l.next(snap); } catch (e) { console.error(e); }
  }
  function applyPendingTo(c) {
    for (const p of pending) if (p.col === c.name && (p.cli || null) === cid()) { if (p.op === "set") c.docs.set(p.id, p.data); else c.docs.delete(p.id); }
  }

  function fetchCol(c) {
    if (!c.loading) c.loading = readCol(c).finally(() => { c.loading = null; });
    return c.loading;
  }
  async function readCol(c) {
    const generation = c.generation, all = new Map(), revisions = new Map();
    // Per archivi grandi confronta prima le revisioni. L'elenco degli ID rileva anche le eliminazioni.
    const incremental = c.live && c.docs.size >= 500 && !pending.some(p => p.col === c.name);
    const changed = [];
    const select = fields => perCliente(sb.from(TABLE).select(fields).eq("collezione", c.name));
    for (let from = 0; ; from += 1000) {
      const { data, error } = await select(incremental ? "id,aggiornato" : "id,dati,aggiornato").order("id").range(from, from + 999);
      if (error) throw error;
      for (const r of data) {
        if (incremental && (!r.aggiornato || c.revisions.get(r.id) !== r.aggiornato || !c.docs.has(r.id))) {
          changed.push(r.id);
          continue;
        }
        all.set(r.id, incremental ? c.docs.get(r.id) : r.dati);
        revisions.set(r.id, r.aggiornato);
      }
      if (data.length < 1000) break;
    }
    for (let i = 0; i < changed.length; i += 100) {
      const {data,error} = await select("id,dati,aggiornato").in("id",changed.slice(i,i+100));
      if (error) throw error;
      for (const r of data) { all.set(r.id,r.dati); revisions.set(r.id,r.aggiornato); }
    }
    if (generation !== c.generation) return readCol(c);
    if (incremental && !changed.length && all.size === c.docs.size) return;
    c.revisions = revisions;
    c.docs = all; applyPendingTo(c); c.live = true; persist(c); emit(c);
  }
  function refreshAll() {
    for (const c of cols.values()) if (c.listeners.size) fetchCol(c).catch(e => { for (const l of c.listeners) l.error?.(e); });
  }
  function resubscribeAll() {
    if (!sb) return;
    if (channel) { sb.removeChannel(channel); channel = null; }
    channel = sb.channel("documenti-live")
      .on("postgres_changes", { event: "*", schema: "public", table: TABLE, ...(cid() ? { filter: "cliente_id=eq." + cid() } : {}) }, payload => {
        const row = payload.eventType === "DELETE" ? payload.old : payload.new;
        if (cid() && row?.cliente_id && row.cliente_id !== cid()) return;
        const c = cols.get(row?.collezione); if (!c) return;
        if (payload.eventType === "DELETE") { c.docs.delete(row.id); c.revisions.delete(row.id); }
        else { c.docs.set(row.id, row.dati); c.revisions.set(row.id, row.aggiornato); }
        applyPendingTo(c); persist(c); emit(c);
      })
      .subscribe(status => {
        if (status === "SUBSCRIBED") refreshAll(); // riallinea dopo una riconnessione
        if (status === "CHANNEL_ERROR" || status === "TIMED_OUT") for (const c of cols.values()) { c.live = false; }
      });
  }
  document.addEventListener("visibilitychange", () => { if (document.visibilityState === "visible" && started) { flushPending(); refreshAll(); } });
  addEventListener("online", () => { if (started) { flushPending(); resubscribeAll(); } });

  /* coda delle modifiche fatte senza rete */
  function syncBadge() {
    let b = document.getElementById("bk-sync");
    if (!pending.length) { b?.remove(); return; }
    if (!b) {
      b = h("button", { id: "bk-sync", type: "button", "aria-live": "polite", onclick: reviewQueue });
      document.body.append(b);
    }
    const blocked = pending.filter(p => p.reason).length;
    b.textContent = blocked ? blocked + " da risolvere · Apri" :
      pending.length === 1 ? "1 modifica in attesa di rete" : pending.length + " modifiche in attesa di rete";
  }
  function reviewQueue() {
    const dlg = h("dialog", { "aria-label": "Modifiche locali", style:"max-width:min(90vw,540px);max-height:85vh;overflow:auto" });
    const close = () => dlg.close();
    dlg.addEventListener("close", () => dlg.remove());
    dlg.append(h("h2", {text:"Modifiche locali"}),
      h("p", {text:"Scarica le copie prima di scartarle. In caso di conflitto confrontale con la versione del server e reinserisci le modifiche."}),
      h("button", {text:"Riprova invio", onclick: () => { close(); flushPending(true); }}),
      h("button", {text:"Esporta copie", onclick: () => downloads.save({filename:"modifiche-locali.json", data:new Blob([JSON.stringify(pending)], {type:"application/json"})}).catch(() => alert("Esportazione non riuscita"))}),
      h("button", {text:"Chiudi", onclick:close}));
    for (const p of pending) {
      const row = h("p", {text:[p.data?.catena, p.data?.luogo, p.id, p.op === "delete" ? "Eliminazione" : "Salvataggio", p.reason || "In attesa"].filter(Boolean).join(" · ")});
      if (p.reason) row.append(h("button", {text:"Scarta copia locale", onclick: async () => {
        if (!navigator.onLine || !confirm("Rimuovere questa modifica locale e ricaricare il dato dal server?")) return;
        try {
          await locked(async () => {
            const c = col(p.col);
            await fetchCol(c);
            commit(pending.filter(x => x.token !== p.token));
            c.live = false;
            localStorage.removeItem(cacheKey(c.name));
            clearTimeout(c.timer);
            await fetchCol(c);
          });
          close();
        } catch { alert("Verifica la connessione e riprova"); }
      }}));
      dlg.append(row);
    }
    document.body.append(dlg); dlg.showModal();
  }
  const isNetErr = e => !navigator.onLine || e instanceof TypeError || /fetch|network|Failed to/i.test(String(e?.message || e));
  async function send(p) {
    if (p.owner !== owner || p.cli !== cid() || scope !== CLIENTI + ":" + (cid() || "legacy")) throw err("scope");
    if (!navigator.onLine) throw err("offline");
    if ((await user())?.id !== owner) throw err("scope");
    const q = sb.from(TABLE);
    const key = { ...(p.cli ? {cliente_id:p.cli} : {}), collezione:p.col, id:p.id };
    // Il filtro sulla revisione e la scrittura sono una singola operazione Postgres.
    let request;
    if (p.base) {
      request = p.op === "delete" ? q.delete() : q.update({dati:p.data});
      for (const [k,v] of Object.entries(key)) request = request.eq(k,v);
      request = request.eq("aggiornato",p.base);
    } else {
      if (p.op === "delete") throw err("conflict");
      request = q.insert({...key, dati:p.data});
    }
    const { data, error } = await request.select("id,aggiornato");
    if (error?.code === "23505" || (!error && !data?.length)) throw err("conflict");
    if (error) throw error;
    const c = col(p.col);
    if (p.op === "delete") c.revisions.delete(p.id);
    else c.revisions.set(p.id,data[0].aggiornato);
  }
  function apply(c,p) {
    if (p.op === "set") c.docs.set(p.id,p.data); else c.docs.delete(p.id);
    persist(c); emit(c);
  }
  const reason = e => e.code === "conflict" ? "Versione sul server cambiata" :
    e.code === "42501" ? "Permesso negato" : "Invio non confermato";
  function flushPending(retry = false) {
    if (!started) return;
    return locked(async () => {
      for (const p of [...pending]) {
        if (p.reason && !retry) continue;
        try { await send(p); }
        catch (e) {
          if (isNetErr(e)) break;
          commit(pending.map(x => x === p ? {...p,reason:reason(e)} : x));
          continue;
        }
        commit(pending.filter(x => x !== p));
        apply(col(p.col),p);
      }
    }).catch(() => alert("Coda locale non aggiornata. Conserva una copia delle modifiche."));
  }
  function write(p) {
    const c = col(p.col);
    p.cli = cid(); p.owner = owner; p.token = crypto.randomUUID();
    if (p.base === undefined) p.base = c.revisions.get(p.id) || null;
    return locked(async () => {
      // Una sola versione locale per documento, con la revisione originale.
      const prev = pending.find(x => x.col === p.col && x.id === p.id);
      if (prev) {
        p.base = prev.base;
        if (prev.reason) throw err("conflict");
        if (!p.base && p.op === "delete") {
          commit(pending.filter(x => x !== prev)); apply(c,p); return {local:true};
        }
      }
      let local = false;
      try { await send(p); }
      catch (e) {
        if (!isNetErr(e)) {
          if (e.code === "42501") throw err("invalid_argument","permesso negato");
          throw e;
        }
        commit([...pending.filter(x => x !== prev),p]);
        local = true;
      }
      if (!local && prev) commit(pending.filter(x => x !== prev));
      apply(c,p);
      return {local};
    });
  }
  addEventListener("storage", event => {
    if (started && event.key === PENDING) {
      loadPending(); syncBadge();
      for (const c of cols.values()) { c.live = false; applyPendingTo(c); emit(c); }
      refreshAll();
    }
  });

  const db = {
    collection(name) {
      const c = col(name);
      return {
        onSnapshot(next, error) {
          const l = { next, error }; c.listeners.add(l);
          if (c.hasCache || c.live) { applyPendingTo(c); queueMicrotask(() => next({ docs: [...c.docs].map(([id, d]) => ({ id, data: () => structuredClone(d) })), metadata: { fromCache: !c.live } })); }
          fetchCol(c).catch(e => { if (!c.hasCache) error?.(e); });
          if (!channel) resubscribeAll();
          return () => c.listeners.delete(l);
        },
        doc(id) {
          return {
            set: (data, base) => sola() ? Promise.reject(err("invalid_argument", "permesso negato")) : write({ col: name, id: String(id), op: "set", base, data: JSON.parse(JSON.stringify(data)) }),
            delete: base => !puoEliminare() ? Promise.reject(err("invalid_argument", "permesso negato")) : write({ col: name, id: String(id), op: "delete", base }),
          };
        },
      };
    },
  };

  const sola = () => !legacy && attuale?.ruolo === "lettura";
  const puoEliminare = () => legacy || !attuale || ["amministratore", "responsabile"].includes(attuale.ruolo);

  /* backup completo del cliente in uso (per spostare i dati su un altro server o in un altro cliente) */
  async function exportAll() {
    const out = [];
    for (let from = 0; ; from += 1000) {
      const { data, error } = await perCliente(sb.from(TABLE).select("collezione,id,dati")).order("collezione").order("id").range(from, from + 999);
      if (error) throw error;
      out.push(...data.map(r => ({ collection: r.collezione, id: r.id, data: r.dati })));
      if (data.length < 1000) break;
    }
    return out;
  }
  async function importAll(docs) {
    if (!Array.isArray(docs) || !docs.length || pending.length || !window.Backend.puo("importare")) throw err("invalid_backup");
    const seen = new Set();
    const rows = docs.map(d => {
      if (!["config","rilevazioni","ean"].includes(d?.collection) || typeof d.id !== "string" || !d.id.trim() ||
          !d.data || typeof d.data !== "object" || Array.isArray(d.data) ||
          (d.collection === "rilevazioni" && (!Array.isArray(d.data.righe) || !/^\d{4}-\d{2}-\d{2}$/.test(d.data.data) ||
          d.data.righe.some(r => !r || typeof r !== "object" || Array.isArray(r))))) throw err("invalid_backup");
      if (d.collection === "config" && ["nomi","negozi","listino","listino-precedente","giri"].includes(d.id)) {
        if (!Array.isArray(d.data.voci) || d.data.voci.some(x => !x || typeof x !== "object" || Array.isArray(x) ||
          (d.id === "nomi" && typeof x.nome !== "string"))) throw err("invalid_backup");
      }
      const key = d.collection + ":" + d.id;
      if (seen.has(key)) throw err("invalid_backup");
      seen.add(key);
      return { ...(cid() ? { cliente_id: cid() } : {}), collezione: d.collection, id: d.id, dati: d.data };
    });
    // Un'unica richiesta PostgREST, quindi una sola transazione anche oltre le 200 righe.
    await locked(async () => {
      if (pending.length || (await user())?.id !== owner) throw err("invalid_backup");
      const {error} = await sb.from(TABLE).upsert(rows, {onConflict:cid() ? "cliente_id,collezione,id" : "collezione,id"});
      if (error) throw error;
      for (const c of cols.values()) c.generation++;
    });
    refreshAll();
    return rows.length;
  }

  /* registro modifiche (GDPR): sola lettura, il server lo scrive da solo a ogni salvataggio */
  async function registro({ prima = null, limite = 50, id = null } = {}) {
    let q = sb.from("registro_modifiche")
      .select("id,quando,email,azione,collezione,documento_id,descrizione" + (id ? ",prima,dopo" : ""))
      .order("id", { ascending: false }).limit(limite);
    if (prima) q = q.lt("id", prima);
    if (id) q = q.eq("id", id);
    const cli = window.Backend?.cliente?.(); // multi-cliente: solo il registro del cliente in uso
    if (cli?.id) q = q.eq("cliente_id", cli.id);
    const { data, error } = await q;
    if (error) throw err(error.code === "42P01" || /registro_modifiche/.test(error.message || "") ? "not_configured" : "unavailable", error.message);
    return data;
  }

  /* ---------------- analisi foto ---------------- */
  const LIMITS = { images: { maxCount: 2, mediaTypes: ["image/jpeg", "image/png", "image/webp"], maxInputBytes: 3.5e6, maxEdge: 1568 } };
  const b64 = blob => new Promise((res, rej) => { const r = new FileReader(); r.onload = () => res(String(r.result).split(",")[1]); r.onerror = rej; r.readAsDataURL(blob); });
  const sample = {
    limits: async () => LIMITS,
    async json(prompt, { images = [], signal } = {}) {
      const { data } = await sb.auth.getSession();
      if (!data.session) throw err("not_granted");
      const body = { prompt, immagini: await Promise.all(images.map(async b => ({ tipo: b.type || "image/jpeg", dati: await b64(b) }))) };
      let r;
      try {
        r = await fetch(cfg.supabaseUrl.replace(/\/$/, "") + "/functions/v1/analizza-foto", {
          method: "POST", signal,
          headers: { "Content-Type": "application/json", Authorization: "Bearer " + data.session.access_token, apikey: cfg.supabaseAnonKey },
          body: JSON.stringify(body),
        });
      } catch (e) { throw err(e?.name === "AbortError" ? "cancelled" : "unavailable"); }
      let out = null; try { out = await r.json(); } catch {}
      if (!r.ok) throw err(out?.codice || (r.status === 401 || r.status === 403 ? "not_granted" : r.status === 429 ? "rate_limited" : r.status === 413 ? "image_rejected" : r.status === 504 || r.status === 546 ? "timeout" : r.status === 404 ? "not_configured" : "unavailable"), out?.messaggio);
      return out?.risultato ?? null;
    },
  };

  /* ---------------- download ---------------- */
  const downloads = {
    async save({ filename, data }) {
      const blob = data instanceof Blob ? data : new Blob([data]);
      if (isTauri) {
        const T = window.__TAURI__;
        const path = await T.dialog.save({ defaultPath: filename });
        if (!path) return;
        await T.fs.writeFile(path, new Uint8Array(await blob.arrayBuffer()));
        return;
      }
      const file = new File([blob], filename, { type: blob.type || "application/octet-stream" });
      const ios = /iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
      if (ios && navigator.canShare?.({ files: [file] })) {
        try { await navigator.share({ files: [file], title: filename }); return; } catch (e) { if (e?.name === "AbortError") return; }
      }
      const url = URL.createObjectURL(blob);
      const a = Object.assign(document.createElement("a"), { href: url, download: filename });
      document.body.append(a); a.click(); a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 30000);
    },
  };

  /* ---------------- gestione clienti e utenti (Impostazioni) ---------------- */
  const ok = ({ data, error }) => { if (error) throw Object.assign(err(error.code === "42501" ? "permission" : error.hint || "unavailable", error.message), { pg: error.code }); return data; };
  const gestione = {
    async membri() { return ok(await sb.from("membri").select("email,nome,ruolo,creato_il").eq("cliente_id", cid()).order("email")); },
    async aggiungi({ email, nome, ruolo }) { return ok(await sb.from("membri").insert({ cliente_id: cid(), email: email.trim().toLowerCase(), nome: nome || null, ruolo })); },
    async cambiaRuolo(email, ruolo) { return ok(await sb.from("membri").update({ ruolo }).eq("cliente_id", cid()).eq("email", email)); },
    async rimuovi(email) { return ok(await sb.from("membri").delete().eq("cliente_id", cid()).eq("email", email)); },
    async creaAccesso(email, modo) {
      const { data } = await sb.auth.getSession();
      let r;
      try {
        r = await fetch(cfg.supabaseUrl.replace(/\/$/, "") + "/functions/v1/crea-accesso", {
          method: "POST",
          headers: { "Content-Type": "application/json", Authorization: "Bearer " + data.session?.access_token, apikey: cfg.supabaseAnonKey },
          body: JSON.stringify({ cliente_id: cid(), email, modo, redirect: cfg.webAppUrl || undefined }),
        });
      } catch { throw err("unavailable"); }
      let out = null; try { out = await r.json(); } catch {}
      if (!r.ok) throw err(r.status === 404 && !out?.codice ? "not_configured" : out?.codice || "unavailable", out?.messaggio);
      return out; // { esito: "creato", password } | { esito: "invitato" } | { esito: "esistente" }
    },
    async rinominaCliente(nome) {
      ok(await sb.from("clienti").update({ nome }).eq("id", cid()));
      await caricaClienti(); return attuale;
    },
    async nuovoCliente(nome) {
      const c = ok(await sb.from("clienti").insert({ nome }).select("id,nome").single());
      await caricaClienti(); return c;
    },
  };
  function cambiaCliente(id) {
    if (!clienti.some(c => c.id === id) || id === cid()) return;
    lsSet(SCELTO, id); history.replaceState(null, "", location.pathname + location.search); location.reload();
  }

  window.Backend = {
    ready, configured, isTauri,
    scope: () => scope, pendingCount: () => pending.length,
    revision: (name,id) => col(name).revisions.get(id) || null,
    use: name => ({ db, sample, downloads })[name] || null,
    user, logout, updateProfile, changePassword, exportAll, importAll, registro,
    server: () => cfg.supabaseUrl,
    /* piu' clienti e ruoli */
    multiCliente: () => !legacy && !!attuale,
    cliente: () => attuale ? { ...attuale } : null,
    clienti: () => clienti.map(c => ({ ...c })),
    ruolo: () => legacy || !attuale ? "responsabile" : attuale.ruolo,
    puo: azione => {
      const r = legacy || !attuale ? "responsabile" : attuale.ruolo;
      const ammessi = { salvare: ["amministratore", "responsabile", "rilevatore"], eliminare: ["amministratore", "responsabile"], utenti: ["amministratore", "responsabile"], importare: ["amministratore", "responsabile"], clienti: ["amministratore"] }[azione] || [];
      return ammessi.includes(r) && (azione !== "utenti" && azione !== "clienti" || !legacy);
    },
    nomiRuoli: RUOLI,
    cambiaCliente, gestione,
  };
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", boot); else boot();
  syncBadge();
  if (navigator.onLine) ready.then(ok => ok && flushPending());
  // registro errori dell'app: dopo l'accesso gli errori vanno nella tabella "errori" dello stesso server (js/monitor.js)
  ready.then(ok => ok && window.Monitor?.collega(async righe => { const { error } = await sb.from("errori").insert(righe); if (error) throw error; }));
})();
