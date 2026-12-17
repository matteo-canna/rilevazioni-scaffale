// Funzione server "analizza-foto": riceve le foto di una rilevazione dall'app,
// le fa leggere a Claude e restituisce le referenze in JSON.
// La chiave della Claude API resta qui (segreto ANTHROPIC_API_KEY), mai nell'app.
// Solo responsabili e rilevatori di un cliente (funzione autorizzato() nel database) possono usarla.
import Anthropic from "npm:@anthropic-ai/sdk@1.21.0";

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, apikey, content-type, x-client-info",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const MODELLO = Deno.env.get("MODELLO") || "claude-opus-5-5";
const EFFORT = Deno.env.get("EFFORT") || "medium";
const TIPI = new Set(["image/jpeg", "image/png", "image/webp"]);
const MAX_FOTO = 4;
const MAX_BYTES_B64 = 5_000_000; // limite per immagine della Claude API, in base64

const risposta = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { ...CORS, "Content-Type": "application/json" } });
const errore = (status: number, codice: string, messaggio: string) => risposta(status, { codice, messaggio });

async function autorizzato(authHeader: string): Promise<boolean> {
  const url = Deno.env.get("SUPABASE_URL")!;
  const anon = Deno.env.get("SUPABASE_ANON_KEY")!;
  const r = await fetch(`${url}/rest/v1/rpc/autorizzato`, {
    method: "POST",
    headers: { apikey: anon, Authorization: authHeader, "Content-Type": "application/json" },
    body: "{}",
  });
  return r.ok && (await r.json()) === true;
}

function leggiJson(testo: string): unknown {
  const t = testo.replace(/^\s*```(?:json)?\s*/i, "").replace(/\s*```\s*$/, "");
  try { return JSON.parse(t); } catch { /* prova a isolare l'oggetto */ }
  const a = t.indexOf("{"), b = t.lastIndexOf("}");
  if (a >= 0 && b > a) return JSON.parse(t.slice(a, b + 1));
  throw new Error("json");
}

const CHIAVE = Deno.env.get("ANTHROPIC_API_KEY");
const anthropic = CHIAVE ? new Anthropic({ apiKey: CHIAVE }) : null;

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS });
  if (req.method !== "POST") return errore(405, "unavailable", "Metodo non ammesso");

  const auth = req.headers.get("Authorization") || "";
  if (!auth.startsWith("Bearer ") || !(await autorizzato(auth))) {
    return errore(403, "not_granted", "Utente non autorizzato");
  }

  if (!anthropic) return errore(503, "not_configured", "Analisi foto non ancora attivata");

  let body: { prompt?: unknown; immagini?: { tipo?: unknown; dati?: unknown }[] };
  try { body = await req.json(); } catch { return errore(400, "image_rejected", "Richiesta non leggibile"); }
  const prompt = typeof body.prompt === "string" ? body.prompt : "";
  const immagini = Array.isArray(body.immagini) ? body.immagini : [];
  if (!prompt || !immagini.length || immagini.length > MAX_FOTO) {
    return errore(400, "image_rejected", `Servono da 1 a ${MAX_FOTO} foto per richiesta`);
  }
  for (const im of immagini) {
    if (typeof im?.dati !== "string" || !TIPI.has(String(im.tipo)) || im.dati.length > MAX_BYTES_B64) {
      return errore(413, "image_rejected", "Foto non valida o troppo grande");
    }
  }

  const content = [
    ...immagini.map((im) => ({
      type: "image" as const,
      source: { type: "base64" as const, media_type: im.tipo as "image/jpeg" | "image/png" | "image/webp", data: im.dati as string },
    })),
    { type: "text" as const, text: prompt },
  ];

  try {
    const stream = anthropic.beta.messages.stream({
      model: MODELLO,
      max_tokens: 32000,
      thinking: { type: "adaptive" },
      output_config: { effort: EFFORT },
      // se il modello declina la richiesta, il server la ripete sul modello di riserva consigliato
      betas: ["server-side-fallback-2026-07-01"],
      fallbacks: "default",
      messages: [{ role: "user", content }],
    // deno-lint-ignore no-explicit-any
    } as any);
    const msg = await stream.finalMessage();

    if (msg.stop_reason === "refusal") return errore(422, "refused", "Claude non ha elaborato queste foto");
    if (msg.stop_reason === "max_tokens") return errore(422, "invalid_json", "Risposta troppo lunga: usa meno foto per volta");
    const testo = msg.content.filter((b) => b.type === "text").map((b) => (b as { text: string }).text).join("");
    let risultato: unknown;
    try { risultato = leggiJson(testo); } catch { return errore(422, "invalid_json", "Risposta non leggibile"); }
    return risposta(200, { risultato, uso: msg.usage, modello: msg.model });
  } catch (e) {
    if (e instanceof Anthropic.RateLimitError) return errore(429, "rate_limited", "Limite di utilizzo raggiunto");
    if (e instanceof Anthropic.AuthenticationError || e instanceof Anthropic.PermissionDeniedError) {
      return errore(502, "no_credit", "Chiave Claude API non valida");
    }
    if (e instanceof Anthropic.BadRequestError) {
      const m = String(e.message || "");
      if (/credit|billing|balance/i.test(m)) return errore(502, "no_credit", "Credito Claude API esaurito");
      if (/image/i.test(m)) return errore(400, "image_rejected", "Una foto non è stata accettata");
      console.error("BadRequest", m);
      return errore(400, "unavailable", "Richiesta non accettata");
    }
    if (e instanceof Anthropic.APIError) {
      console.error("API", e.status, e.message);
      return errore(e.status === 529 ? 429 : 502, e.status === 529 ? "rate_limited" : "unavailable", "Servizio di analisi non disponibile");
    }
    console.error(e);
    return errore(500, "unavailable", "Errore interno");
  }
});
