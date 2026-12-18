// L'app vera contro un server Supabase vero (usato dal workflow "Server privato" dopo lo spostamento dei dati).
// Parte solo se sono impostati SERVER_URL, SERVER_CHIAVE, SERVER_EMAIL e SERVER_PASSWORD.
import { test, expect } from "@playwright/test";

const { SERVER_URL, SERVER_CHIAVE, SERVER_EMAIL, SERVER_PASSWORD } = process.env;
test.skip(!SERVER_URL || !SERVER_CHIAVE || !SERVER_EMAIL || !SERVER_PASSWORD, "serve un server vero (SERVER_URL, SERVER_CHIAVE, SERVER_EMAIL, SERVER_PASSWORD)");
test.describe.configure({ mode: "serial" });

test.beforeEach(async ({ page }) => {
  await page.route("**/config.js", r => r.fulfill({ contentType: "text/javascript",
    body: `window.RILEVAZIONI_CONFIG = ${JSON.stringify({ supabaseUrl: SERVER_URL, supabaseAnonKey: SERVER_CHIAVE, webAppUrl: "http://127.0.0.1:5174/" })};` }));
  await page.route(/overpass|nominatim|openstreetmap/, r => r.fulfill({ status: 200, contentType: "application/json", body: "{\"elements\":[]}" }));
});

test("accesso con la password di prima, archivio, salvataggio e aggiornamento in tempo reale", async ({ page, browser }) => {
  const errori = [];
  page.on("pageerror", e => errori.push(e.message));
  await page.goto("index.html#archivio");
  const accesso = page.locator("#bk-gate");
  await accesso.getByLabel("Email").fill(SERVER_EMAIL);
  await accesso.getByLabel("Password").fill(SERVER_PASSWORD);
  await accesso.getByRole("button", { name: "Entra" }).click();
  await expect(accesso).toHaveCount(0, { timeout: 15_000 });
  await expect(page.getByRole("listitem").filter({ hasText: "Market Alfa" })).toHaveCount(1, { timeout: 15_000 });
  await expect(page.getByRole("listitem").filter({ hasText: "Super Beta" })).toHaveCount(1);

  // un secondo dispositivo con lo stesso account vede subito la nuova rilevazione
  const altro = await browser.newPage();
  await altro.route("**/config.js", r => r.fulfill({ contentType: "text/javascript", body: `window.RILEVAZIONI_CONFIG = ${JSON.stringify({ supabaseUrl: SERVER_URL, supabaseAnonKey: SERVER_CHIAVE })};` }));
  await altro.goto("index.html#archivio");
  await altro.locator("#bk-gate").getByLabel("Email").fill(SERVER_EMAIL);
  await altro.locator("#bk-gate").getByLabel("Password").fill(SERVER_PASSWORD);
  await altro.locator("#bk-gate").getByRole("button", { name: "Entra" }).click();
  await expect(altro.getByRole("listitem").filter({ hasText: "Market Alfa" })).toHaveCount(1, { timeout: 15_000 });

  await page.evaluate(() => Backend.use("db").collection("rilevazioni").doc("gamma-torino-2026-12-17").set({ catena: "Iper Gamma", luogo: "Torino", data: "2026-12-17", righe: [{ id: "r1", prodotto: "Stracchino", peso: 100, prezzo: 1.09 }], osservazioni: [] }));
  await expect(altro.getByRole("listitem").filter({ hasText: "Iper Gamma" })).toHaveCount(1, { timeout: 15_000 });
  await page.evaluate(() => Backend.use("db").collection("rilevazioni").doc("gamma-torino-2026-12-17").delete());
  await expect(altro.getByRole("listitem").filter({ hasText: "Iper Gamma" })).toHaveCount(0, { timeout: 15_000 });
  expect(errori).toEqual([]);
});
