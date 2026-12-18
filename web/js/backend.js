/* Rilevazioni Scaffale - collegamento al server dati (Supabase).
   Espone window.Backend con tre servizi usati dall'app:
   - db:        collezioni di documenti JSON sincronizzate in tempo reale (stessa forma del prototipo)
   - sample:    analisi foto con Claude, tramite la funzione server "analizza-foto"
   - downloads: salvataggio di Excel/PDF (browser, iPhone, app desktop Tauri)
   Gestisce anche login, cache locale per lavorare senza rete e coda delle modifiche non ancora inviate. */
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

  /* ---------------- avvio e sessione ---------------- */
  let resolveReady; const ready = new Promise(r => resolveReady = r);
  let started = false;
  async function afterLogin() {
    const { data, error } = await sb.rpc("autorizzato");
    if (!error && data === false) {
      message("Account non abilitato", "Questo account non è tra gli utenti autorizzati. Chiedi a chi gestisce l'app di aggiungerlo.",
        h("button", { text: "Esci", onclick: () => logout() }));
      return;
    }
    // senza rete (error) si entra comunque con i dati in cache
    gate(null);
    if (!started) { started = true; resolveReady(true); }
  }
  async function boot() {
    await window.Avvio; // schermata di avvio e controllo aggiornamenti
    if (!configured) { message("App da configurare", "Inserisci l'indirizzo e la chiave del server dati nel file config.js."); resolveReady(false); return; }
    sb.auth.onAuthStateChange((event, session) => {
      if (event === "PASSWORD_RECOVERY") { recovering = true; newPasswordForm(); return; }
      if (event === "SIGNED_IN" && session && !recovering) afterLogin();
      if (event === "SIGNED_OUT") { if (started) location.reload(); else loginForm(); }
      if (event === "TOKEN_REFRESHED") resubscribeAll();
    });
    const { data } = await sb.auth.getSession();
    if (recovering) { if (data.session) newPasswordForm(); return; }
    if (data.session) afterLogin(); else loginForm();
  }
  async function logout() {
    for (const k of Object.keys(localStorage)) if (k.startsWith("ril-cache:")) localStorage.removeItem(k);
    await sb.auth.signOut();
  }
  async function user() { const { data } = await sb.auth.getSession(); return data.session?.user || null; }
  async function updateProfile(dati) { const { data, error } = await sb.auth.updateUser({ data: dati }); if (error) throw error; return data.user; }
  async function changePassword(password) { const { error } = await sb.auth.updateUser({ password }); if (error) throw error; }

  /* ---------------- database: collezioni sincronizzate ---------------- */
  const cols = new Map();      // nome -> { docs: Map(id -> dati), listeners: Set, live: bool }
  let channel = null;
  const PENDING = "ril-pending";
  let pending = lsGet(PENDING) || [];

  function col(name) {
    let c = cols.get(name);
    if (!c) {
      const cached = lsGet("ril-cache:" + name);
      c = { name, docs: new Map(cached ? Object.entries(cached) : []), listeners: new Set(), live: false, hasCache: !!cached };
      cols.set(name, c);
    }
    return c;
  }
  function persist(c) { lsSet("ril-cache:" + c.name, Object.fromEntries(c.docs)); }
  function emit(c) {
    const docs = [...c.docs].map(([id, d]) => ({ id, data: () => structuredClone(d) }));
    const snap = { docs, metadata: { fromCache: !c.live } };
    for (const l of c.listeners) try { l.next(snap); } catch (e) { console.error(e); }
  }
  function applyPendingTo(c) {
    for (const p of pending) if (p.col === c.name) { if (p.op === "set") c.docs.set(p.id, p.data); else c.docs.delete(p.id); }
  }

  async function fetchCol(c) {
    const all = new Map();
    for (let from = 0; ; from += 1000) {
      const { data, error } = await sb.from(TABLE).select("id,dati").eq("collezione", c.name).order("id").range(from, from + 999);
      if (error) throw error;
      for (const r of data) all.set(r.id, r.dati);
      if (data.length < 1000) break;
    }
    c.docs = all; applyPendingTo(c); c.live = true; persist(c); emit(c);
  }
  function refreshAll() {
    for (const c of cols.values()) if (c.listeners.size) fetchCol(c).catch(e => { for (const l of c.listeners) l.error?.(e); });
  }
  function resubscribeAll() {
    if (!sb) return;
    if (channel) { sb.removeChannel(channel); channel = null; }
    channel = sb.channel("documenti-live")
      .on("postgres_changes", { event: "*", schema: "public", table: TABLE }, payload => {
        const row = payload.eventType === "DELETE" ? payload.old : payload.new;
        const c = cols.get(row?.collezione); if (!c) return;
        if (payload.eventType === "DELETE") c.docs.delete(row.id); else c.docs.set(row.id, row.dati);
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
    if (!b) { b = h("div", { id: "bk-sync", role: "status" }); document.body.append(b); }
    b.textContent = pending.length === 1 ? "1 modifica in attesa di rete" : pending.length + " modifiche in attesa di rete";
  }
  const isNetErr = e => !navigator.onLine || e instanceof TypeError || /fetch|network|Failed to/i.test(String(e?.message || e));
  async function send(p) {
    const q = sb.from(TABLE);
    const { error } = p.op === "set"
      ? await q.upsert({ collezione: p.col, id: p.id, dati: p.data }, { onConflict: "collezione,id" })
      : await q.delete().eq("collezione", p.col).eq("id", p.id);
    if (error) throw error;
  }
  let flushing = false;
  async function flushPending() {
    if (flushing || !pending.length) return; flushing = true;
    try {
      while (pending.length) {
        try { await send(pending[0]); } catch (e) { if (isNetErr(e)) break; console.error("Modifica scartata dal server", e); }
        pending.shift(); lsSet(PENDING, pending); syncBadge();
      }
    } finally { flushing = false; }
  }
  async function write(p) {
    const c = col(p.col);
    try { await send(p); }
    catch (e) {
      if (!isNetErr(e)) {
        if (e?.code === "42501" || /row-level security/i.test(e?.message || "")) throw err("invalid_argument", "permesso negato");
        throw err("unavailable", e?.message);
      }
      pending.push(p); lsSet(PENDING, pending); syncBadge();
    }
    if (p.op === "set") c.docs.set(p.id, p.data); else c.docs.delete(p.id);
    persist(c); emit(c);
  }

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
            set: data => write({ col: name, id: String(id), op: "set", data: JSON.parse(JSON.stringify(data)) }),
            delete: () => write({ col: name, id: String(id), op: "delete" }),
          };
        },
      };
    },
  };

  /* backup completo (per spostare i dati su un altro server) */
  async function exportAll() {
    const out = [];
    for (let from = 0; ; from += 1000) {
      const { data, error } = await sb.from(TABLE).select("collezione,id,dati").order("collezione").order("id").range(from, from + 999);
      if (error) throw error;
      out.push(...data.map(r => ({ collection: r.collezione, id: r.id, data: r.dati })));
      if (data.length < 1000) break;
    }
    return out;
  }
  async function importAll(docs) {
    const rows = docs.filter(d => d && d.collection && d.id && d.data).map(d => ({ collezione: String(d.collection), id: String(d.id), dati: d.data }));
    for (let i = 0; i < rows.length; i += 200) {
      const { error } = await sb.from(TABLE).upsert(rows.slice(i, i + 200), { onConflict: "collezione,id" });
      if (error) throw error;
    }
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

  window.Backend = {
    ready, configured, isTauri,
    use: name => ({ db, sample, downloads })[name] || null,
    user, logout, updateProfile, changePassword, exportAll, importAll, registro,
    server: () => cfg.supabaseUrl,
  };
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", boot); else boot();
  syncBadge();
  if (navigator.onLine) ready.then(ok => ok && flushPending());
  // registro errori dell'app: dopo l'accesso gli errori vanno nella tabella "errori" dello stesso server (js/monitor.js)
  ready.then(ok => ok && window.Monitor?.collega(async righe => { const { error } = await sb.from("errori").insert(righe); if (error) throw error; }));
})();
