/* Client Supabase finto: sostituisce web/vendor/supabase.js per provare il vero backend.js
   (accesso, utenti non autorizzati, cache, coda delle modifiche senza rete, registro errori).
   Stato e comandi in window.__SB__: { sessione, autorizzato, rete, righe, chiamate }. */
(function () {
  "use strict";
  const S = window.__SB__ = Object.assign({ sessione: null, autorizzato: true, rete: true, righe: {}, chiamate: [], ascolti: [] }, window.__SB_INIZIO__ || {});
  const rete = () => { if (!S.rete) throw new TypeError("Failed to fetch"); };
  const tab = n => (S.righe[n] ||= []);
  function query(tabella) {
    const filtri = [];
    let azione = "select", valori = null;
    const q = {
      select() { return q; }, order() { return q; },
      in(c, v) { filtri.push([c, v]); return q; },
      eq(c, v) { filtri.push([c, v]); return q; },
      range(a, b) { q._range = [a, b]; return q; },
      insert(v) { azione = "insert"; valori = [].concat(v); return q; },
      upsert(v) { azione = "upsert"; valori = [].concat(v); return q; },
      update(v) { azione = "update"; valori = [v]; return q; },
      delete() { azione = "delete"; return q; },
      then(ok, ko) { return Promise.resolve().then(esegui).then(ok, ko); },
    };
    const passa = r => filtri.every(([c, v]) => Array.isArray(v) ? v.includes(r[c]) : r[c] === v);
    async function esegui() {
      S.chiamate.push({ tabella, azione, valori, filtri });
      try { rete(); } catch (e) { throw e; }
      if (!S.autorizzato && tabella !== "errori") return { data: null, error: { code: "42501", message: "new row violates row-level security policy" } };
      const t = tab(tabella);
      if (azione === "select") { const r = t.filter(passa); return { data: q._range ? r.slice(q._range[0], q._range[1] + 1) : r, error: null }; }
      if (tabella === "documenti") {
        if (S.rifiuta && valori?.[0]?.id === S.rifiuta) return {error:{code:"42501"}};
        if (azione === "insert") {
          if (t.some(r => r.id === valori[0].id && r.collezione === valori[0].collezione && r.cliente_id === valori[0].cliente_id)) return {error:{code:"23505"}};
          const row = {...valori[0], aggiornato:crypto.randomUUID()};
          t.push(row); return {data:[row]};
        }
        if (azione === "update" || azione === "delete") {
          const rows = t.filter(passa);
          if (azione === "delete") S.righe[tabella] = t.filter(r => !passa(r));
          else rows.forEach(r => Object.assign(r,valori[0],{aggiornato:crypto.randomUUID()}));
          return {data:rows};
        }
      }
      if (azione === "insert") { t.push(...valori); return { data: null, error: null }; }
      if (azione === "upsert") { for (const v of valori) { const i = t.findIndex(r => r.collezione === v.collezione && r.id === v.id); if (i >= 0) t[i] = v; else t.push(v); } return { data: null, error: null }; }
      if (azione === "delete") { S.righe[tabella] = t.filter(r => !passa(r)); return { data: null, error: null }; }
    }
    return q;
  }
  const ascoltatori = [];
  const auth = {
    async getSession() { return { data: { session: S.sessione } }; },
    onAuthStateChange(fn) { ascoltatori.push(fn); return { data: { subscription: { unsubscribe() {} } } }; },
    async signInWithPassword({ email, password }) {
      if (password !== "giusta") return { error: { message: "Invalid login credentials" } };
      S.sessione = { access_token: "t", user: { id: "u1", email, user_metadata: {} } };
      ascoltatori.forEach(f => f("SIGNED_IN", S.sessione)); return { error: null };
    },
    async signOut() { S.sessione = null; ascoltatori.forEach(f => f("SIGNED_OUT", null)); return { error: null }; },
    async updateUser() { return { data: { user: S.sessione?.user }, error: null }; },
    async resetPasswordForEmail() { return { error: null }; },
  };
  window.supabase = {
    createClient: () => ({
      auth,
      from: query,
      async rpc(nome) { S.chiamate.push({ rpc: nome }); if (!S.rete) return { data: null, error: { message: "Failed to fetch" } }; if (nome === "autorizzato") return { data: S.autorizzato, error: null };
        if (nome === "ping") return { data: "ok", error: null };
        if (S.rpc && nome in S.rpc) return { data: S.rpc[nome], error: null };
        return { data: null, error: { code: "PGRST202", message: `Could not find the function public.${nome}` } }; },
      channel() { const c = { on() { return c; }, subscribe(cb) { setTimeout(() => cb(S.rete ? "SUBSCRIBED" : "CHANNEL_ERROR"), 0); return c; } }; return c; },
      removeChannel() {},
    }),
  };
})();
