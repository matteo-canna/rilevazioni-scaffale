// Test della funzione "automatismi" senza rete né servizio email veri.
// Avvio: deno test --allow-all --node-modules-dir=none supabase/functions/automatismi/index.test.ts
import { assert, assertEquals } from "jsr:@std/assert@1";
import { eseguiCliente, emailPromemoria, emailReport, impostazioni } from "./index.ts";
import { Calcoli } from "./calcoli.ts";

const dati = JSON.parse(await Deno.readTextFile(new URL("../../../tests/dati/archivio.json", import.meta.url)));
const archivio = (imp: Record<string, unknown>, agg = "2026-12-01T10:00:00Z") => ({
  rilevazioni: dati.filter((d: any) => d.collection === "rilevazioni").map((d: any) => ({ ...d.data, id: d.id, _agg: agg })),
  nomi: dati.find((d: any) => d.collection === "config" && d.id === "nomi")?.data || { voci: [] },
  negozi: { voci: [{ catena: "Market Alfa", luogo: "Torino", ogni: 7 }] },
  giri: { voci: [{ id: "g1", data: "2026-12-16", nome: "Giro prova", tappe: [{ catena: "Market Alfa", luogo: "Torino" }] }] },
  impostazioni: imp,
});

// Supabase finto: stato, registro e utenti abilitati
function supabaseFinto(abilitati: string[]) {
  const mem: { stato: any; registro: any[] } = { stato: {}, registro: [] };
  const q = (tab: string) => {
    const o: any = {
      select: () => o, eq: () => o, order: () => o, limit: () => o,
      maybeSingle: async () => ({ data: { dati: mem.stato } }),
      upsert: async (r: any) => { mem.stato = r.dati; return {}; },
      insert: async (r: any) => { mem.registro.push(r); return {}; },
      then: (ok: any) => ok(tab === "utenti_autorizzati" ? { data: abilitati.map(email => ({ email })) } : { data: [] }),
    };
    return o;
  };
  return { sb: { from: q } as any, mem };
}

Deno.test("promemoria e report si costruiscono dai dati", () => {
  const c = new Calcoli(archivio({}));
  const s = impostazioni({ appUrl: "https://esempio.it/" });
  const p = emailPromemoria(c, s, "2026-12-14", 7);
  assert(p && p.html.includes("Giro prova") && p.html.includes("google.com/maps"));
  const date = c.a.rilevazioni.map((r: any) => r.data).sort();
  const r = emailReport(c, s, date[0], date[date.length - 1], "settimana");
  assert(r);
  assertEquals(r.allegati.map(a => a.nome.split(".").pop()), ["pdf", "xlsx"]);
  assertEquals(String.fromCharCode(...r.allegati[0].dati.slice(0, 4)), "%PDF");
  assertEquals(emailReport(c, s, "2020-01-01", "2020-01-07", "settimana"), null); // periodo vuoto: niente email
});

Deno.test("giro orario: orari, niente doppioni, solo destinatari abilitati", async () => {
  Deno.env.set("EMAIL_API_KEY", "prova"); Deno.env.set("EMAIL_MITTENTE", "app@esempio.it");
  const inviate: any[] = [];
  const fetchVero = globalThis.fetch;
  globalThis.fetch = (async (_u: unknown, o: any) => { inviate.push(JSON.parse(o.body)); return new Response("{}", { status: 201 }); }) as typeof fetch;
  try {
    const { sb, mem } = supabaseFinto(["Cliente@Esempio.it"]);
    const imp = { destinatari: ["cliente@esempio.it", "estraneo@altro.it"], ora: 7, promemoria: "entrambi", reportSettimanale: true, giornoReport: 1, reportMensile: true };
    const cl: any = { chiave: "unico", id: null, archivio: archivio(imp) };
    await eseguiCliente(sb, cl, new Date("2026-12-14T05:30:00Z")); // lunedì 6:30 a Roma: prima dell'ora scelta
    assertEquals(inviate.length, 0);
    await eseguiCliente(sb, cl, new Date("2026-12-14T06:30:00Z")); // lunedì 7:30
    assertEquals(inviate.map(m => m.subject.split(":")[0]), ["Visite della settimana"]);
    assertEquals(inviate[0].to, [{ email: "cliente@esempio.it" }]);
    await eseguiCliente(sb, cl, new Date("2026-12-14T07:30:00Z")); // stessa giornata: niente di nuovo
    assertEquals(inviate.length, 1);
    assertEquals(mem.stato.reportMese, "2026-11"); // il mese vecchio non viene mandato in arretrato
    assertEquals(mem.registro.length, 1);
  } finally { globalThis.fetch = fetchVero; }
});
