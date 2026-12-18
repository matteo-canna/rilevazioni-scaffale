# Giri di visita, notifiche ed email automatiche

## Giri di visita (subito, senza configurare nulla)

Nella pagina **Punti vendita > Giri di visita > Pianifica un giro**: scegli il giorno, aggiungi i punti vendita (un tasto aggiunge tutti quelli da rilevare entro quel giorno) e premi **Ordina per percorso**, oppure **Ordina partendo da dove sono**. Le tappe diventano la "prossima visita" dei punti vendita, quindi compaiono nel calendario e nel badge. Per ogni giro: **Apri il percorso** (Google Maps con tutte le tappe), **Aggiungi al calendario** (evento per il calendario del telefono o del computer, con avviso la sera prima) e **Inizia** su ogni tappa. La posizione di un punto vendita l'app la impara alla prima rilevazione fatta sul posto.

## Notifiche nell'app (attive, senza configurare nulla)

La **campanella** in alto (accanto all'ingranaggio) raccoglie:
- **Promemoria visite**: dall'ora scelta, i giri in programma e i punti vendita da rilevare oggi, oppure per i prossimi 7 giorni, oppure il lunedì la settimana e poi ogni giorno. Con un giro oggi c'è il tasto **Apri il percorso**.
- **Report pronti**: settimanale (nel giorno scelto, per i 7 giorni prima) e mensile (dal giorno 1, per il mese finito), con **Scarica PDF** (come il report mensile dell'app) e **Scarica Excel** (formato Rilevazioni.xlsx). Se nel periodo non ci sono rilevazioni non compare nulla.
- **Prezzi cambiati**: per le rilevazioni degli ultimi 30 giorni, i prezzi cambiati rispetto alla visita precedente nello stesso punto vendita oltre la soglia scelta, ed eventualmente le nuove promo. Si possono limitare a certi prodotti/produttori/marchi e ignorare alcune insegne.

Si regolano in **Impostazioni > Notifiche** (valgono per tutti gli utenti dell'archivio; i ruoli di sola lettura le vedono ma non le cambiano). Le notifiche si calcolano sul dispositivo dai dati già sincronizzati: nessun server, nessun costo. "Già letta" vale per il singolo dispositivo.

Su computer (app desktop o browser) si può attivare **Mostra anche come notifiche del sistema**: compaiono a schermo mentre l'app è aperta, anche in secondo piano. Su iPhone le notifiche si vedono aprendo l'app.

## Email automatiche (in pausa)

Da dicembre 2026 le email sono in pausa: le sostituiscono le notifiche qui sopra. Il codice resta pronto; per riattivarle mettere `EMAIL_ATTIVE = true` in `web/js/giri.js` (ricompare **Impostazioni > Email automatiche**) e seguire i passi qui sotto.

### Configurazione (promemoria, report PDF/Excel, avvisi prezzi via email)

Le manda il server ogni ora, anche con l'app chiusa. Gratis: Brevo invia fino a 300 email al giorno, il giro orario usa pg_cron del database. Si configura una volta sola, circa 15 minuti.

1. **Servizio email Brevo** (gratuito, azienda europea):
   - crea l'account su [brevo.com](https://www.brevo.com);
   - **Senders, domains & dedicated IPs > Senders > Add a sender**: inserisci l'indirizzo da cui partiranno le email e confermalo dal link che ricevi;
   - **SMTP & API > API keys > Generate a new API key**. Copiala: serve al punto 3 e non va scritta in chat né nel codice.
2. **Funzione server** `automatismi`. Con la riga di comando: `npx supabase functions deploy automatismi --project-ref xddovmlhdnodutjqzksy` (legge già `supabase/config.jsonc`). Dal pannello: **Edge Functions > Deploy a new function > Via editor**, nome `automatismi`, incolla `supabase/functions/automatismi/index.ts`, aggiungi un secondo file `calcoli.ts` con il contenuto dell'omonimo file, **Deploy**. Poi nei dettagli della funzione disattiva **Verify JWT with legacy secret / Enforce JWT verification**: la funzione controlla da sola chi la chiama.
3. **Edge Functions > Secrets**: aggiungi
   - `EMAIL_API_KEY` = la chiave Brevo;
   - `EMAIL_MITTENTE` = l'indirizzo verificato al punto 1.
   Facoltativi: `EMAIL_MITTENTE_NOME` (predefinito "Rilevazioni Scaffale"); `EMAIL_SERVIZIO=resend` se preferite Resend a Brevo (serve un vostro dominio).
4. **SQL Editor**: esegui tutto `supabase/migrations/20261218100000_automatismi.sql`, poi questa riga (l'indirizzo del progetto non è segreto):
   ```sql
   select vault.create_secret('https://xddovmlhdnodutjqzksy.supabase.co', 'automatismi_url');
   ```
5. Nell'app: **Impostazioni > Email automatiche**. Aggiungi i destinatari, scegli cosa ricevere e premi uno dei tasti **Prova** per avere subito un esempio.

Cosa arriva:
- **Promemoria visite**: ogni mattina (se ci sono visite) e/o il lunedì per tutta la settimana, con i giri e il link al percorso.
- **Report**: settimanale (nel giorno scelto, per i 7 giorni prima) e mensile (il giorno 1, per il mese finito), con PDF come il "Report mensile" dell'app ed Excel nel formato di Rilevazioni.xlsx. Se nel periodo non ci sono rilevazioni non parte nulla.
- **Avvisi prezzi**: entro un'ora dal salvataggio di una rilevazione, i prezzi cambiati rispetto alla visita precedente nello stesso punto vendita, sopra la soglia scelta, ed eventualmente le nuove promo. Si possono limitare a certi prodotti/produttori/marchi e ignorare alcune insegne. Una variazione già segnalata non viene ripetuta.

Privacy: le email partono solo verso indirizzi che sono anche utenti abilitati dell'app; ogni invio è registrato nella tabella `automatismi_registro` (si svuota da sola dopo 12 mesi). Brevo tratta i dati come responsabile del trattamento: va indicato nell'informativa e nel registro dei trattamenti.

Sul vostro server privato: Supabase self-hosted include pg_cron e pg_net, i passi sono gli stessi (cambia solo l'indirizzo al punto 4).

## Per chi mette mano al codice

| File | Contenuto |
|---|---|
| `web/js/giri.js` | Giri di visita (pagina Punti vendita) e pannello Email automatiche (Impostazioni). Si aggancia alle pagine esistenti senza modificarle. |
| `web/js/notifiche.js` | Campanella, calcolo delle notifiche, notifiche del sistema e pannello Impostazioni > Notifiche (`config/notifiche`). Test: `tests/e2e/notifiche.spec.mjs` |
| `supabase/functions/automatismi/index.ts` | Funzione server: giro orario, email, prove dall'app |
| `supabase/functions/automatismi/calcoli.ts` | Ripete i calcoli dell'app (nomi standard, confronto con la visita precedente, indice di convenienza, Excel, PDF): se cambiano nell'app vanno aggiornati anche qui |
| `supabase/migrations/20261218100000_automatismi.sql` | pg_cron, segreto nel Vault, tabelle di stato e registro |
