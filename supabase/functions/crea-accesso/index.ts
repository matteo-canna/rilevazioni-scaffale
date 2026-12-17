// Rilevazioni Scaffale: crea l'account di una persona appena aggiunta a un cliente.
// La chiama un responsabile dalle Impostazioni, dopo aver aggiunto l'email in "membri".
//   modo "password": crea l'account con una password temporanea e la restituisce una volta sola
//                    (funziona sempre, anche senza un servizio email configurato)
//   modo "invito"  : manda l'email di invito di Supabase (serve un SMTP configurato in Authentication > Emails)
// Non tocca mai account gia' esistenti: in quel caso la persona entra con la sua password e trova il nuovo cliente.
const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, apikey, content-type, x-client-info",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const URL_SB = Deno.env.get("SUPABASE_URL")!;
const ANON = Deno.env.get("SUPABASE_ANON_KEY")!;
const SERVIZIO = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;

const risposta = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { ...CORS, "Content-Type": "application/json" } });
const errore = (status: number, codice: string, messaggio: string) => risposta(status, { codice, messaggio });

// Chiamata al database con il login di chi fa la richiesta: valgono le sue regole di accesso.
async function comeUtente(auth: string, percorso: string, init: RequestInit = {}) {
  return await fetch(`${URL_SB}/rest/v1/${percorso}`, {
    ...init,
    headers: { apikey: ANON, Authorization: auth, "Content-Type": "application/json", ...(init.headers || {}) },
  });
}
// Chiamata all'amministrazione degli account, con la chiave di servizio (resta solo sul server).
async function admin(percorso: string, body: unknown) {
  const headers: Record<string, string> = { apikey: SERVIZIO, "Content-Type": "application/json" };
  if (SERVIZIO.startsWith("eyJ")) headers.Authorization = `Bearer ${SERVIZIO}`;
  return await fetch(`${URL_SB}/auth/v1/${percorso}`, { method: "POST", headers, body: JSON.stringify(body) });
}

function passwordTemporanea() {
  const alfabeto = "abcdefghijkmnpqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  const b = crypto.getRandomValues(new Uint8Array(12));
  return Array.from(b, (x) => alfabeto[x % alfabeto.length]).join("").replace(/(.{4})(?!$)/g, "$1-");
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS });
  if (req.method !== "POST") return errore(405, "unavailable", "Metodo non ammesso");
  const auth = req.headers.get("Authorization") || "";
  if (!auth.startsWith("Bearer ")) return errore(401, "not_granted", "Accesso richiesto");

  let body: { cliente_id?: unknown; email?: unknown; modo?: unknown; redirect?: unknown };
  try { body = await req.json(); } catch { return errore(400, "invalid_argument", "Richiesta non leggibile"); }
  const cliente = String(body.cliente_id || "");
  const email = String(body.email || "").trim().toLowerCase();
  const modo = body.modo === "invito" ? "invito" : "password";
  if (!/^[0-9a-f-]{36}$/i.test(cliente) || !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) {
    return errore(400, "invalid_argument", "Cliente o email non validi");
  }

  // 1. chi chiama deve essere responsabile di quel cliente
  const r = await comeUtente(auth, "rpc/ha_ruolo", {
    method: "POST", body: JSON.stringify({ p_cliente: cliente, p_ruoli: ["responsabile"] }),
  });
  if (!r.ok || (await r.json()) !== true) return errore(403, "not_granted", "Solo un responsabile puo' dare l'accesso");

  // 2. la persona deve essere gia' stata aggiunta a quel cliente (lo vede solo un responsabile)
  const m = await comeUtente(auth, `membri?select=email&cliente_id=eq.${cliente}&email=eq.${encodeURIComponent(email)}`);
  if (!m.ok || !(await m.json()).length) return errore(404, "invalid_argument", "Aggiungi prima la persona all'elenco utenti");

  // 3. crea l'account
  if (modo === "invito") {
    const redirect = typeof body.redirect === "string" && /^https:\/\//.test(body.redirect) ? body.redirect : "";
    const inv = await admin(`invite${redirect ? `?redirect_to=${encodeURIComponent(redirect)}` : ""}`, { email });
    if (inv.ok) return risposta(200, { esito: "invitato" });
    const e = await inv.json().catch(() => ({}));
    if (inv.status === 422 || /already|exists|registered/i.test(JSON.stringify(e))) return risposta(200, { esito: "esistente" });
    console.error("invito non riuscito", inv.status, e);
    return errore(502, "email_failed", "Email di invito non partita: usa la password temporanea oppure configura l'invio email in Supabase");
  }

  const password = passwordTemporanea();
  const cr = await admin("admin/users", { email, password, email_confirm: true });
  if (cr.ok) return risposta(200, { esito: "creato", password });
  const e = await cr.json().catch(() => ({}));
  if (cr.status === 422 || /already|exists|registered/i.test(JSON.stringify(e))) return risposta(200, { esito: "esistente" });
  console.error("creazione account non riuscita", cr.status, e);
  return errore(502, "unavailable", "Account non creato, riprova tra poco");
});
