#!/bin/sh
# Verifica un server dati (nuovo o esistente) dall'esterno, come farebbe l'app.
# Uso sul server, dalla cartella del progetto Supabase:   sh /percorso/repo/server/verifica.sh
# oppure da qualsiasi PC:   URL=https://dati.esempio.it ANON=... SERVIZIO=... sh server/verifica.sh
# Facoltativo: EMAIL e PASSWORD di un utente vero per controllare che veda le sue rilevazioni.
# Crea un utente di prova temporaneo e lo cancella alla fine.
set -eu
leggi_env() { [ -f .env ] && grep "^$1=" .env | cut -d= -f2- || true; }
URL="${URL:-$(leggi_env SUPABASE_PUBLIC_URL)}"
ANON="${ANON:-$(leggi_env ANON_KEY)}"
SERVIZIO="${SERVIZIO:-$(leggi_env SERVICE_ROLE_KEY)}"
[ -n "$URL" ] && [ -n "$ANON" ] && [ -n "$SERVIZIO" ] || { echo "Servono URL, ANON e SERVIZIO (o lanciare dalla cartella con il file .env)"; exit 1; }
URL="${URL%/}"
esito=0
bene() { printf '  ok   %s\n' "$1"; }
male() { printf '  NO   %s\n' "$1"; esito=1; }
richiesta() { # metodo percorso token [dati] -> stampa "codice corpo"
  curl -sS --max-time 30 -o /tmp/verifica.out -w '%{http_code}' -X "$1" "$URL$2" -H "apikey: $ANON" -H "Authorization: Bearer $3" -H "Content-Type: application/json" ${4:+-d "$4"} || echo 000
}
PROVA="verifica-$(date +%s)@prova.invalid"; PW="Prova-$(date +%s)-x9"

echo "Verifica di $URL"
[ "$(richiesta GET /auth/v1/health "$ANON")" = "200" ] && bene "accesso (auth) attivo" || male "il servizio di accesso non risponde"
[ "$(richiesta POST /rest/v1/rpc/ping "$ANON" '{}')" = "200" ] && bene "database raggiungibile" || male "il database non risponde"
c=$(richiesta POST /auth/v1/signup "$ANON" "{\"email\":\"$PROVA\",\"password\":\"$PW\"}")
case "$c" in 4*) bene "registrazione libera disattivata";; *) male "chiunque può registrarsi (HTTP $c): imposta DISABLE_SIGNUP=true";; esac
c=$(richiesta GET "/rest/v1/documenti?select=id&limit=1" "$ANON")
if [ "$c" = "200" ] && [ "$(cat /tmp/verifica.out)" = "[]" ] || [ "$c" = "401" ] || [ "$c" = "403" ]; then bene "senza accesso non si vede nessun dato"; else male "dati visibili senza accesso (HTTP $c)"; fi

# utente di prova senza autorizzazioni
c=$(curl -sS --max-time 30 -o /tmp/verifica.out -w '%{http_code}' -X POST "$URL/auth/v1/admin/users" -H "apikey: $SERVIZIO" -H "Authorization: Bearer $SERVIZIO" -H "Content-Type: application/json" \
  -d "{\"email\":\"$PROVA\",\"password\":\"$PW\",\"email_confirm\":true}")
ID=$(sed -n 's/.*"id":"\([0-9a-f-]*\)".*/\1/p' /tmp/verifica.out | head -1)
[ "$c" = "200" ] && [ -n "$ID" ] && bene "creazione utenti dall'amministratore" || male "non riesco a creare un utente (HTTP $c)"
pulisci() { [ -n "${ID:-}" ] && curl -sS -o /dev/null -X DELETE "$URL/auth/v1/admin/users/$ID" -H "apikey: $SERVIZIO" -H "Authorization: Bearer $SERVIZIO" || true; }
trap pulisci EXIT
token() { curl -sS --max-time 30 -X POST "$URL/auth/v1/token?grant_type=password" -H "apikey: $ANON" -H "Content-Type: application/json" -d "{\"email\":\"$1\",\"password\":\"$2\"}" | sed -n 's/.*"access_token":"\([^"]*\)".*/\1/p'; }
T=$(token "$PROVA" "$PW")
[ -n "$T" ] && bene "accesso con email e password" || male "accesso non riuscito"
c=$(richiesta GET "/rest/v1/documenti?select=id&limit=1" "$T")
{ [ "$c" = "200" ] && [ "$(cat /tmp/verifica.out)" = "[]" ]; } && bene "un utente non autorizzato non vede le rilevazioni" || male "un utente non autorizzato vede dati (HTTP $c)"
c=$(richiesta POST /rest/v1/errori "$T" '{"origine":"server","tipo":"verifica","messaggio":"Prova del registro errori (verifica.sh)"}')
[ "$c" = "201" ] && bene "registro errori attivo" || male "registro errori non attivo (HTTP $c): manca la migrazione errori?"
c=$(richiesta POST /functions/v1/analizza-foto "$T" '{"prompt":"x","immagini":[]}')
case "$c" in 403|400|503) bene "funzione analizza-foto attiva (risposta $c per un utente di prova)";; *) male "funzione analizza-foto non risponde come previsto (HTTP $c)";; esac

# utente vero (facoltativo): dopo lo spostamento dei dati deve vedere le sue rilevazioni
if [ -n "${EMAIL:-}" ] && [ -n "${PASSWORD:-}" ]; then
  T2=$(token "$EMAIL" "$PASSWORD")
  if [ -z "$T2" ]; then male "accesso di $EMAIL non riuscito"
  else
    c=$(richiesta GET "/rest/v1/documenti?select=id&collezione=eq.rilevazioni" "$T2")
    n=$(grep -o '"id"' /tmp/verifica.out | wc -l)
    [ "$c" = "200" ] && [ "$n" -gt 0 ] && bene "$EMAIL vede $n rilevazioni" || male "$EMAIL non vede rilevazioni (HTTP $c)"
  fi
fi

[ "$esito" = "0" ] && echo "Tutto a posto." || echo "Alcuni controlli non sono superati."
exit $esito
