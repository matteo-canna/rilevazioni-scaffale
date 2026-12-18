#!/bin/sh
# Installa (o aggiorna) il server dati di Rilevazioni Scaffale su un server Linux vostro:
# Supabase self-hosted ufficiale con Docker, HTTPS automatico (Caddy + Let's Encrypt),
# schema del database, funzioni server e backup notturno.
#
# Uso, dalla cartella del repository sul server:
#   sudo DOMINIO=dati.esempio.it WEB_APP=https://app.esempio.it sh server/installa.sh
# Rieseguirlo dopo un aggiornamento del codice applica solo le migrazioni nuove e ricarica le funzioni.
#
# Variabili:
#   DOMINIO        nome del server dati (deve già puntare all'IP del server). Obbligatorio.
#   WEB_APP        indirizzo della web app (per i link "password dimenticata"). Default: https://DOMINIO
#   CARTELLA       dove installare. Default: /opt/rilevazioni
#   ANTHROPIC_API_KEY  chiave Claude API per la lettura foto (si può aggiungere dopo nel file .env)
#   LOCALE=1       prova sul proprio PC o nei test automatici: niente HTTPS, http://localhost:8000
#   BACKUP=0       non installare il backup notturno
set -eu

RIF_SUPABASE="${RIF_SUPABASE:-self-hosted/v0.8.6}"   # versione ufficiale provata con questa app
REPO="$(cd "$(dirname "$0")/.." && pwd)"
CARTELLA="${CARTELLA:-/opt/rilevazioni}"
PROGETTO="$CARTELLA/supabase"
LOCALE="${LOCALE:-0}"

log() { printf '\n===> %s\n' "$*"; }
die() { printf 'ERRORE: %s\n' "$*" >&2; exit 1; }
imposta() { # imposta CHIAVE valore nel file .env (aggiunge la riga se manca)
  if grep -q "^$1=" .env; then sed -i "s|^$1=.*|$1=$2|" .env; else printf '%s=%s\n' "$1" "$2" >> .env; fi
}

if [ "$LOCALE" = "1" ]; then
  PUBBLICO="http://localhost:8000"; DOMINIO="${DOMINIO:-localhost}"
else
  [ -n "${DOMINIO:-}" ] || die "indica il dominio del server dati, es.: DOMINIO=dati.esempio.it sh server/installa.sh"
  PUBBLICO="https://$DOMINIO"
fi
WEB_APP="${WEB_APP:-$PUBBLICO}"

# 1. Supabase ufficiale (solo la prima volta)
mkdir -p "$CARTELLA"
if [ ! -f "$PROGETTO/.env" ]; then
  log "Scarico Supabase self-hosted ($RIF_SUPABASE) e genero le chiavi"
  cd "$CARTELLA"
  curl -fsSL "https://raw.githubusercontent.com/supabase/supabase/$RIF_SUPABASE/docker/setup.sh" -o setup-supabase.sh
  sh setup-supabase.sh -y ${SALTA_DIPENDENZE:+--skip-deps} --ref "$RIF_SUPABASE" --project-dir supabase
  rm -f setup-supabase.sh
  cd "$PROGETTO"
  imposta SUPABASE_PUBLIC_URL "$PUBBLICO"
  imposta API_EXTERNAL_URL "$PUBBLICO/auth/v1"
  imposta SITE_URL "$WEB_APP"
  imposta ADDITIONAL_REDIRECT_URLS "$WEB_APP"
  imposta PROXY_DOMAIN "$DOMINIO"
  imposta DISABLE_SIGNUP true          # nessuno può registrarsi da solo
  imposta ENABLE_EMAIL_AUTOCONFIRM true # gli utenti li crea l'amministratore
  imposta ENABLE_ANONYMOUS_USERS false
  imposta ANTHROPIC_API_KEY "${ANTHROPIC_API_KEY:-}"
  chmod 600 .env
  [ "$LOCALE" = "1" ] || sh run.sh config add caddy
fi
cd "$PROGETTO"
cp "$REPO/server/docker-compose.rilevazioni.yml" docker-compose.rilevazioni.yml
grep -q "docker-compose.rilevazioni.yml" .env || sh run.sh config add rilevazioni

# 2. funzioni server dell'app (stessi file usati su Supabase cloud)
log "Copio le funzioni server"
for f in "$REPO"/supabase/functions/*/; do
  nome=$(basename "$f")
  mkdir -p "volumes/functions/$nome"
  find "$f" -maxdepth 1 -type f ! -name '*.test.ts' -exec cp {} "volumes/functions/$nome/" \;
done

# 3. avvio
log "Avvio i servizi (la prima volta scarica qualche GB, ci vuole qualche minuto)"
if ! sh run.sh start; then
  # il pooler (Supavisor) serve solo per collegamenti esterni al database: l'app non lo usa
  for s in supabase-db supabase-auth supabase-rest supabase-edge-functions realtime-dev.supabase-realtime supabase-envoy; do
    i=0; until [ "$(docker inspect -f '{{.State.Health.Status}}' "$s" 2>/dev/null)" = "healthy" ]; do
      i=$((i+1)); [ $i -lt 60 ] || die "il servizio $s non è partito: sh $PROGETTO/run.sh logs ${s#supabase-}"; sleep 3
    done
  done
  echo "ATTENZIONE: qualche servizio accessorio non è partito (di solito il pooler). L'app funziona lo stesso; dettagli: sh $PROGETTO/run.sh status"
fi

# 4. migrazioni del database: solo quelle non ancora applicate, nell'ordine
log "Aggiorno lo schema del database"
psql_db() { docker exec -i -e PGOPTIONS="-c client_min_messages=warning" supabase-db psql -v ON_ERROR_STOP=1 -U postgres -d postgres -q "$@"; }
i=0; until psql_db -c "select 1" >/dev/null 2>&1; do i=$((i+1)); [ $i -lt 60 ] || die "il database non risponde"; sleep 2; done
psql_db <<'SQL'
create schema if not exists supabase_migrations;
create table if not exists supabase_migrations.schema_migrations (version text primary key, statements text[], name text);
SQL
for m in "$REPO"/supabase/migrations/*.sql; do
  nome=$(basename "$m" .sql); versione=${nome%%_*}
  if [ "$(psql_db -tAc "select count(*) from supabase_migrations.schema_migrations where version = '$versione'")" = "0" ]; then
    echo "  - $nome"
    { echo "begin;"; cat "$m"; echo; echo "insert into supabase_migrations.schema_migrations (version, name) values ('$versione', '${nome#*_}');"; echo "commit;"; } | psql_db
  fi
done
docker restart supabase-rest >/dev/null 2>&1 || true   # PostgREST rilegge lo schema
sh run.sh restart functions >/dev/null 2>&1 || true

# 5. backup notturno
if [ "${BACKUP:-1}" = "1" ] && [ "$LOCALE" != "1" ]; then
  log "Backup notturno alle 2:30 in $CARTELLA/backup (30 giorni)"
  cp "$REPO/server/backup.sh" "$CARTELLA/backup.sh"
  echo "30 2 * * * root CARTELLA=$CARTELLA sh $CARTELLA/backup.sh >> /var/log/rilevazioni-backup.log 2>&1" > /etc/cron.d/rilevazioni-backup
fi

ANON=$(grep '^ANON_KEY=' .env | cut -d= -f2-)
PUBBLICABILE=$(grep '^SUPABASE_PUBLISHABLE_KEY=' .env | cut -d= -f2- || true)
cat <<FINE

Server dati pronto: $PUBBLICO
Pannello di controllo: $PUBBLICO  (utente e password: sh $PROGETTO/run.sh secrets)

In web/config.js dell'app:
  supabaseUrl:     "$PUBBLICO",
  supabaseAnonKey: "${PUBBLICABILE:-$ANON}",
  webAppUrl:       "$WEB_APP"

Prossimi passi: server/LEGGIMI.md (utenti, spostamento dati, verifica).
FINE
