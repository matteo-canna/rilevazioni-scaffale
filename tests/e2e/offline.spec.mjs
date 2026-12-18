import {test,expect} from "@playwright/test";

// L'origine di prova non contiene dati di accesso. Avvia il worker da una risorsa statica.
test("il service worker conserva le cache estranee e apre la pagina offline", async ({page,context}) => {
  await page.goto("version.json");
  await page.evaluate(async () => {
    await caches.open("altra-app");
    await caches.open("scaffale:"+new URL("./",location.href).href+":precedente");
    await navigator.serviceWorker.register("sw.js");
    await navigator.serviceWorker.ready;
  });
  await page.waitForFunction(()=>!!navigator.serviceWorker.controller);
  const keys = await page.evaluate(()=>caches.keys());
  expect(keys).toContain("altra-app");
  expect(keys.some(x=>x.endsWith(":precedente"))).toBe(false);
  await context.setOffline(true);
  const result = await page.evaluate(async () => {
    const html = await fetch("index.html").then(r=>r.text());
    const js = await fetch("js/app.js").then(r=>r.text());
    const missing = await fetch("missing.js").then(r=>r.ok,()=>false);
    return [html.includes("js/app.js"),js.includes("subscribeArchive"),missing];
  });
  expect(result).toEqual([true,true,false]);
});
