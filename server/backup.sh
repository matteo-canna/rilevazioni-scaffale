#!/bin/sh
# Backup completo del database (dati, utenti e password cifrate) in un unico file.
# Lo lancia ogni notte il cron installato da installa.sh; si può lanciare anche a mano.
#   CARTELLA   cartella dell'installazione (default /opt/rilevazioni)
#   GIORNI     quanti giorni di backup tenere (default 30)
#   COPIA_SU   facoltativo: destinazione rclone per una copia fuori dal server (es. "backup:rilevazioni")
# Ripristino: vedi server/LEGGIMI.md, sezione "Ripristinare un backup".
set -eu
CARTELLA="${CARTELLA:-/opt/rilevazioni}"
DEST="$CARTELLA/backup"
GIORNI="${GIORNI:-30}"
mkdir -p "$DEST"; chmod 700 "$DEST"
FILE="$DEST/${PREFISSO:-rilevazioni}-$(date +%Y-%m-%d_%H%M%S).dump"
docker exec supabase-db pg_dump -U postgres -d postgres -Fc --no-owner \
  --schema=public --schema=auth --schema=supabase_migrations --schema=storage > "$FILE.tmp"
mv "$FILE.tmp" "$FILE"
# controllo che il file sia leggibile
docker exec -i supabase-db pg_restore --list < "$FILE" > /dev/null
find "$DEST" -name '*.dump' -mtime +"$GIORNI" -delete
if [ -n "${COPIA_SU:-}" ]; then rclone copy "$FILE" "$COPIA_SU"; fi
echo "$(date '+%F %T') backup ok: $FILE ($(du -h "$FILE" | cut -f1))"
