// Test della funzione "crea-accesso" senza Supabase vero.
// Avvia la funzione in un processo a parte con davanti un Supabase finto (ruoli, membri, amministrazione account).
// Avvio: deno test --allow-all --node-modules-dir=none supabase/functions/crea-accesso/index.test.ts
import { assert, assertEquals, assertMatch } from "jsr:@std/assert@1";

const CLIENTE = "00000000-0000-0000-0000-00000000000a";
type Stato = { responsabile: boolean; membri: string[]; esistenti: Set<string>; invitoRotto: boolean; creati: unknown[]; inviti: string[]; chiaviAdmin: string[] };
const stato: Stato = { responsabile: true, membri: ["nuovo@esempio.it"], esistenti: new Set(), invitoRotto: false, creati: [], inviti: [], chiaviAdmin: [] };

const finto = Deno.serve({ port: 0, onListen() {} }, async (req) => {
  const u = new URL(req.url);
  if (u.pathname === "/rest/v1/rpc/ha_ruolo") {
    const b = await req.json();
    return Response.json(stato.responsabile && b.p_cliente === CLIENTE && b.p_ruoli?.includes("responsabile"));
  }
  if (u.pathname === "/rest/v1/membri") {
    const email = (u.searchParams.get("email") || "").replace(/^eq\./, "");
    return Response.json(stato.membri.includes(email) ? [{ email }] : []);
  }
  if (u.pathname.startsWith("/auth/v1/")) {
    stato.chiaviAdmin.push(req.headers.get("apikey") || "");
    const b = await req.json();
    if (stato.esistenti.has(b.email)) return Response.json({ error_code: "email_exists", msg: "A user with this email address has already been registered" }, { status: 422 });
    if (u.pathname === "/auth/v1/invite") {
      if (stato.invitoRotto) return Response.json({ msg: "Error sending invite email" }, { status: 500 });
      stato.inviti.push(b.email); return Response.json({ id: "u1" });
    }
    if (u.pathname === "/auth/v1/admin/users") { stato.creati.push(b); return Response.json({ id: "u2" }); }
  }
  return new Response("non trovato", { status: 404 });
});
const base = `http://127.0.0.1:${finto.addr.port}`;

async function portaLibera() { const l = Deno.listen({ port: 0 }); const p = (l.addr as Deno.NetAddr).port; l.close(); return p; }

async function avviaFunzione() {
  const porta = await portaLibera();
  const proc = new Deno.Command(Deno.execPath(), {
    args: ["run", "--node-modules-dir=none", "--allow-net", "--allow-env", "--quiet", new URL("./index.ts", import.meta.url).pathname],
    env: { DENO_SERVE_ADDRESS: `tcp:127.0.0.1:${porta}`, SUPABASE_URL: base, SUPABASE_ANON_KEY: "anon", SUPABASE_SERVICE_ROLE_KEY: "chiave-servizio" },
    stdout: "null", stderr: "null",
  }).spawn();
  const url = `http://127.0.0.1:${porta}/`;
  for (let i = 0; i < 100; i++) { try { await fetch(url, { method: "OPTIONS" }).then(r => r.body?.cancel()); break; } catch { await new Promise(r => setTimeout(r, 100)); } }
  return { url, chiudi: async () => { proc.kill(); await proc.status; } };
}

const chiama = (url: string, body: unknown, auth = "Bearer token-utente") =>
  fetch(url, { method: "POST", headers: { Authorization: auth, "Content-Type": "application/json" }, body: JSON.stringify(body) })
    .then(async r => ({ status: r.status, json: await r.json() }));

Deno.test("crea-accesso", async (t) => {
  const f = await avviaFunzione();
  try {
    await t.step("senza login risponde 401", async () => {
      const r = await chiama(f.url, { cliente_id: CLIENTE, email: "nuovo@esempio.it" }, "");
      assertEquals(r.status, 401);
    });
    await t.step("chi non e' responsabile non crea account", async () => {
      stato.responsabile = false;
      const r = await chiama(f.url, { cliente_id: CLIENTE, email: "nuovo@esempio.it" });
      stato.responsabile = true;
      assertEquals(r.status, 403);
      assertEquals(stato.creati.length, 0);
    });
    await t.step("la persona deve essere gia' nell'elenco del cliente", async () => {
      const r = await chiama(f.url, { cliente_id: CLIENTE, email: "estraneo@esempio.it" });
      assertEquals(r.status, 404);
      assertEquals(stato.creati.length, 0);
    });
    await t.step("dati non validi", async () => {
      assertEquals((await chiama(f.url, { cliente_id: "x", email: "nuovo@esempio.it" })).status, 400);
      assertEquals((await chiama(f.url, { cliente_id: CLIENTE, email: "senza-chiocciola" })).status, 400);
    });
    await t.step("password temporanea: account confermato e password restituita", async () => {
      const r = await chiama(f.url, { cliente_id: CLIENTE, email: " Nuovo@Esempio.it " });
      assertEquals(r.status, 200);
      assertEquals(r.json.esito, "creato");
      assertMatch(r.json.password, /^[A-Za-z0-9]{4}-[A-Za-z0-9]{4}-[A-Za-z0-9]{4}$/);
      const creato = stato.creati.at(-1) as { email: string; password: string; email_confirm: boolean };
      assertEquals(creato.email, "nuovo@esempio.it");
      assertEquals(creato.password, r.json.password);
      assert(creato.email_confirm);
      assertEquals(stato.chiaviAdmin.at(-1), "chiave-servizio");
    });
    await t.step("account gia' esistente: non viene toccato", async () => {
      stato.esistenti.add("nuovo@esempio.it");
      const n = stato.creati.length;
      const r = await chiama(f.url, { cliente_id: CLIENTE, email: "nuovo@esempio.it" });
      stato.esistenti.clear();
      assertEquals(r.json.esito, "esistente");
      assertEquals(stato.creati.length, n);
    });
    await t.step("invito via email", async () => {
      const r = await chiama(f.url, { cliente_id: CLIENTE, email: "nuovo@esempio.it", modo: "invito", redirect: "https://app.esempio.it/" });
      assertEquals(r.json.esito, "invitato");
      assertEquals(stato.inviti.at(-1), "nuovo@esempio.it");
    });
    await t.step("invito non partito: errore chiaro", async () => {
      stato.invitoRotto = true;
      const r = await chiama(f.url, { cliente_id: CLIENTE, email: "nuovo@esempio.it", modo: "invito" });
      stato.invitoRotto = false;
      assertEquals(r.status, 502);
      assertEquals(r.json.codice, "email_failed");
    });
  } finally {
    await f.chiudi();
    await finto.shutdown();
  }
});
