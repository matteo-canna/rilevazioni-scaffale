// Test della funzione "analizza-foto" senza rete né Claude API vera.
// Avvia la funzione in un processo a parte e le mette davanti due server finti:
//   - Supabase (autorizzazione utente e tabella errori)
//   - Claude API (risposta in streaming come quella vera)
// Avvio: deno test --allow-all --node-modules-dir=none supabase/functions/analizza-foto/index.test.ts
import { assert, assertEquals, assertMatch } from "jsr:@std/assert@1";

type Stato = { autorizzato: boolean; risposta: string | { status: number; body: unknown }; stopReason: string; errori: unknown[]; richieste: unknown[] };
const stato: Stato = { autorizzato: true, risposta: "", stopReason: "end_turn", errori: [], richieste: [] };

function sse(testo: string, stopReason: string) {
  const ev = (type: string, data: unknown) => `event: ${type}\ndata: ${JSON.stringify({ type, ...data as object })}\n\n`;
  return [
    ev("message_start", { message: { id: "msg_test", type: "message", role: "assistant", model: "claude-test", content: [], stop_reason: null, stop_sequence: null, usage: { input_tokens: 10, output_tokens: 1 } } }),
    ev("content_block_start", { index: 0, content_block: { type: "text", text: "" } }),
    ev("content_block_delta", { index: 0, delta: { type: "text_delta", text: testo } }),
    ev("content_block_stop", { index: 0 }),
    ev("message_delta", { delta: { stop_reason: stopReason, stop_sequence: null }, usage: { output_tokens: 20 } }),
    ev("message_stop", {}),
  ].join("");
}

// un solo server finto per Supabase e per la Claude API
const finto = Deno.serve({ port: 0, onListen() {} }, async (req) => {
  const u = new URL(req.url);
  if (u.pathname === "/rest/v1/rpc/autorizzato") return Response.json(stato.autorizzato);
  if (u.pathname === "/rest/v1/errori") { stato.errori.push(await req.json()); return new Response(null, { status: 201 }); }
  if (u.pathname === "/v1/messages") {
    stato.richieste.push(await req.json());
    if (typeof stato.risposta !== "string") return Response.json(stato.risposta.body, { status: stato.risposta.status });
    return new Response(sse(stato.risposta, stato.stopReason), { headers: { "content-type": "text/event-stream" } });
  }
  return new Response("non trovato", { status: 404 });
});
const base = `http://127.0.0.1:${finto.addr.port}`;

async function portaLibera() { const l = Deno.listen({ port: 0 }); const p = (l.addr as Deno.NetAddr).port; l.close(); return p; }

async function avviaFunzione(env: Record<string, string>) {
  const porta = await portaLibera();
  const cmd = new Deno.Command(Deno.execPath(), {
    args: ["run", "--node-modules-dir=none", "--allow-net", "--allow-env", "--allow-read", "--quiet", new URL("./index.ts", import.meta.url).pathname],
    env: { DENO_SERVE_ADDRESS: `tcp:127.0.0.1:${porta}`, SUPABASE_URL: base, SUPABASE_ANON_KEY: "anon", SUPABASE_SERVICE_ROLE_KEY: "servizio", ANTHROPIC_BASE_URL: base, ...env },
    stdout: "null", stderr: "null",
  });
  const proc = cmd.spawn();
  const url = `http://127.0.0.1:${porta}/`;
  for (let i = 0; i < 100; i++) { try { await fetch(url, { method: "OPTIONS" }).then(r => r.body?.cancel()); break; } catch { await new Promise(r => setTimeout(r, 100)); } }
  return { url, chiudi: async () => { proc.kill(); await proc.status; } };
}

const FOTO = { tipo: "image/jpeg", dati: btoa("finta-foto") };
const chiama = (url: string, body: unknown, auth = "Bearer token-utente") =>
  fetch(url, { method: "POST", headers: { Authorization: auth, "Content-Type": "application/json" }, body: JSON.stringify(body) })
    .then(async r => ({ status: r.status, json: await r.json() }));

Deno.test("analizza-foto", async (t) => {
  const conChiave = await avviaFunzione({ ANTHROPIC_API_KEY: "chiave-finta" });
  const senzaChiave = await avviaFunzione({ ANTHROPIC_API_KEY: "" });
  try {
    await t.step("rifiuta chi non ha fatto l'accesso o non è autorizzato", async () => {
      assertEquals((await chiama(conChiave.url, { prompt: "x", immagini: [FOTO] }, "")).status, 403);
      stato.autorizzato = false;
      const r = await chiama(conChiave.url, { prompt: "x", immagini: [FOTO] });
      stato.autorizzato = true;
      assertEquals(r.status, 403);
      assertEquals(r.json.codice, "not_granted");
    });

    await t.step("senza chiave Claude API risponde 'non ancora attiva'", async () => {
      const r = await chiama(senzaChiave.url, { prompt: "x", immagini: [FOTO] });
      assertEquals(r.status, 503);
      assertEquals(r.json.codice, "not_configured");
    });

    await t.step("controlla numero, tipo e dimensione delle foto", async () => {
      assertEquals((await chiama(conChiave.url, { prompt: "x", immagini: [] })).json.codice, "image_rejected");
      assertEquals((await chiama(conChiave.url, { prompt: "x", immagini: Array(5).fill(FOTO) })).status, 400);
      assertEquals((await chiama(conChiave.url, { prompt: "x", immagini: [{ tipo: "image/gif", dati: "x" }] })).status, 413);
      assertEquals((await chiama(conChiave.url, { prompt: "x", immagini: [{ tipo: "image/jpeg", dati: "x".repeat(5_000_001) }] })).status, 413);
    });

    await t.step("legge il JSON di Claude anche dentro un blocco ```json", async () => {
      stato.risposta = '```json\n{"catena":"Market Alfa","righe":[{"prodotto":"Stracchino","prezzo":0.99}]}\n```';
      const r = await chiama(conChiave.url, { prompt: "Leggi i prezzi", immagini: [FOTO, FOTO] });
      assertEquals(r.status, 200);
      assertEquals(r.json.risultato.catena, "Market Alfa");
      assertEquals(r.json.risultato.righe[0].prodotto, "Stracchino");
      const inviata = stato.richieste.at(-1) as { messages: { content: { type: string }[] }[] };
      assertEquals(inviata.messages[0].content.map(c => c.type), ["image", "image", "text"]);
    });

    await t.step("risposta non leggibile: errore chiaro e registrato", async () => {
      stato.risposta = "Non riesco a leggere i cartellini.";
      const prima = stato.errori.length;
      const r = await chiama(conChiave.url, { prompt: "x", immagini: [FOTO] });
      assertEquals(r.json.codice, "invalid_json");
      assertEquals(stato.errori.length, prima + 1);
      assertMatch(JSON.stringify(stato.errori.at(-1)), /"origine":"server"/);
    });

    await t.step("risposta troppo lunga e rifiuto del modello", async () => {
      stato.risposta = "{}"; stato.stopReason = "max_tokens";
      assertEquals((await chiama(conChiave.url, { prompt: "x", immagini: [FOTO] })).json.codice, "invalid_json");
      stato.stopReason = "refusal";
      assertEquals((await chiama(conChiave.url, { prompt: "x", immagini: [FOTO] })).json.codice, "refused");
      stato.stopReason = "end_turn";
    });

    await t.step("errori della Claude API tradotti per l'app", async () => {
      const err = (status: number, type: string, message: string) => ({ status, body: { type: "error", error: { type, message } } });
      stato.risposta = err(429, "rate_limit_error", "troppe richieste");
      assertEquals((await chiama(conChiave.url, { prompt: "x", immagini: [FOTO] })).json.codice, "rate_limited");
      stato.risposta = err(401, "authentication_error", "invalid x-api-key");
      assertEquals((await chiama(conChiave.url, { prompt: "x", immagini: [FOTO] })).json.codice, "no_credit");
      stato.risposta = err(400, "invalid_request_error", "Your credit balance is too low");
      assertEquals((await chiama(conChiave.url, { prompt: "x", immagini: [FOTO] })).json.codice, "no_credit");
      const prima = stato.errori.length;
      stato.risposta = err(500, "api_error", "errore interno");
      const r = await chiama(conChiave.url, { prompt: "x", immagini: [FOTO] });
      assertEquals(r.json.codice, "unavailable");
      assert(stato.errori.length > prima, "errore della Claude API registrato");
    });
  } finally {
    await conChiave.chiudi(); await senzaChiave.chiudi(); await finto.shutdown();
  }
});
