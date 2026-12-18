// Ogni sezione dell'app si apre senza errori, su PC e su iPhone.
// Le sezioni sono lette dall'app stessa (VIEWS): quelle nuove vengono provate in automatico.
import { test, expect, apri } from "./aiuti.mjs";

test("la home mostra Rilevazione e Archivio con il numero di rilevazioni", async ({ page }) => {
  await apri(page);
  await expect(page.getByRole("link", { name: /Rilevazione/ })).toBeVisible();
  await expect(page.getByRole("link", { name: /Archivio/ })).toContainText("3 rilevazioni salvate");
});

test("tutte le sezioni si aprono senza errori", async ({ page }) => {
  await apri(page);
  const sezioni = await page.evaluate(() => VIEWS);
  expect(sezioni.length).toBeGreaterThan(3);
  for (const s of sezioni) {
    await test.step(s, async () => {
      await page.evaluate(h => { location.hash = h; }, s);
      await expect(page.locator("body")).toHaveAttribute("data-view", s);
      await expect(page.locator("#main")).not.toBeEmpty();
      // nessuna scritta "null", "undefined" o "NaN" finita nell'interfaccia
      const testo = await page.locator("#main").innerText();
      expect(testo, `testo della sezione ${s}`).not.toMatch(/\b(undefined|NaN)\b|(^|\s)null(\s|$)/);
    });
  }
});

test("tutti i collegamenti interni portano a una sezione valida", async ({ page }) => {
  await apri(page);
  const sezioni = await page.evaluate(() => VIEWS);
  const visti = new Set();
  for (const s of sezioni) {
    await page.evaluate(h => { location.hash = h; }, s);
    for (const href of await page.locator('a[href^="#"]').evaluateAll(as => as.map(a => a.getAttribute("href")))) visti.add(href.slice(1));
  }
  const alias = ["prezzi", "nuova", ""];
  for (const h of visti) expect([...sezioni, ...alias], `collegamento #${h}`).toContain(h);
});

test("l'archivio elenca le rilevazioni per mese e apre il dettaglio", async ({ page }) => {
  await apri(page, "archivio");
  await expect(page.getByRole("heading", { name: /novembre 2026/i })).toBeVisible();
  await expect(page.getByRole("heading", { name: /ottobre 2026/i })).toBeVisible();
  await page.getByRole("listitem").filter({ hasText: "Super Beta" }).first().click();
  await expect(page.locator(".det")).toBeVisible();
  const valori = () => page.locator(".det input").evaluateAll(xs => xs.map(x => x.value));
  await expect.poll(valori).toContain("Stracchino");
  await expect(page.locator(".det")).toContainText("Scaduto da 1 gg");
});

test("la ricerca nell'archivio filtra per insegna", async ({ page }) => {
  await apri(page, "archivio");
  await page.getByRole("searchbox", { name: "Cerca nell'archivio" }).fill("beta");
  await expect(page.getByRole("listitem").filter({ hasText: "Market Alfa" })).toHaveCount(0);
  await expect(page.getByRole("listitem").filter({ hasText: "Super Beta" })).toHaveCount(1);
});
