// Il percorso principale: foto -> analisi -> controllo -> salvataggio -> archivio.
import { readFileSync } from "node:fs";
import { test, expect, apri, registro, RISPOSTA_FOTO } from "./aiuti.mjs";

const FOTO = { name: "scaffale.png", mimeType: "image/png", buffer: readFileSync(new URL("../../web/icons/icon-192.png", import.meta.url)) };

async function aggiungiFoto(page, n = 1) {
  const input = page.locator('input[type=file][multiple]').first();
  await input.setInputFiles(Array.from({ length: n }, (_, i) => ({ ...FOTO, name: `scaffale-${i + 1}.png` })));
  await expect(page.getByText(`${n} foto · ${n} da analizzare`)).toBeVisible();
}

test.describe("percorso completo", () => {
  const SECONDA = { catena: null, luogo: null, osservazioni: [], righe: [{ id: null, prodotto: "Stracchino", peso: 100, produttore: "Latteria Due", prezzo: 0.99, reparto: "LS", iva: 0.04, incerti: [] }] };
  test.use({ datiTest: { foto: [RISPOSTA_FOTO, SECONDA] } });
test("foto analizzate, controllate e salvate finiscono nell'archivio", async ({ page }) => {
  await apri(page, "rileva");
  await aggiungiFoto(page, 3);
  await page.getByRole("button", { name: "Scegli e analizza 3 foto" }).click();
  const scelta = page.getByRole("dialog", { name: "Scegli le foto da analizzare" });
  await scelta.getByRole("button", { name: "Analizza 3 foto" }).click();
  await expect(page.locator("#status")).toContainText(/Fatto: 3 referenze da 3 foto/);
  await expect(page.getByRole("heading", { name: /Referenze di oggi \(3\)/ })).toBeVisible();

  // 3 foto con al massimo 2 per richiesta = 2 richieste; dalla seconda l'app manda le referenze già trovate
  const r = await registro(page);
  expect(r.analisi.map(a => a.foto)).toEqual([2, 1]);
  expect(r.analisi[1].prompt).toContain("Gorgonzola DOP dolce");

  await expect(page.locator("#h-catena")).toHaveValue("Market Alfa");
  await page.getByRole("button", { name: /Salva rilevazione · 3 referenze/ }).click();
  await expect(page.getByText("Rilevazione salvata")).toBeVisible();
  await expect(page.locator("body")).toHaveAttribute("data-view", "archivio");

  const salvata = (await registro(page)).scritture.find(s => s.col === "rilevazioni");
  expect(salvata.data).toMatchObject({ catena: "Market Alfa", luogo: "Torino", foto: 3 });
  expect(salvata.data.righe).toHaveLength(3);
  expect(salvata.data.righe[1]).toMatchObject({ prodotto: "Yogurt greco 0%", prezzo: 1.25, prezzo_promo: 0.99 });
  expect(salvata.data.osservazioni).toContain("Cartellino stracchino mancante");
});
});

test.describe("analisi senza insegna riconosciuta", () => {
  test.use({ datiTest: { foto: { catena: null, luogo: null, osservazioni: [], righe: [{ id: null, prodotto: "Stracchino", peso: 100, prezzo: 0.99, reparto: "LS", iva: 0.04, incerti: [] }] } } });
  test("chiede catena e luogo prima di salvare", async ({ page }) => {
    await apri(page, "rileva");
    await aggiungiFoto(page);
    await page.getByRole("button", { name: "Scegli e analizza 1 foto" }).click();
    await page.getByRole("dialog").getByRole("button", { name: "Analizza 1 foto" }).click();
    await page.getByRole("button", { name: /Salva rilevazione · 1 referenze/ }).click();
    await expect(page.getByText("Inserisci catena e luogo per salvare")).toBeVisible();
    await expect(page.locator("#h-catena")).toHaveAttribute("aria-invalid", "true");
    expect((await registro(page)).scritture).toEqual([]);
    await page.locator("#h-catena").fill("Super Beta");
    await page.locator("#h-luogo").fill("Moncalieri");
    await page.getByRole("button", { name: /Salva rilevazione/ }).click();
    await expect(page.getByText("Rilevazione salvata")).toBeVisible();
  });
});

for (const [codice, testo] of [
  ["not_configured", "non è ancora attiva"],
  ["rate_limited", "Riprova tra qualche minuto"],
  ["no_credit", "Credito del servizio di lettura foto esaurito"],
  ["unavailable", "Servizio di analisi non raggiungibile"],
]) {
  test.describe(`errore di analisi ${codice}`, () => {
    test.use({ datiTest: { foto: { errore: codice } } });
    test(`mostra un messaggio chiaro e tiene le foto (${codice})`, async ({ page }) => {
      await apri(page, "rileva");
      await aggiungiFoto(page);
      await page.getByRole("button", { name: "Scegli e analizza 1 foto" }).click();
      await page.getByRole("dialog").getByRole("button", { name: "Analizza 1 foto" }).click();
      await expect(page.locator("#status")).toContainText(testo);
      await expect(page.getByRole("button", { name: "Scegli e analizza 1 foto" })).toBeVisible();
    });
  });
}

test.describe("salvataggio rifiutato dal server", () => {
  test.use({ datiTest: { scritturaNegata: true } });
  test("avvisa che mancano i permessi e non perde la rilevazione", async ({ page }) => {
    await apri(page, "rileva");
    await aggiungiFoto(page);
    await page.getByRole("button", { name: "Scegli e analizza 1 foto" }).click();
    await page.getByRole("dialog").getByRole("button", { name: "Analizza 1 foto" }).click();
    await page.getByRole("button", { name: /Salva rilevazione/ }).click();
    await expect(page.getByText("Non hai i permessi per salvare in questo archivio")).toBeVisible();
    await expect(page.getByRole("heading", { name: /Referenze di oggi \(2\)/ })).toBeVisible();
  });
});

test("la rilevazione in corso resta dopo aver ricaricato la pagina", async ({ page }) => {
  await apri(page, "rileva");
  await aggiungiFoto(page);
  await page.getByRole("button", { name: "Scegli e analizza 1 foto" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Analizza 1 foto" }).click();
  await expect(page.getByRole("heading", { name: /Referenze di oggi \(2\)/ })).toBeVisible();
  await page.reload();
  await expect(page.getByRole("heading", { name: /Referenze di oggi \(2\)/ })).toBeVisible();
});

test("scelta foto: focus confinato, Esc torna al comando e conserva le foto", async ({page}) => {
  await apri(page,"rileva");
  await aggiungiFoto(page, 2);
  const open = page.getByRole("button",{name:"Scegli e analizza 2 foto"});
  await open.focus(); await open.click();
  const dialog = page.getByRole("dialog");
  await expect(dialog).toBeVisible();
  for (const key of ["Shift+Tab","Tab","Tab"]) {
    await page.keyboard.press(key);
    expect(await dialog.evaluate(el => el.contains(document.activeElement))).toBe(true);
  }
  await page.keyboard.press("Escape");
  await expect(dialog).toHaveCount(0);
  await expect(open).toBeFocused();
});
