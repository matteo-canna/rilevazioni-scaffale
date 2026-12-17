# Rilevazioni Scaffale: guida all'attivazione

Un solo codice, tre modi di usarlo, stessi dati ovunque:

- **App per Mac e Windows** (Tauri): installer `.dmg` e `.exe`.
- **Web app per iPhone** (PWA): si apre da Safari e si aggiunge alla schermata Home come un'app.
- **Server dati Supabase**: login, archivio sincronizzato in tempo reale, funzione per l'analisi foto con la Claude API.

Tutto è open source. Per passare in futuro a un server vostro si installa Supabase sul server e si cambiano due righe di `web/config.js` (sezione 8).

Tempo totale: circa 45 minuti la prima volta.

---

## 1. Repository GitHub privato

Il codice è nel repository GitHub `matteo-canna/rilevazioni-scaffale`. Serve per creare gli installer Mac/Windows e per pubblicare la web app.

## 2. Progetto Supabase (gratuito)

1. Vai su [supabase.com](https://supabase.com), crea un account e poi **New project**.
   - Region: **Central EU (Frankfurt)**, così i dati restano in UE.
   - Database password: generala e salvala nel tuo gestore password.
2. **SQL Editor > New query**: incolla tutto il file `supabase/migrations/20261217000000_init.sql` e premi **Run**.
3. **Authentication > Sign In / Providers**: disattiva **Allow new users to sign up**. Così nessuno può registrarsi da solo.
4. **Authentication > Users > Add user > Create new user**: crea l'utente del cliente (email + password, spunta *Auto Confirm User*). Se vuoi entrare anche tu, crea anche il tuo.
5. Di nuovo nel **SQL Editor**, autorizza quelle email (solo queste potranno leggere e scrivere i dati):
   ```sql
   insert into utenti_autorizzati (email, nome) values
     ('email-del-cliente@esempio.it', 'Cliente'),
     ('tua-email@esempio.it', 'Matteo');
   ```
6. **Project Settings > API**: copia **Project URL** e la chiave **anon / publishable**. Vanno in `web/config.js`. Non sono segrete: i dati sono protetti dal login e dalle regole del database.

## 3. Claude API per l'analisi delle foto

È l'unica parte a pagamento, a consumo.

1. Vai su [console.anthropic.com](https://console.anthropic.com), crea l'account, in **Billing** ricarica il minimo (5 $) e imposta un **limite di spesa mensile** (es. 10 $).
2. **API Keys > Create key**. Copiala: si vede una volta sola.
3. In Supabase, **Edge Functions > Deploy a new function > Via editor**:
   - nome: `analizza-foto`
   - incolla il contenuto di `supabase/functions/analizza-foto/index.ts` e premi **Deploy**.
4. **Edge Functions > Secrets**: aggiungi `ANTHROPIC_API_KEY` con la chiave del punto 2.
   - Facoltativo: `MODELLO` per scegliere il modello. Predefinito `claude-opus-5-5`; con `claude-sonnet-5-5` costa circa la metà ed è più veloce; con `claude-haiku-5-5` costa molto meno ma legge peggio i cartellini difficili.

La chiave resta solo sul server: l'app non la vede mai. La funzione risponde solo agli utenti autorizzati al punto 2.5.

## 4. Web app (iPhone e qualsiasi browser)

La web app è pubblicata gratis con **GitHub Pages** (repository pubblico: il codice è visibile, i dati restano protetti dal login).

- Indirizzo: https://matteo-canna.github.io/rilevazioni-scaffale/
- Ogni modifica alla cartella `web/` la ripubblica da sola (workflow **Web app**).
- In Supabase, **Authentication > URL Configuration > Site URL** deve essere questo indirizzo (serve per il link "password dimenticata").
- Sull'iPhone: apri l'indirizzo in **Safari** > tasto **Condividi** > **Aggiungi alla schermata Home**.

## 5. App per Mac e Windows

1. Scarica l'ultima versione da **Releases** (ultima: https://github.com/matteo-canna/rilevazioni-scaffale/releases/latest): `Rilevazioni.Scaffale_x.y.z_universal.dmg` (Mac) o `..._x64-setup.exe` (Windows).
2. Al primo avvio compare un avviso perché l'app non ha una firma digitale a pagamento:
   - **Mac**: tasto destro sull'app > **Apri** > **Apri**. In alternativa *Impostazioni di Sistema > Privacy e sicurezza > Apri comunque*.
   - **Windows**: **Ulteriori informazioni > Esegui comunque**.

   La firma (Apple 99 $/anno, Windows a pagamento) si può aggiungere più avanti senza cambiare il codice.

### Aggiornamenti automatici

All'avvio l'app mostra una schermata di caricamento e controlla se c'è una versione nuova:
- **Mac/Windows** (dalla 1.1.0): se c'è, la scarica, la installa e si riavvia da sola già aggiornata. Senza internet parte con la versione installata.
- **Web app/iPhone**: confronta `web/version.json`; se è cambiata ricarica i file e si apre aggiornata.

Per pubblicare una nuova versione:
1. `npm run versione -- 1.2.0` (aggiorna il numero ovunque).
2. Commit e push su `main`: il workflow **Desktop** crea la release `v1.2.0` con gli installer e `latest.json` firmato; il workflow **Web app** ripubblica la web app.

Gli aggiornamenti sono firmati: la chiave privata è nel secret `TAURI_SIGNING_PRIVATE_KEY` del repository e nel file che Matteo conserva sul suo Mac. **Non perderla e non condividerla**: senza quella chiave le app installate non accettano più aggiornamenti (andrebbero reinstallate a mano con una chiave nuova). La chiave pubblica corrispondente è in `src-tauri/tauri.conf.json`.

## 6. Portare i dati del prototipo

1. Apri l'app (web o desktop) ed entra con l'account del cliente.
2. **Impostazioni (Prodotti) > Account e dati > Importa backup…** e scegli il file `export-artefatto-2026-12-17.json`.
3. Compaiono le 67 rilevazioni (1.859 righe) e l'anagrafica di 430 nomi con le eccezioni.

## 7. Tenere attivo il piano gratuito

Supabase gratuito mette in pausa il progetto dopo 7 giorni senza uso. Il workflow **Tieni attivo Supabase** nel repository fa una piccola richiesta ogni 3 giorni, appena `web/config.js` è compilato. Se il progetto venisse comunque messo in pausa, si riattiva dal pannello Supabase con **Restore project**: i dati non si perdono.

Limiti del piano gratuito da tenere d'occhio: 500 MB di database (oggi l'archivio occupa circa 1 MB), backup automatici non inclusi. Per sicurezza, scarica ogni tanto **Impostazioni > Scarica backup completo**.

## 8. Passare al vostro server privato

1. Installate Supabase sul server con Docker seguendo la guida ufficiale *Self-Hosting with Docker* (minimo 4 GB di RAM).
2. Eseguite lo stesso file `supabase/migrations/20261217000000_init.sql`, create gli utenti e compilate `utenti_autorizzati` come nella sezione 2.
3. Pubblicate la funzione `analizza-foto` con il segreto `ANTHROPIC_API_KEY`.
4. Dalla vecchia installazione: **Scarica backup completo**. Nella nuova: **Importa backup…**.
5. Cambiate `supabaseUrl` e `supabaseAnonKey` in `web/config.js`, ripubblicate la web app e rigenerate gli installer desktop.

Il codice dell'app non cambia.

---

## Listino del cliente e codici a barre

**Listino** (Archivio > Listino): importa l'Excel o il CSV del cliente. L'app riconosce da sola le colonne (prodotto, EAN, codice, peso, produttore, marchio, costo, costo net net, sconto promo, margine ipotetico, prezzo consigliato, IVA) e le fa controllare prima di salvare; va bene anche il file Rilevazioni con le colonne dei costi, oppure "Crea dai costi già inseriti". Il listino vale per tutte le rilevazioni: dove una riga non ha il costo scritto, margini ed Excel usano quello del listino. La pagina mostra il margine delle insegne e il prezzo dei prodotti del cliente rispetto ai concorrenti sullo stesso scaffale (€/kg), per insegna e per prodotto, con export Excel. Un prodotto del listino si riconosce dall'EAN oppure da nome in anagrafica + peso + produttore (+ marchio). L'import precedente resta salvato e si può ripristinare.

**Codici a barre**: la fotocamera dell'app legge gli EAN mentre scatti (anche a raffica) e li allega alla foto; anche le foto scelte dalla galleria vengono lette. I codici letti vanno a Claude come dato sicuro e riconoscono il prodotto dall'archivio EAN o dal listino. Il pulsante "Codice a barre" apre uno scanner per aggiungere un prodotto scrivendo solo il prezzo; senza fotocamera si può scrivere il codice o usare un lettore USB. Il lettore funziona senza rete (ZXing in `web/vendor/`).

## Come è fatto (per chi mette mano al codice)

| Cartella | Contenuto |
|---|---|
| `web/` | L'app: `index.html` (interfaccia, uguale al prototipo), `js/backend.js` (login, sincronizzazione, cache offline, analisi foto, download), `config.js`, PWA (`manifest.webmanifest`, `sw.js`), librerie in `vendor/` |
| `src-tauri/` | Involucro desktop Tauri 2: apre `web/` in una finestra nativa e salva Excel/PDF con la finestra "Salva con nome" |
| `supabase/migrations/` | Schema del database: tabella `documenti` (collezioni `rilevazioni`, `config`, `ean`) con accesso solo agli utenti autorizzati |
| `supabase/functions/analizza-foto/` | Funzione server che chiama la Claude API |
| `.github/workflows/` | Build installer Mac/Windows e controllo anti-pausa |

Senza rete l'app mostra i dati salvati sul dispositivo e mette in coda le modifiche ("N modifiche in attesa di rete"), che partono appena torna la connessione. L'analisi delle foto invece richiede la rete.

Prova in locale: `npx supabase start` (serve Docker), poi `npm run web:serve` e `npm run desktop:dev`.
