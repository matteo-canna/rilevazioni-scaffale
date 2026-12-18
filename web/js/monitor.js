/* Rilevazioni Scaffale - registro degli errori.
   Raccoglie gli errori dell'app (eccezioni, promesse rifiutate, console.error) e li salva nella
   tabella "errori" dello stesso server dati: nessun servizio esterno, i dati restano privati
   e si spostano insieme al resto quando si passa al server privato.
   - Le email nei messaggi vengono oscurate.
   - Messaggi uguali si registrano una volta sola per sessione, al massimo 30 per sessione.
   - Senza rete restano sul dispositivo (al massimo 50) e partono al collegamento successivo.
   backend.js chiama Monitor.collega(invia) dopo l'accesso. */
(function () {
  "use strict";
  const MAX_SESSIONE = 30, MAX_CODA = 50;
  let key;
  const ESTENSIONE = /(chrome|moz|safari|safari-web|ms-browser)-extension:\/\//i;
  const IGNORA = [/^Script error\.?$/i, /ResizeObserver loop/i, ESTENSIONE, /AbortError/i];
  // errori nati in un'estensione del browser (traduttori, password manager...): non sono dell'app
  const daEstensione = d => [d?.file, String(d?.stack || "").split("\n").find(r => /:\d+:\d+\)?\s*$/.test(r))].some(x => ESTENSIONE.test(x || ""));
  let coda = [];

  const visti = new Set();
  let invia = null, contati = 0, inInvio = false, versione = null;

  const taglia = (s, n) => { s = String(s ?? ""); return s.length > n ? s.slice(0, n - 1) + "…" : s; };
  const pulisci = s => taglia(s, 4000).replace(/[\w.+-]+@[\w-]+\.[\w.-]+/g, "[email]");
  const salva = () => { if (!key) return; try { localStorage.setItem(key, JSON.stringify(coda.slice(-MAX_CODA))); } catch {} };
  const testo = x => x instanceof Error ? x.message : typeof x === "string" ? x : (() => { try { return JSON.stringify(x); } catch { return String(x); } })();

  function registra(tipo, messaggio, dettagli) {
    const m = pulisci(messaggio || "Errore senza messaggio");
    if (IGNORA.some(r => r.test(m)) || daEstensione(dettagli) || inInvio) return;
    const chiave = tipo + "|" + m;
    if (visti.has(chiave) || contati >= MAX_SESSIONE) return;
    visti.add(chiave); contati++;
    const d = {};
    for (const [k, v] of Object.entries(dettagli || {})) if (v != null && v !== "") d[k] = typeof v === "string" ? pulisci(v) : v;
    coda.push({
      origine: window.__TAURI__ ? "desktop" : "web",
      tipo: taglia(tipo, 40),
      messaggio: taglia(m, 1000),
      dettagli: d,
      pagina: /^#(home|archivio|rileva|account|negozi|analisi|impostazioni|listino)$/.test(location.hash) ? location.hash : "#home",
      versione: versione || localStorage.getItem("ril-versione") || null,
      agente: taglia(navigator.userAgent, 400),
      quando: new Date().toISOString(),
    });
    salva();
    setTimeout(svuota, 0);
  }

  async function svuota() {
    if (!invia || inInvio || !coda.length || !navigator.onLine) return;
    inInvio = true;
    const lotto = coda.slice(0, 20);
    try {
      await invia(lotto.map(({ quando, ...r }) => ({ ...r, dettagli: { ...r.dettagli, sul_dispositivo: quando } })));
      coda = coda.slice(lotto.length); salva();
    } catch { /* si riprova al prossimo errore o al prossimo collegamento */ }
    finally { inInvio = false; }
    if (coda.length && invia) setTimeout(svuota, 2000);
  }

  addEventListener("error", e => {
    if (e.target && e.target !== window && (e.target.src || e.target.href)) return; // immagini o file non caricati
    registra("errore", e.message, { stack: e.error?.stack, file: e.filename, riga: e.lineno, colonna: e.colno });
  });
  addEventListener("unhandledrejection", e => registra("promessa", testo(e.reason), { stack: e.reason?.stack }));
  addEventListener("online", () => svuota());
  const consoleError = console.error.bind(console);
  console.error = (...args) => { consoleError(...args); registra("console", args.map(testo).join(" "), { stack: args.find(a => a instanceof Error)?.stack }); };

  window.Monitor = {
    /** fn(righe) salva le righe sul server; deve lanciare un errore se non ci riesce */
    collega(fn) {
      if (!key && window.Backend?.scope?.()) {
        key = window.Backend.scope() + ":errori";
        try {
          const saved = JSON.parse(localStorage.getItem(key));
          if (Array.isArray(saved)) coda = [...saved,...coda].slice(-MAX_CODA);
        } catch { /* mantiene gli eventi raccolti in memoria */ }
        salva();
      }
      invia = fn; svuota();
    },
    imposta(info) { if (info?.versione) versione = String(info.versione); },
    registra: (tipo, messaggio, dettagli) => registra(tipo || "segnalazione", messaggio, dettagli),
    inAttesa: () => coda.length,
  };
})();
