# Note per chi lavora sul codice (persone o Claude)

- Interfaccia e messaggi in italiano, rivolti a un utente non tecnico.
- Il repository è pubblico (GitHub Pages): **mai** dati veri del cliente, chiavi o password nei file.
  I dati di prova in `tests/dati/` sono inventati.
- Prima di aprire una PR: `npm test` (controlli + interfaccia). Se tocchi il database: `npm run test:db`;
  se tocchi `supabase/functions/`: `npm run test:funzioni`. Il workflow **Test** li rilancia tutti.
- Ogni funzione nuova ha il suo test:
  - interfaccia: un file in `tests/e2e/` che usa `aiuti.mjs` (backend finto, nessun errore JavaScript ammesso);
    se aggiungi metodi a `window.Backend`, aggiungili anche a `tests/e2e/backend-finto.js`;
  - database: un file `supabase/tests/*_test.sql` (pgTAP); `privacy_test.sql` controlla già che nessuna
    tabella di `public` sia leggibile senza accesso o da utenti non autorizzati;
  - funzioni server: un `index.test.ts` accanto alla funzione (vedi `analizza-foto`).
- Nuovi file in `web/js/`: caricarli da `index.html` e aggiungerli a `FILES` in `web/sw.js` (lo controlla `npm run controlli`).
- Migrazioni: nuovo file `supabase/migrations/AAAAMMGGhhmmss_nome.sql`, mai modificare quelle già pubblicate.
  Devono funzionare sia su Supabase cloud sia sul server privato (`server/installa.sh` le applica in ordine).
- Errori: non nasconderli. `console.error` e le eccezioni finiscono nel registro errori (`web/js/monitor.js`).

## Rami condivisi

- La versione stabile è su `main`. Per lo sviluppo usare `claude/sviluppo` con Claude e `codex/sviluppo` con Codex.
- Prima di lavorare aggiornare i riferimenti e integrare le novità di main nel proprio ramo. Conservare il lavoro in corso degli altri.
- Aprire una pull request verso main e attendere test e verifiche del server interessato. Concordare il numero di versione solo dopo aver verificato tag e modifiche concorrenti.
- Aggiornare le versioni con `npm run versione -- X.Y.Z`. Per gli aggiornamenti desktop eseguire anche `node --test tests/release.test.mjs`.
