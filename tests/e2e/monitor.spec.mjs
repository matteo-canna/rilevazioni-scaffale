// Registro errori: gli errori dell'app arrivano al server, senza email e senza doppioni.
import { test, expect, apri, registro } from "./aiuti.mjs";

test("eccezioni, promesse rifiutate e console.error vengono registrati una volta", async ({ page }, info) => {
  info.annotations.push({ type: "errori-attesi" });
  await apri(page);
  await page.evaluate(() => {
    setTimeout(() => { throw new Error("Prova errore per mario.rossi@esempio.it"); }, 0);
    setTimeout(() => { throw new Error("Prova errore per mario.rossi@esempio.it"); }, 0);
    Promise.reject(new Error("Promessa di prova"));
    console.error("Modifica scartata dal server", new Error("violazione"));
  });
  await expect.poll(async () => (await registro(page)).errori.length).toBe(3);
  const e = (await registro(page)).errori;
  expect(e.map(x => x.tipo).sort()).toEqual(["console", "errore", "promessa"]);
  const eccezione = e.find(x => x.tipo === "errore");
  expect(eccezione.messaggio).toContain("[email]");
  expect(eccezione.messaggio).not.toContain("esempio.it");
  expect(eccezione).toMatchObject({ origine: "web", pagina: "#home" });
  expect(eccezione.dettagli.stack).toBeTruthy();
});

test("senza collegamento al server gli errori restano sul dispositivo e partono dopo", async ({ page }, info) => {
  info.annotations.push({ type: "errori-attesi" });
  await apri(page);
  const n = await page.evaluate(async () => {
    let falliti = 0;
    Monitor.collega(async () => { falliti++; throw new Error("rete assente"); });
    Monitor.registra("prova", "errore offline");
    await new Promise(r => setTimeout(r, 100));
    const inAttesa = Monitor.inAttesa();
    const arrivati = [];
    Monitor.collega(async righe => { arrivati.push(...righe); });
    await new Promise(r => setTimeout(r, 100));
    return { falliti, inAttesa, arrivati: arrivati.map(a => a.messaggio), dopo: Monitor.inAttesa() };
  });
  expect(n.falliti).toBeGreaterThan(0);
  expect(n.inAttesa).toBe(1);
  expect(n.arrivati).toEqual(["errore offline"]);
  expect(n.dopo).toBe(0);
});
