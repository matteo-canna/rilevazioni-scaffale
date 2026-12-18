/* Backend finto per i test automatici: sostituisce web/js/backend.js.
   Stessa interfaccia di window.Backend, ma tutto in memoria, senza login e senza rete.
   I test lo preparano con window.__TEST__ (vedi tests/e2e/aiuti.mjs):
     dati:     [{ collection, id, data }]  documenti iniziali (stessa forma del backup completo)
     foto:     risposta che l'"analisi foto" restituisce, oppure { errore: "codice" };
               con un elenco, una risposta per ogni richiesta (l'ultima si ripete)
     utente:   { email, user_metadata }
     modifiche: voci del registro modifiche [{ id, quando, email, azione, collezione, documento_id, descrizione, prima, dopo }]
   Quello che l'app fa resta leggibile dai test in window.__TEST__.registro. */
(function () {
  "use strict";
  const T = window.__TEST__ || (window.__TEST__ = {});
  const reg = T.registro = { scritture: [], analisi: [], download: [], errori: [] };
  const cols = new Map();
  for (const d of T.dati || []) {
    if (!cols.has(d.collection)) cols.set(d.collection, { docs: new Map(), listeners: new Set() });
    cols.get(d.collection).docs.set(String(d.id), structuredClone(d.data));
  }
  const col = n => { if (!cols.has(n)) cols.set(n, { docs: new Map(), listeners: new Set() }); return cols.get(n); };
  const snap = c => ({ docs: [...c.docs].map(([id, d]) => ({ id, data: () => structuredClone(d) })), metadata: { fromCache: false } });
  const emit = c => { for (const l of c.listeners) queueMicrotask(() => l(snap(c))); };
  const err = (code, message) => Object.assign(new Error(message || code), { code });

  const db = {
    collection(name) {
      const c = col(name);
      return {
        onSnapshot(next) { c.listeners.add(next); queueMicrotask(() => next(snap(c))); return () => c.listeners.delete(next); },
        doc(id) {
          return {
            async set(data) {
              if (T.scritturaNegata) throw err("invalid_argument", "permesso negato");
              const v = JSON.parse(JSON.stringify(data)); c.docs.set(String(id), v); reg.scritture.push({ op: "set", col: name, id: String(id), data: v }); emit(c);
            },
            async delete() { c.docs.delete(String(id)); reg.scritture.push({ op: "delete", col: name, id: String(id) }); emit(c); },
          };
        },
      };
    },
  };

  const sample = {
    limits: async () => ({ images: { maxCount: 2, mediaTypes: ["image/jpeg", "image/png", "image/webp"], maxInputBytes: 3.5e6, maxEdge: 1568 } }),
    async json(prompt, { images = [] } = {}) {
      reg.analisi.push({ prompt, foto: images.length });
      await new Promise(r => setTimeout(r, 30));
      const i = reg.analisi.length - 1;
      const r = Array.isArray(T.foto) ? T.foto[Math.min(i, T.foto.length - 1)] : T.foto;
      if (r?.errore) throw err(r.errore);
      return structuredClone(r ?? { righe: [], osservazioni: [] });
    },
  };

  const downloads = {
    async save({ filename, data }) {
      const blob = data instanceof Blob ? data : new Blob([data]);
      reg.download.push({ filename, size: blob.size, blob });
    },
  };

  const utente = T.utente || { email: "test@esempio.it", user_metadata: { nome: "Prova" } };
  // più clienti e ruoli: per provare la sola lettura usare datiTest { ruolo: "lettura" }
  const CLIENTE = { id: "00000000-0000-0000-0000-000000000001", nome: "Cliente di prova", ruolo: T.ruolo || "responsabile", ...(T.cliente || {}) };
  const PERMESSI = { salvare: ["amministratore", "responsabile", "rilevatore"], eliminare: ["amministratore", "responsabile"], utenti: ["amministratore", "responsabile"], importare: ["amministratore", "responsabile"], clienti: ["amministratore"] };
  window.Backend = {
    scope: () => "test", revision: () => null, pendingCount: () => 0,
    ready: (async () => { await window.Avvio; return true; })(),
    configured: true, isTauri: false,
    use: name => ({ db, sample, downloads })[name] || null,
    user: async () => utente,
    logout: async () => { T.uscito = true; },
    updateProfile: async dati => Object.assign(utente.user_metadata, dati),
    changePassword: async () => {},
    exportAll: async () => [...cols].flatMap(([collection, c]) => [...c.docs].map(([id, data]) => ({ collection, id, data: structuredClone(data) }))),
    importAll: async docs => { let n = 0; for (const d of docs) if (d?.collection && d.id && d.data) { col(d.collection).docs.set(String(d.id), d.data); n++; } for (const c of cols.values()) emit(c); return n; },
    server: () => "https://server-di-prova.esempio.it",
    // registro modifiche (GDPR): voci da window.__TEST__.modifiche, la più recente prima; { registroSpento: true } = script non eseguito
    async registro({ prima = null, limite = 50, id = null } = {}) {
      if (T.registroSpento) throw err("not_configured");
      const voci = [...(T.modifiche || [])].sort((a, b) => b.id - a.id);
      if (id) return voci.filter(v => v.id === id).map(v => structuredClone(v));
      return voci.filter(v => !prima || v.id < prima).slice(0, limite).map(({ prima: _p, dopo: _d, ...v }) => v);
    },
    // funzioni che altre parti dell'app possono aspettarsi (più clienti, ruoli)
    multiCliente: () => !!T.multiCliente,
    cliente: () => ({ ...CLIENTE }),
    clienti: () => (T.clienti || [CLIENTE]).map(c => ({ ...c })),
    ruolo: () => CLIENTE.ruolo,
    puo: azione => (PERMESSI[azione] || []).includes(CLIENTE.ruolo),
    nomiRuoli: { amministratore: "Amministratore", responsabile: "Responsabile", rilevatore: "Rilevatore", lettura: "Sola lettura" },
    cambiaCliente: async id => { Object.assign(CLIENTE, (T.clienti || []).find(c => c.id === id) || {}); },
    gestione: {
      membri: async () => structuredClone(T.membri || [{ email: utente.email, nome: "Prova", ruolo: CLIENTE.ruolo }]),
      aggiungi: async m => { (T.membri ||= []).push(m); },
      cambiaRuolo: async (email, ruolo) => { const m = (T.membri || []).find(x => x.email === email); if (m) m.ruolo = ruolo; },
      rimuovi: async email => { T.membri = (T.membri || []).filter(x => x.email !== email); },
      creaAccesso: async () => ({ ok: true }),
    },
  };
  // il registro errori dell'app scrive qui invece che sul server
  window.Backend.ready.then(() => window.Monitor?.collega(async righe => { reg.errori.push(...righe); }));
})();
