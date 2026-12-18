# Rilevazioni Scaffale: guida all'attivazione

Un solo codice, tre modi di usarlo, stessi dati ovunque:

- **App per Mac e Windows** (Tauri): installer `.dmg` e `.exe`.
- **Web app per iPhone** (PWA): si apre da Safari e si aggiunge alla schermata Home come un'app.
- **Server dati Supabase**: login, archivio sincronizzato in tempo reale, funzione per l'analisi foto con la Gemini API o la Claude API.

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
5. Di nuovo nel **SQL Editor**, autorizza quelle email (diventeranno i responsabili del primo cliente con la sezione 2bis):
   ```sql
   insert into utenti_autorizzati (email, nome) values
     ('email-del-cliente@esempio.it', 'Cliente'),
     ('tua-email@esempio.it', 'Matteo');
   ```
6. **Project Settings > API**: copia **Project URL** e la chiave **anon / publishable**. Vanno in `web/config.js`. Non sono segrete: i dati sono protetti dal login e dalle regole del database.

### 2bis. Clienti, utenti e ruoli

Dopo il file `init.sql` (e prima di eventuali script successivi), nello stesso modo esegui anche `supabase/migrations/20261218000000_clienti_ruoli.sql`. Crea:

- **clienti**: ogni azienda vede solo i propri dati. Le rilevazioni già presenti finiscono nel cliente "Cliente principale" (si rinomina dall'app).
- **membri**: chi entra in un cliente e con quale ruolo. Le email di `utenti_autorizzati` diventano *responsabili* del cliente principale.
- **amministratori**: chi gestisce tutta la piattaforma (crea clienti ed entra in tutti). Aggiungiti così:
  ```sql
  insert into amministratori (email) values ('tua-email@esempio.it');
  ```

| Ruolo | Cosa può fare |
|---|---|
| Responsabile | Tutto: rilevazioni, eliminazioni, importazione backup, utenti del suo cliente, nome del cliente |
| Rilevatore | Fa e modifica rilevazioni, anagrafica prodotti, punti vendita e EAN; non elimina e non gestisce utenti |
| Sola lettura | Consulta archivio, analisi ed esporta Excel/PDF; non modifica nulla e non usa l'analisi foto |
| Amministratore | Come un responsabile in tutti i clienti, più la creazione di nuovi clienti |

Le regole valgono sul server (RLS), non solo nell'app: anche chi provasse a chiamare il database a mano vede solo il suo cliente.

**Funzione per creare gli account dall'app.** In **Edge Functions > Deploy a new function > Via editor** crea `crea-accesso` con il contenuto di `supabase/functions/crea-accesso/index.ts`. Non servono segreti: usa quelli che Supabase mette già a disposizione. Da quel momento un responsabile, in **Impostazioni > Utenti > Aggiungi utente**, inserisce email, nome e ruolo e sceglie il primo accesso:

- **Password temporanea** (consigliato): l'app mostra una password da comunicare alla persona, che poi la cambia da *Impostazioni > Password*. Funziona sempre.
- **Email di invito**: Supabase manda il link per scegliere la password. Il servizio email incluso in Supabase scrive solo agli indirizzi del tuo team Supabase, quindi per i clienti serve prima un SMTP vostro (**Authentication > Emails > SMTP Settings**, ad esempio Brevo o Resend gratuiti).

Se la persona ha già un account (per esempio lavora per due clienti) non viene toccato: entra con la sua password e trova il nuovo cliente nel menu *Impostazioni > Cliente*.

Senza la funzione l'utente viene comunque aggiunto all'elenco: l'account si crea a mano da **Authentication > Users > Add user**.

In alternativa al SQL Editor e all'editor delle funzioni: **Actions > Pubblica su Supabase > Run workflow** con *migrazioni* `20261218000000_clienti_ruoli.sql` e *funzioni* `crea-accesso`. Resta da fare a mano solo l'inserimento della tua email in `amministratori`. Lo script si può eseguire prima o dopo quello del registro modifiche (sezione 9): in tutti e due i casi il registro resta separato per cliente.

Per chi mette mano al codice: schema e regole in `supabase/migrations/20261218000000_clienti_ruoli.sql`, test dei permessi in `supabase/tests/clienti_ruoli_test.sql`, funzione in `supabase/functions/crea-accesso/`, interfaccia in `web/js/utenti.js`; `web/js/backend.js` filtra ogni lettura e scrittura per il cliente in uso.

## 3. Lettura delle foto: Gemini API o Claude API

È l'unica parte a pagamento, a consumo. La funzione `analizza-foto` funziona con l'una o con l'altra: basta il segreto con la chiave.

### Gemini API (in uso adesso)

1. Con l'account Google che ha l'abbonamento **Google AI Pro**, apri [aistudio.google.com](https://aistudio.google.com) e premi **Claim monthly credits**: collega un account di fatturazione Google Cloud con almeno 5 $ prepagati. L'abbonamento dà 10 $ al mese di crediti per la Gemini API, oltre si paga a consumo.
2. **Get API key > Create API key** sul progetto che ha la fatturazione attiva. **Importante**: solo con la fatturazione attiva Google non usa foto e risposte per addestrare i modelli, ed è l'unico modo ammesso per un'app usata nell'Unione Europea. Una chiave di un progetto senza fatturazione non va usata.
3. In Supabase, **Edge Functions**: apri `analizza-foto` (o, se non c'è, **Deploy a new function > Via editor** con nome `analizza-foto`), incolla il contenuto di `supabase/functions/analizza-foto/index.ts` e premi **Deploy**.
4. **Edge Functions > Secrets**: aggiungi `GEMINI_API_KEY` con la chiave del punto 2.
   - Facoltativo: `MODELLO_GEMINI` per scegliere il modello. Predefinito `gemini-3.8-flash`: economico (circa 0,07 $ a rilevazione da 18 foto, il doppio dal 1° gennaio 2027) e in una prova su foto di scaffale ha letto giusti tutti i prezzi, ma una volta ha sdoppiato una referenza: controllate le righe prima di salvare. `gemini-4-carbon` non ha sbagliato nulla e costa circa 4 volte di più.

### Claude API

1. Vai su [console.anthropic.com](https://console.anthropic.com), crea l'account, in **Billing** ricarica il minimo (5 $) e imposta un **limite di spesa mensile** (es. 10 $).
2. **API Keys > Create key**. Copiala: si vede una volta sola.
3. Pubblica la funzione come al punto 3 della Gemini API.
4. **Edge Functions > Secrets**: aggiungi `ANTHROPIC_API_KEY` con la chiave del punto 2.
   - Facoltativo: `MODELLO` per scegliere il modello. Predefinito `claude-opus-5-5`; con `claude-sonnet-5-5` costa circa la metà ed è più veloce; con `claude-haiku-5-5` costa molto meno ma legge peggio i cartellini difficili.

Se ci sono entrambe le chiavi si usa Gemini, a meno che il segreto `FORNITORE` valga `claude`.

Le chiavi restano solo sul server: l'app non le vede mai. La funzione risponde solo agli utenti autorizzati al punto 2.5.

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

### Aggiornare il database e le funzioni dopo una modifica

Quando una modifica porta una nuova migrazione (`supabase/migrations/`) o cambia una funzione server
(`supabase/functions/`), va applicata anche al Supabase attuale. Lo fa il workflow **Pubblica su Supabase**
(Actions > Pubblica su Supabase > Run workflow): si scrivono i nomi dei file di migrazione e delle funzioni.

Serve una volta sola un token: su [supabase.com/dashboard/account/tokens](https://supabase.com/dashboard/account/tokens)
**Generate new token**, poi nel repository **Settings > Secrets and variables > Actions > New repository secret**
con nome `SUPABASE_ACCESS_TOKEN`. Il token si può revocare quando si vuole dalla stessa pagina di Supabase.
In alternativa si fa a mano: il file SQL si incolla nel **SQL Editor**, la funzione si aggiorna da **Edge Functions**.

## 8. Passare al vostro server privato

Tutto il necessario è nella cartella `server/`: installazione di Supabase self-hosted con HTTPS, spostamento di
utenti (con le stesse password) e dati, verifica, backup notturno e ripristino. Istruzioni passo passo in
[`server/LEGGIMI.md`](../server/LEGGIMI.md). Il codice dell'app non cambia: si aggiornano solo `supabaseUrl` e
`supabaseAnonKey` in `web/config.js`.

Il workflow **Server privato** rifà il percorso completo ogni lunedì su una macchina pulita di GitHub.

## 9. Test automatici e monitoraggio

**Test** (workflow **Test**, a ogni pull request e a ogni modifica di `main`; una PR rossa non va unita):

| Gruppo | Cosa controlla | In locale |
|---|---|---|
| Controlli | sintassi, stesso numero di versione ovunque, file per l'uso offline, nessuna chiave segreta pubblicata | `npm run controlli` |
| Interfaccia | l'app nel browser, su PC e su iPhone simulato, con dati finti: tutte le sezioni, rilevazione con foto, errori di analisi, salvataggio, Excel/PDF, accesso, lavoro senza rete, registro errori | `npm run test:e2e` |
| Database | nessuna tabella leggibile senza accesso o da utenti non autorizzati, regole del registro errori | `npm run test:db` (serve Docker) |
| Funzioni | `analizza-foto` con una Claude API finta: permessi, limiti delle foto, risposte e errori | `npm run test:funzioni` (serve Deno) |

Il test "tutte le sezioni si aprono senza errori" legge le sezioni dall'app stessa: quelle nuove vengono provate in automatico.

**Registro errori**: gli errori dell'app (web e desktop) e della funzione `analizza-foto` vengono salvati nella
tabella `errori` dello stesso server, senza servizi esterni. Le email nei messaggi vengono oscurate, le righe
si cancellano dopo 90 giorni e l'app può solo scriverle, non leggerle. Si consultano dal pannello Supabase:
**Table Editor > errori_riepilogo** (raggruppati) o **errori** (dettaglio).

**Monitoraggio** (workflow **Monitoraggio**, ogni mattina alle 7:30): controlla che la web app sia online e
aggiornata, che il server dati risponda, che non ci siano errori nuovi nelle ultime 24 ore e che gli installer
dell'ultima versione siano pubblicati. Se qualcosa non va il workflow diventa rosso e GitHub manda un'email
(GitHub > Settings > Notifications > Actions).

## 10. Privacy e registro modifiche (GDPR)

1. Supabase > **SQL Editor > New query**: incolla tutto il file `supabase/migrations/20261218010000_registro_modifiche.sql` e premi **Run** (oppure GitHub > **Actions > Pubblica su Supabase > Run workflow** con `20261218010000_registro_modifiche.sql` nel campo migrazioni). Va eseguito dopo gli altri script; rieseguirlo non fa danni (se più avanti si passa a più clienti con ruoli, rieseguirlo dopo quello script per applicare i permessi per ruolo).
2. Da quel momento il database annota da solo ogni inserimento, modifica ed eliminazione, con data, ora e account. Nessuno può cambiare o cancellare il registro dall'app; le voci più vecchie di 24 mesi si cancellano da sole.
3. Nell'app: **Impostazioni > Registro modifiche**. Tocca una voce per vedere cosa è cambiato (per esempio "prezzo 1,75 → 1,65"); **Scarica in Excel** esporta tutto il registro.
4. Le bozze di informativa privacy, accordo responsabile del trattamento e scheda per il registro dei trattamenti sono in `docs/privacy/`: vanno fatte rivedere a un legale prima dell'uso.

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
| `supabase/functions/analizza-foto/` | Funzione server che chiama la Gemini API o la Claude API |
| `.github/workflows/` | Build installer Mac/Windows, web app, test, monitoraggio, prova del server privato, controllo anti-pausa |
| `tests/` | Test dell'interfaccia (Playwright) con backend finto e dati di prova inventati |
| `supabase/tests/` | Test del database (pgTAP) |
| `server/` | Installazione e migrazione sul server privato |

Senza rete l'app mostra i dati salvati sul dispositivo e mette in coda le modifiche ("N modifiche in attesa di rete"), che partono appena torna la connessione. L'analisi delle foto invece richiede la rete.

Prova in locale: `npx supabase start` (serve Docker), poi `npm run web:serve` e `npm run desktop:dev`.

## Passaggio alla 1.13.3

Prima di aggiornare, completa le bozze ancora aperte sui dispositivi con le vecchie versioni.
Controlla da un secondo dispositivo connesso le visite recenti e salva un backup per cliente.
Le vecchie chiavi locali non contengono un proprietario verificato. L'app le lascia sul dispositivo
e non le attribuisce al primo utente. Se mancano vecchie bozze non cancellare i dati del browser.
Un tecnico con il titolare del dispositivo può recuperare le copie con la procedura in
[Recupero locale](RECUPERO-LOCALE.md).

Dopo l'aggiornamento esegui il primo accesso online. Se sei senza rete, la conferma di salvataggio
locale indica che puoi conservare la visita sul dispositivo. Quando la rete torna, l'app prova
a inviarla. Premi l'indicatore in fondo alla schermata per vedere le modifiche, esportare le copie
e riprovare. Se un collega ha già cambiato il documento, conserva una copia, confrontala con
l'archivio aggiornato e reinserisci solo le modifiche desiderate. Scarta una copia solo se sei
sicuro che sia recuperabile.

Il backup JSON dell'archivio contiene i documenti del cliente sincronizzati sul server.
Foto, bozze, account, registro e coda locale sono esclusi. La 1.13.3 legge anche i backup precedenti.
Per importare controlla il cliente di destinazione e salva prima l'archivio corrente. Le chiavi
presenti nel file sostituiscono le corrispondenti sul server. L'app invia un'unica richiesta.
Se il file supera i limiti del server, usa la procedura amministrativa del server privato.
