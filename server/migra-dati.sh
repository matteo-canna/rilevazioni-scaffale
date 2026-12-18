#!/bin/sh
# Sposta tutti i dati dal server attuale (Supabase cloud) al vostro server:
# utenti con le loro password (cifrate, restano le stesse), rilevazioni, anagrafiche, clienti, ruoli, registro errori.
#
# Uso, sul nuovo server, dopo installa.sh:
#   SORGENTE='postgresql://postgres.xxxx:PASSWORD@aws-0-eu-central-1.pooler.supabase.com:5432/postgres' sh server/migra-dati.sh
# La stringa SORGENTE è nel pannello Supabase del vecchio progetto: pulsante "Connect" > "Session pooler".
#
# Variabili facoltative:
#   DESTINAZIONE  database di arrivo (default: il database del server installato, container supabase-db)
#   FORZA=1       procede anche se il database di arrivo contiene già dati (li sovrascrive tabella per tabella)
# Il vecchio server non viene modificato: si può ripetere finché la verifica non è soddisfacente.
set -eu
[ -n "${SORGENTE:-}" ] || { echo "Indica SORGENTE (stringa di connessione del vecchio database)"; exit 1; }
IMMAGINE_PG="${IMMAGINE_PG:-postgres:17}"
DUMP="$(mktemp -d)/dati.sql"
trap 'rm -rf "$(dirname "$DUMP")"' EXIT

pg_src() { docker run --rm -i --network host -e PGCONNECT_TIMEOUT=20 "$IMMAGINE_PG" "$@"; }
if [ -n "${DESTINAZIONE:-}" ]; then
  psql_dest() { docker run --rm -i --network host "$IMMAGINE_PG" psql "$DESTINAZIONE" -v ON_ERROR_STOP=1 -q "$@"; }
else
  psql_dest() { docker exec -i supabase-db psql -U supabase_admin -d postgres -v ON_ERROR_STOP=1 -q "$@"; }
fi

conta() { # "schema.tabella righe" per ogni tabella spostata
  echo "select format('%s.%s', schemaname, relname) from pg_stat_user_tables where schemaname = 'public' or (schemaname = 'auth' and relname in ('users','identities')) order by 1" \
  | "$@" -tA | while read -r t; do printf '%s %s\n' "$t" "$(echo "select count(*) from $t" | "$@" -tA)"; done
}

echo "===> Controllo il database di arrivo"
pieno=$(echo "select coalesce(sum(n_live_tup),0) from pg_stat_user_tables where schemaname='public'" | psql_dest -tA)
gia=$(echo "select count(*) from auth.users" | psql_dest -tA)
if { [ "$pieno" != "0" ] || [ "$gia" != "0" ]; } && [ "${FORZA:-0}" != "1" ]; then
  echo "Il database di arrivo contiene già $gia utenti e circa $pieno righe. Rilancia con FORZA=1 per sovrascriverli."; exit 1
fi

echo "===> Leggo i dati dal vecchio server"
pg_src pg_dump "$SORGENTE" --data-only --no-owner --no-privileges \
  --table='public.*' --table=auth.users --table=auth.identities > "$DUMP"

echo "===> Scrivo i dati sul nuovo server"
{
  echo "begin;"
  echo "set session_replication_role = replica;"   # niente trigger: date di modifica e autori restano quelli originali
  if [ "${FORZA:-0}" = "1" ]; then
    echo "delete from auth.identities; delete from auth.users;"
    echo "do \$\$ declare t text; begin for t in select tablename from pg_tables where schemaname='public' loop execute format('truncate public.%I cascade', t); end loop; end \$\$;"
  fi
  grep -v -E '^(SET transaction_timeout|\\restrict|\\unrestrict)' "$DUMP"
  echo "commit;"
} | psql_dest > /dev/null

echo "===> Confronto"
conta pg_src psql "$SORGENTE" > /tmp/conta-sorgente.txt
conta psql_dest > /tmp/conta-destinazione.txt
diverse=0
while read -r t n; do
  m=$(awk -v t="$t" '$1==t {print $2}' /tmp/conta-destinazione.txt)
  if [ "$n" = "$m" ]; then printf '  ok   %-32s %s righe\n' "$t" "$n"; else printf '  DIVERSA %-29s vecchio %s, nuovo %s\n' "$t" "$n" "${m:-?}"; diverse=1; fi
done < /tmp/conta-sorgente.txt
[ "$diverse" = "0" ] || { echo "Alcune tabelle non coincidono: controlla i messaggi sopra."; exit 1; }
echo "Dati spostati. Gli utenti entrano con le stesse password (dovranno solo rifare l'accesso)."
