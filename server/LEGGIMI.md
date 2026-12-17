# Passare al server privato

Questa cartella contiene tutto per spostare Rilevazioni Scaffale da Supabase cloud a un server vostro,
con il **Supabase self-hosted ufficiale** (stesso software, open source). L'app non cambia: cambiano solo
due righe di `web/config.js`.

Ogni lunedì, e a ogni modifica del database, il workflow **Server privato** di GitHub rifà tutto il percorso
su una macchina pulita (installazione, spostamento dati, accesso con la vecchia password, aggiornamento in
tempo reale, backup e ripristino). Se diventa rosso, qualcosa è cambiato e va sistemato prima del passaggio.

| File | A cosa serve |
|---|---|
| `installa.sh` | Installa o aggiorna il server: Supabase, HTTPS, schema del database, funzioni, backup notturno |
| `migra-dati.sh` | Copia utenti (con le password), rilevazioni e tutte le tabelle dal vecchio server |
| `verifica.sh` | Controlla il server dall'esterno, come farebbe l'app |
| `backup.sh` | Backup completo del database (ogni notte alle 2:30, tenuti 30 giorni) |
| `ripristina.sh` | Rimette i dati di un backup |
| `docker-compose.rilevazioni.yml` | Passa la chiave Claude API alle funzioni server |

## Cosa serve

- Un server Linux (Ubuntu 24.04 o Debian 12) con **almeno 4 GB di RAM**, 2 CPU e 40 GB di disco, in UE.
  Va bene una VPS da circa 10-20 €/mese (es. Hetzner, OVH, Aruba) o un server in azienda raggiungibile da internet.
- Un nome per il server dati, es. `dati.nomecliente.it`, con un record DNS di tipo A verso l'IP del server.
- Porte 80 e 443 aperte (servono per il certificato HTTPS automatico di Let's Encrypt).
- Un servizio SMTP per le email "password dimenticata" (es. quello della posta aziendale).

## 1. Installazione (circa 20 minuti)

```sh
sudo apt-get update && sudo apt-get install -y git
git clone https://github.com/matteo-canna/rilevazioni-scaffale.git
cd rilevazioni-scaffale
sudo DOMINIO=dati.nomecliente.it WEB_APP=https://matteo-canna.github.io/rilevazioni-scaffale/ sh server/installa.sh
```

Lo script installa Docker se manca, scarica Supabase alla versione provata (`self-hosted/v0.8.6`), genera tutte
le chiavi e le password, attiva HTTPS, crea le tabelle e le funzioni dell'app e il backup notturno.
Alla fine stampa i valori da mettere in `web/config.js`.

Il pannello di controllo (come quello di Supabase cloud) si apre su `https://dati.nomecliente.it`;
utente e password si leggono con `sudo sh /opt/rilevazioni/supabase/run.sh secrets`.

Poi, nel file `/opt/rilevazioni/supabase/.env`:
- **email**: compilate `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASS`, `SMTP_ADMIN_EMAIL`, `SMTP_SENDER_NAME`;
- **lettura foto**: `ANTHROPIC_API_KEY=` con la chiave della Claude API del cliente (facoltativi `MODELLO` ed `EFFORT`).

e riavviate con `sudo sh /opt/rilevazioni/supabase/run.sh restart`.

## 2. Spostare i dati (5 minuti)

Nel pannello del vecchio progetto Supabase: **Connect > Session pooler**, copiate la stringa di connessione
(con la password del database). Poi sul nuovo server:

```sh
sudo SORGENTE='postgresql://postgres.xxxx:PASSWORD@aws-0-eu-central-1.pooler.supabase.com:5432/postgres' sh server/migra-dati.sh
```

Copia utenti e password, rilevazioni, anagrafiche, clienti e ruoli, registro errori, e alla fine confronta il
numero di righe tabella per tabella. Il vecchio server non viene toccato: si può ripetere con `FORZA=1`.
Gli utenti entrano con le stesse password; dovranno solo rifare l'accesso una volta.

## 3. Verifica

```sh
cd /opt/rilevazioni/supabase
sudo EMAIL=email-del-cliente PASSWORD=sua-password sh ~/rilevazioni-scaffale/server/verifica.sh
```

Controlla: servizi attivi, registrazione libera disattivata, nessun dato visibile senza accesso o a utenti non
autorizzati, accesso con password, registro errori, funzione di lettura foto e, con EMAIL e PASSWORD,
che il cliente veda le sue rilevazioni.

## 4. Puntare l'app al nuovo server

1. In `web/config.js` mettete `supabaseUrl` e `supabaseAnonKey` stampati da `installa.sh`.
2. Commit su `main`: la web app si ripubblica da sola. Per le app Mac/Windows pubblicate una nuova versione
   (`npm run versione -- x.y.z`): si aggiornano da sole all'avvio.
3. Nel workflow **Tieni attivo Supabase** non serve più nulla (il server vostro non va in pausa): si può disattivare.
4. Tenete il vecchio progetto Supabase per qualche settimana in sola lettura, poi cancellatelo.

## Aggiornamenti

- **Codice dell'app** (nuove tabelle o funzioni): `git pull` e di nuovo `sudo DOMINIO=... sh server/installa.sh`.
  Applica solo le migrazioni nuove e ricarica le funzioni; i dati restano.
- **Supabase**: seguite la guida ufficiale (*Self-Hosting > Updating*), dopo un backup. Prima provate la nuova
  versione cambiando `RIF_SUPABASE` in `installa.sh` e lanciando il workflow **Server privato**.

## Backup e ripristino

Ogni notte alle 2:30 `backup.sh` salva tutto in `/opt/rilevazioni/backup/` e tiene 30 giorni.
Per una copia anche fuori dal server (consigliata) installate `rclone`, configurate una destinazione
(es. uno spazio S3 in UE o un NAS) e aggiungete `COPIA_SU=nome:cartella` alla riga in `/etc/cron.d/rilevazioni-backup`.

Per ripristinare (prima fa comunque un backup di sicurezza dei dati attuali):

```sh
sudo sh server/ripristina.sh /opt/rilevazioni/backup/rilevazioni-2026-12-17_023000.dump
```

## Monitoraggio

- Gli errori dell'app e delle funzioni server finiscono nella tabella `errori` (pannello > Table Editor >
  `errori_riepilogo`), anche sul server privato.
- Il workflow **Monitoraggio** di GitHub ogni mattina controlla web app, server dati, errori delle ultime 24 ore
  e installer desktop, e manda un'email se qualcosa non va. Dopo il passaggio legge da solo il nuovo indirizzo da `web/config.js`.
- Facoltativo: un controllo esterno gratuito (es. UptimeRobot) su `https://dati.nomecliente.it/auth/v1/health`.
