// Funzioni comuni ai test dell'interfaccia.
import { test as base, expect } from "@playwright/test";
import { readFileSync } from "node:fs";

const leggi = p => readFileSync(new URL(p, import.meta.url), "utf8");
export const ARCHIVIO = JSON.parse(leggi("../dati/archivio.json"));
export const RISPOSTA_FOTO = JSON.parse(leggi("../dati/risposta-foto.json"));
const BACKEND_FINTO = leggi("./backend-finto.js");
const SUPABASE_FINTO = leggi("./supabase-finto.js");

/* Messaggi della console che non sono errori dell'app */
const IGNORA = [/Failed to load resource.*(overpass|nominatim|openstreetmap)/i, /favicon/i];

export const test = base.extend({
  // opzioni per il backend finto, modificabili con test.use({ datiTest: {...} })
  datiTest: [{}, { option: true }],
  // { ... } = prova il vero backend.js con un client Supabase finto (stato iniziale di window.__SB__)
  backendVero: [null, { option: true }],
  page: async ({ page, datiTest, backendVero }, use, info) => {
    const errori = [];
    page.on("pageerror", e => errori.push("Eccezione: " + (e.stack || e.message)));
    page.on("console", m => { if (m.type() === "error" && !IGNORA.some(r => r.test(m.text()))) errori.push("console.error: " + m.text()); });
    // niente servizi esterni durante i test
    await page.route(/overpass|nominatim|openstreetmap|fonts\.(googleapis|gstatic)/, r => r.fulfill({ status: 200, contentType: "application/json", body: "{\"elements\":[]}" }));
    if (backendVero) {
      await page.route("**/vendor/supabase.js", r => r.fulfill({ contentType: "text/javascript", body: SUPABASE_FINTO }));
      await page.addInitScript(sb => { window.__SB_INIZIO__ = sb; }, backendVero);
    } else {
      await page.route("**/js/backend.js", r => r.fulfill({ contentType: "text/javascript", body: BACKEND_FINTO }));
    }
    await page.route("**/sw.js", r => r.fulfill({ contentType: "text/javascript", body: "" }));
    const preparazione = { dati: ARCHIVIO, foto: RISPOSTA_FOTO, ...datiTest };
    await page.addInitScript(t => {
      // le funzioni (foto: i => ...) non passano: si usano solo valori JSON
      window.__TEST__ = t;
      // niente geolocalizzazione reale
      try { Object.defineProperty(navigator, "geolocation", { value: { getCurrentPosition: (_ok, ko) => ko({ code: 1, message: "negato nei test" }), watchPosition: () => 0, clearWatch() {} } }); } catch {}
    }, preparazione);
    await use(page);
    if (!info.annotations.some(a => a.type === "errori-attesi")) expect(errori, "Errori JavaScript nella pagina").toEqual([]);
  },
});
export { expect };

/** Apre l'app su una sezione e aspetta che l'archivio sia caricato */
export async function apri(page, sezione = "home") {
  await page.goto("index.html#" + sezione);
  await expect(page.locator("#avvio")).toHaveCount(0, { timeout: 15_000 }).catch(async () => {
    await expect(page.locator("#avvio")).toHaveClass(/via/);
  });
  await expect(page.locator("#main")).not.toBeEmpty();
}

/** Registro di ciò che l'app ha chiesto al backend finto */
export const registro = page => page.evaluate(() => {
  const r = window.__TEST__.registro;
  return { scritture: r.scritture, analisi: r.analisi, download: r.download.map(d => ({ filename: d.filename, size: d.size })), errori: r.errori };
});
