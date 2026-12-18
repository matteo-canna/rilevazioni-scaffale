// Il vero backend.js (accesso, permessi, lavoro senza rete) con un server Supabase finto.
import { test, expect } from "./aiuti.mjs";

const SESSIONE = { access_token: "t", user: { id: "u1", email: "cliente@esempio.it", user_metadata: {} } };
const RIGA = { collezione: "rilevazioni", id: "a1", dati: { catena: "Market Alfa", luogo: "Torino", data: "2026-11-20", righe: [{ id: "r1", prodotto: "Stracchino", peso: 100, prezzo: 0.99 }], osservazioni: [] } };

test.describe("senza sessione", () => {
  test.use({ backendVero: { sessione: null } });
  test("mostra l'accesso e segnala la password sbagliata", async ({ page }) => {
    await page.goto("index.html");
    const accesso = page.locator("#bk-gate");
    await expect(accesso.getByRole("heading", { name: "Rilevazioni Scaffale" })).toBeVisible();
    await accesso.getByLabel("Email").fill("cliente@esempio.it");
    await accesso.getByLabel("Password").fill("sbagliata");
    await accesso.getByRole("button", { name: "Entra" }).click();
    await expect(accesso).toContainText("Email o password non corretti.");
    await accesso.getByLabel("Password").fill("giusta");
    await accesso.getByRole("button", { name: "Entra" }).click();
    await expect(accesso).toHaveCount(0);
    await expect(page.getByRole("link", { name: /Archivio/ })).toBeVisible();
  });
});

test.describe("utente non autorizzato", () => {
  test.use({ backendVero: { sessione: SESSIONE, autorizzato: false } });
  test("non entra nell'app", async ({ page }) => {
    await page.goto("index.html");
    await expect(page.getByRole("heading", { name: "Account non abilitato" })).toBeVisible();
  });
});

test.describe("utente autorizzato", () => {
  test.use({ backendVero: { sessione: SESSIONE, righe: { documenti: [RIGA] } } });

  test("vede l'archivio del server", async ({ page }) => {
    await page.goto("index.html#archivio");
    await expect(page.getByRole("listitem").filter({ hasText: "Market Alfa" })).toHaveCount(1);
  });

  test("senza rete le modifiche restano in coda e partono quando torna la connessione", async ({ page, context }) => {
    await page.goto("index.html#archivio");
    await expect(page.getByRole("listitem").filter({ hasText: "Market Alfa" })).toHaveCount(1);
    await page.evaluate(() => { window.__SB__.rete = false; });
    await context.setOffline(true);
    await page.evaluate(() => Backend.use("db").collection("rilevazioni").doc("b2").set({ catena: "Super Beta", luogo: "Torino", data: "2026-12-01", righe: [], osservazioni: [] }));
    await expect(page.locator("#bk-sync")).toHaveText("1 modifica in attesa di rete");
    await expect(page.getByRole("listitem").filter({ hasText: "Super Beta" })).toHaveCount(1);
    // la coda sopravvive a un riavvio dell'app
    expect(await page.evaluate(() => JSON.parse(localStorage.getItem(Backend.scope() + ":pending")).length)).toBe(1);
    await page.evaluate(() => { window.__SB__.rete = true; });
    await context.setOffline(false);
    await expect(page.locator("#bk-sync")).toHaveCount(0);
    const sulServer = await page.evaluate(() => window.__SB__.righe.documenti.map(r => r.id).sort());
    expect(sulServer).toEqual(["a1", "b2"]);
  });

  test("gli errori dell'app finiscono nella tabella errori del server", async ({ page }, info) => {
    info.annotations.push({ type: "errori-attesi" });
    await page.goto("index.html#archivio");
    await expect(page.getByRole("listitem").filter({ hasText: "Market Alfa" })).toHaveCount(1);
    await page.evaluate(() => setTimeout(() => { throw new Error("errore di prova"); }, 0));
    await expect.poll(() => page.evaluate(() => (window.__SB__.righe.errori || []).map(e => e.messaggio).join("|"))).toContain("errore di prova");
  });
});
