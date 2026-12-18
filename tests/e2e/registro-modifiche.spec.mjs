// Registro modifiche (GDPR): elenco, dettaglio di cosa è cambiato, esportazione, permessi.
import { test, expect, apri, registro } from "./aiuti.mjs";

const MODIFICHE = [
  { id: 3, quando: "2026-12-17T17:40:00Z", email: "rilevatore@esempio.it", azione: "modifica", collezione: "rilevazioni", documento_id: "penny-prova-2026-11-30", descrizione: "Penny Prova · 30/11/2026 · 2 prezzi",
    prima: { catena: "Penny", luogo: "Prova", data: "2026-11-30", righe: [{ id: "a", prodotto: "Yogurt greco", peso: 150, marchio: "Fage", prezzo: 1.75 }, { id: "b", prodotto: "Mozzarella", peso: 125, prezzo: 0.89 }] },
    dopo: { catena: "Penny", luogo: "Prova", data: "2026-11-30", righe: [{ id: "a", prodotto: "Yogurt greco", peso: 150, marchio: "Fage", prezzo: 1.65 }, { id: "c", prodotto: "Ricotta", peso: 250, prezzo: 1.29 }] } },
  { id: 2, quando: "2026-12-17T17:30:00Z", email: "test@esempio.it", azione: "inserimento", collezione: "rilevazioni", documento_id: "penny-prova-2026-11-30", descrizione: "Penny Prova · 30/11/2026 · 2 prezzi", prima: null, dopo: { righe: [{}, {}] } },
  { id: 1, quando: "2026-12-17T17:20:00Z", email: "test@esempio.it", azione: "eliminazione", collezione: "config", documento_id: "negozi", descrizione: "Punti vendita", prima: { voci: [] }, dopo: null },
];
const pannello = page => page.locator("section", { has: page.getByRole("heading", { name: "Registro modifiche" }) });

test.describe("con modifiche registrate", () => {
  test.use({ datiTest: { modifiche: MODIFICHE } });

  test("mostra chi ha modificato cosa e il dettaglio dei prezzi cambiati", async ({ page }) => {
    await apri(page, "account");
    const p = pannello(page);
    await expect(p.getByText("Penny Prova · 30/11/2026 · 2 prezzi")).toHaveCount(2);
    await expect(p.getByText("rilevatore@esempio.it")).toBeVisible();
    await expect(p.getByText("Eliminazione")).toBeVisible();
    await p.getByRole("button", { name: /Modifica.*rilevatore@esempio\.it/ }).click();
    await expect(p.getByText("Aggiunto: Ricotta, 250 g a 1,29 €")).toBeVisible();
    await expect(p.getByText("Tolto: Mozzarella, 125 g")).toBeVisible();
    await expect(p.getByText("Yogurt greco, 150 g, Fage: prezzo 1,75 → 1,65")).toBeVisible();
  });

  test("scarica il registro in Excel", async ({ page }) => {
    await apri(page, "account");
    await pannello(page).getByRole("button", { name: "Scarica in Excel" }).click();
    await expect.poll(async () => (await registro(page)).download.map(d => d.filename)).toContainEqual(expect.stringMatching(/^registro-modifiche-\d{4}-\d{2}-\d{2}\.xlsx$/));
  });
});

test.describe("script non ancora eseguito sul server", () => {
  test.use({ datiTest: { registroSpento: true } });
  test("lo dice invece di mostrare un errore", async ({ page }) => {
    await apri(page, "account");
    await expect(pannello(page).getByText("Il registro non è ancora attivo sul server")).toBeVisible();
  });
});

test.describe("utente rilevatore", () => {
  test.use({ datiTest: { ruolo: "rilevatore", modifiche: MODIFICHE } });
  test("non vede il registro", async ({ page }) => {
    await apri(page, "account");
    await expect(page.getByRole("heading", { name: "Registro modifiche" })).toHaveCount(0);
  });
});
