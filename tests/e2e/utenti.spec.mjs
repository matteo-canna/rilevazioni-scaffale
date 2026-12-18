// Più clienti e utenti con ruoli: pannelli Cliente e Utenti nelle Impostazioni, limiti della sola lettura.
import { test, expect, apri } from "./aiuti.mjs";

const MEMBRI = [
  { email: "test@esempio.it", nome: "Prova", ruolo: "responsabile" },
  { email: "rilevatore@esempio.it", nome: "Rita Rilevatrice", ruolo: "rilevatore" },
];

test.describe("responsabile", () => {
  test.use({ datiTest: { multiCliente: true, membri: MEMBRI } });

  test("vede il cliente e l'elenco utenti, e aggiunge una persona", async ({ page }) => {
    await apri(page, "account");
    await expect(page.getByRole("heading", { name: "Cliente" })).toBeVisible();
    await expect(page.getByText("Il tuo ruolo: Responsabile")).toBeVisible();
    await expect(page.getByRole("heading", { name: "Utenti" })).toBeVisible();
    await expect(page.getByText("Rita Rilevatrice")).toBeVisible();
    // l'unico responsabile non si può togliere né declassare
    await expect(page.getByRole("combobox", { name: "Ruolo di test@esempio.it" })).toBeDisabled();

    await page.getByRole("button", { name: "Aggiungi utente" }).click();
    const form = page.locator(".ut-form");
    await form.getByRole("textbox", { name: "Email" }).fill("Nuovo@Esempio.it");
    await form.getByRole("textbox", { name: "Nome" }).fill("Nina Nuova");
    await form.getByRole("combobox", { name: "Ruolo" }).selectOption("lettura");
    await form.getByRole("button", { name: "Aggiungi", exact: true }).click();
    await expect(page.getByText("Nina Nuova")).toBeVisible();
    const membri = await page.evaluate(() => window.__TEST__.membri);
    expect(membri.find(m => m.email === "nuovo@esempio.it")).toMatchObject({ ruolo: "lettura", nome: "Nina Nuova" });
  });
});

test.describe("sola lettura", () => {
  test.use({ datiTest: { multiCliente: true, ruolo: "lettura" } });

  test("non vede Rilevazione, Utenti né Importa backup", async ({ page }) => {
    await apri(page);
    await expect(page.getByRole("link", { name: /Archivio/ })).toBeVisible();
    await expect(page.getByRole("link", { name: /^Rilevazione/ })).toHaveCount(0);
    await apri(page, "rileva");
    await expect(page.getByText("Il tuo ruolo è di sola lettura")).toBeVisible();
    await apri(page, "account");
    await expect(page.getByText("Il tuo ruolo: Sola lettura")).toBeVisible();
    await expect(page.getByRole("heading", { name: "Utenti" })).toHaveCount(0);
    await expect(page.getByRole("button", { name: /Importa backup/ })).toHaveCount(0);
  });
});

test.describe("più clienti", () => {
  test.use({ datiTest: { multiCliente: true, clienti: [
    { id: "00000000-0000-0000-0000-000000000001", nome: "Cliente di prova", ruolo: "responsabile" },
    { id: "00000000-0000-0000-0000-000000000002", nome: "Secondo cliente", ruolo: "rilevatore" },
  ] } });

  test("la home mostra il cliente in uso e le Impostazioni permettono di cambiarlo", async ({ page }) => {
    await apri(page);
    await expect(page.getByText("Cliente: Cliente di prova")).toBeVisible();
    await apri(page, "account");
    await expect(page.getByLabel("Passa a un altro cliente")).toContainText("Secondo cliente (Rilevatore)");
  });
});
