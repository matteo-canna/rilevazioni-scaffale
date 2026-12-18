#!/bin/sh
# Ripristina i dati da un backup fatto con backup.sh (utenti, password, rilevazioni e tutte le tabelle dell'app).
# ATTENZIONE: sostituisce i dati attuali con quelli del backup. Prima ne fa comunque un backup di sicurezza.
# Uso:  sudo sh server/ripristina.sh /opt/rilevazioni/backup/rilevazioni-2026-12-17_023000.dump
set -eu
FILE="${1:-}"
[ -f "$FILE" ] || { echo "Indica il file di backup da ripristinare"; exit 1; }
CARTELLA="${CARTELLA:-/opt/rilevazioni}"
psql_db() { docker exec -i -e PGOPTIONS="-c client_min_messages=warning" supabase-db psql -U supabase_admin -d postgres -v ON_ERROR_STOP=1 -q "$@"; }

if [ "${SENZA_CONFERMA:-0}" != "1" ]; then
  printf "I dati attuali verranno sostituiti con quelli di %s. Scrivi SI per continuare: " "$(basename "$FILE")"
  read -r r; [ "$r" = "SI" ] || { echo "Annullato."; exit 1; }
fi
echo "===> Backup di sicurezza dei dati attuali"
PREFISSO=prima-del-ripristino CARTELLA="$CARTELLA" sh "$(dirname "$0")/backup.sh"

echo "===> Ripristino"
TABELLE=$(docker exec -i supabase-db pg_restore --list < "$FILE" | awk '/TABLE DATA public |TABLE DATA auth (users|identities) / {print $6"."$7}')
{
  echo "begin;"
  echo "set session_replication_role = replica;"
  echo "delete from auth.identities; delete from auth.users;"
  echo "do \$\$ declare t text; begin for t in select tablename from pg_tables where schemaname='public' loop execute format('truncate public.%I cascade', t); end loop; end \$\$;"
  docker exec -i supabase-db sh -c "pg_restore --data-only --no-owner $(for t in $TABELLE; do printf -- '-n %s -t %s ' "${t%%.*}" "${t#*.}"; done) -f - " < "$FILE" \
    | grep -v -E '^(SET transaction_timeout|\\restrict|\\unrestrict)'
  echo "commit;"
} | psql_db > /dev/null
docker restart supabase-rest > /dev/null
echo "Ripristino completato:"
for t in $TABELLE; do printf '  %-32s %s righe\n' "$t" "$(echo "select count(*) from $t" | psql_db -tA)"; done
