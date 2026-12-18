// Notifiche dentro l'app: promemoria visite, report settimanale/mensile (PDF + Excel), prezzi cambiati.
import { test, expect, apri, registro, ARCHIVIO } from "./aiuti.mjs";

// lunedì 23/11/2026 alle 10: report della settimana 16-22/11 (c'è Market Alfa del 20/11),
// report di ottobre, Super Beta (ogni 14 giorni dal 2/11) da visitare, gorgonzola +4% a Market Alfa
const ADESSO = new Date("2026-11-23T10:00:00+01:00");
const CONFIG = { collection: "config", id: "notifiche", data: { soglia: 3 } };

test.describe("notifiche", () => {
  test.use({ datiTest: { dati: [...ARCHIVIO, CONFIG] } });

  test("la campanella raccoglie visite, report e prezzi cambiati", async ({ page }) => {
    await page.clock.setFixedTime(ADESSO);
    await apri(page, "home");
    const campanella = page.locator("#nt-bell");
    await expect(campanella).toBeVisible();
    await expect(page.locator("#nt-badge")).toHaveText("4");
    await campanella.click();
    const pannello = page.getByRole("dialog", { name: "Notifiche" });
    await expect(pannello).toBeVisible();
    const visite = pannello.locator(".nt-card", { hasText: "Visite di oggi" });
    await expect(visite).toContainText("Super Beta · Torino");
    await expect(pannello.locator(".nt-card", { hasText: "Report della settimana pronto" })).toContainText("Dal 16/11/2026 al 22/11/2026");
    const prezzi = pannello.locator(".nt-card", { hasText: "Prezzi cambiati: Market Alfa · Torino" });
    await expect(prezzi).toContainText("Gorgonzola");
    await expect(prezzi).toContainText("+4");

    // report mensile: PDF ed Excel
    const mese = pannello.locator(".nt-card", { hasText: "Report di" });
    await mese.getByRole("button", { name: "Scarica Excel" }).click();
    await mese.getByRole("button", { name: "Scarica PDF" }).click();
    await expect.poll(async () => (await registro(page)).download.map(d => d.filename).sort().join("|"))
      .toBe("Report rilevazioni 2026-10.pdf|Rilevazioni 2026-10.xlsx");
    // il report settimanale scarica solo la settimana
    await pannello.locator(".nt-card", { hasText: "Report della settimana" }).getByRole("button", { name: "Scarica Excel" }).click();
    await expect.poll(async () => (await registro(page)).download.length).toBe(3);
    const righe = await page.evaluate(async () => {
      const d = window.__TEST__.registro.download[2];
      const wb = XLSX.read(await d.blob.arrayBuffer());
      return XLSX.utils.sheet_to_json(wb.Sheets[wb.SheetNames[0]], { header: 1 }).slice(1).map(r => r[1]);
    });
    expect(new Set(righe.filter(Boolean))).toEqual(new Set(["Market Alfa"]));

    // aprendo le azioni le notifiche diventano lette; "segna tutte" azzera il contatore
    await pannello.getByRole("button", { name: "Segna tutte come lette" }).click();
    await expect(page.locator("#nt-badge")).toBeHidden();
    await page.keyboard.press("Escape");
    await expect(pannello).toBeHidden();
  });

  test("le impostazioni cambiano soglia e promemoria", async ({ page }) => {
    await page.clock.setFixedTime(ADESSO);
    await apri(page, "account");
    await expect(page.getByRole("heading", { name: "Notifiche", exact: true })).toBeVisible();
    await page.getByLabel("Solo variazioni di almeno").selectOption("5");
    await expect.poll(async () => (await registro(page)).scritture.filter(s => s.col === "config" && s.id === "notifiche").length).toBeGreaterThan(0);
    await page.getByRole("combobox", { name: /^Quando avvisare/ }).selectOption("no");
    // con soglia 5% il +4% del gorgonzola non avvisa più; niente promemoria
    await expect(page.locator("#nt-badge")).toHaveText("2");
    await page.locator("#nt-bell").click();
    const pannello = page.getByRole("dialog", { name: "Notifiche" });
    await expect(pannello.locator(".nt-card", { hasText: "Prezzi cambiati" })).toHaveCount(0);
    await expect(pannello.locator(".nt-card", { hasText: "Visite" })).toHaveCount(0);
  });

  test("prima dell'ora scelta niente promemoria", async ({ page }) => {
    await page.clock.setFixedTime(new Date("2026-11-23T06:00:00+01:00"));
    await apri(page, "home");
    await page.locator("#nt-bell").click();
    const pannello = page.getByRole("dialog", { name: "Notifiche" });
    await expect(pannello.locator(".nt-card", { hasText: "Visite" })).toHaveCount(0);
    await expect(pannello.locator(".nt-card", { hasText: "Report di" })).toHaveCount(1);
  });
});
