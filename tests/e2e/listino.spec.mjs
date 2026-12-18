// Listino del cliente (import da Excel, margini, posizionamento) e lettura dei codici a barre.
import { test, expect, apri, registro } from "./aiuti.mjs";

/* crea nella pagina un Excel di listino con un formato "diverso" (titolo, colonne con altri nomi) e lo importa */
async function importaListino(page) {
  await page.evaluate(async () => {
    const aoa = [["LISTINO CLIENTE 2027"], [],
      ["Cod. Art.", "Descrizione", "EAN", "Grammatura", "Fornitore", "Marchio", "Prezzo cessione €", "Net net", "IVA"],
      ["A1", "Gorgonzola DOP dolce", "8001234567897", "200 g", "Caseificio Uno S.r.l.", "Linea Alfa", "1,50", 1.4, "4%"],
      ["A2", "Prodotto mai visto", null, "0,250", "Caseificio Uno", null, 2, null, 4]];
    const wb = XLSX.utils.book_new(); XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(aoa), "Listino");
    const file = new File([XLSX.write(wb, { type: "array", bookType: "xlsx" })], "listino.xlsx");
    await leggiFileListino(file);
  });
}

test("il listino si importa da Excel e calcola margini e posizionamento", async ({ page }) => {
  await apri(page, "listino");
  await expect(page.getByRole("heading", { name: "Nessun listino caricato" })).toBeVisible();
  await importaListino(page);
  await expect(page.getByRole("heading", { name: "Importa listino" })).toBeVisible();
  await expect(page.locator(".ls-sum").first()).toContainText("2 prodotti");
  await expect(page.locator(".ls-sum").first()).toContainText("2 con costo");
  const voci = await page.evaluate(() => lsImp.voci.map(v => ({ prodotto: v.prodotto, peso: v.peso, produttore: v.produttore, costo: v.costo, iva: v.iva, ean: v.ean })));
  expect(voci[0]).toEqual({ prodotto: "Gorgonzola DOP dolce", peso: 200, produttore: "Caseificio Uno", costo: 1.5, iva: 0.04, ean: "8001234567897" });
  expect(voci[1].peso).toBe(250);
  await page.getByRole("button", { name: "Importa 2 prodotti" }).click();
  await expect(page.locator(".kpis").first()).toContainText("1/2");
  // margine dell'insegna = (prezzo senza IVA − costo del listino) / prezzo senza IVA, con costo 1,50 € e IVA 4%
  const m = await page.evaluate(() => { const r = archive.flatMap(a => a.righe).find(r => listinoDi(r)); const net = r.prezzo / 1.04; return [margin(r, "costo"), (net - 1.5) / net]; });
  expect(m[0]).toBeCloseTo(m[1], 6);
  await page.getByRole("button", { name: "Scarica l'analisi in Excel" }).click();
  await expect.poll(async () => (await registro(page)).download.map(d => d.filename).join()).toMatch(/Posizionamento listino/);
  const scritture = (await registro(page)).scritture.filter(s => s.col === "config" && s.id === "listino");
  expect(scritture.length).toBeGreaterThan(0);
});

test("i codici a barre si leggono dalle foto e dallo scanner", async ({ page }) => {
  await apri(page, "rileva");
  const letti = await page.evaluate(async () => {
    // disegna un EAN-13 e lo legge come se fosse una foto
    const L = ["0001101","0011001","0010011","0111101","0100011","0110001","0101111","0111011","0110111","0001011"];
    const G = ["0100111","0110011","0011011","0100001","0011101","0111001","0000101","0010001","0001001","0010111"];
    const R = L.map(x => x.replace(/./g, c => c === "0" ? "1" : "0"));
    const P = ["LLLLLL","LLGLGG","LLGGLG","LLGGGL","LGLLGG","LGGLLG","LGGGLL","LGLGLG","LGLGGL","LGGLGL"];
    const code = "8001234567897", d = code.split("").map(Number);
    let b = "101"; for (let i = 1; i <= 6; i++) b += (P[d[0]][i - 1] === "L" ? L : G)[d[i]]; b += "01010"; for (let i = 7; i <= 12; i++) b += R[d[i]]; b += "101";
    const c = document.createElement("canvas"); c.width = 1600; c.height = 900; const x = c.getContext("2d");
    x.fillStyle = "#fff"; x.fillRect(0, 0, 1600, 900); x.fillStyle = "#000";
    [...b].forEach((v, i) => { if (v === "1") x.fillRect(250 + i * 8, 250, 8, 400); });
    const foto = await new Promise(r => c.toBlob(r, "image/jpeg", 0.9));
    return { foto: await Codici.leggiFoto(foto), upc: Codici.normalizza("036000291452"), errato: Codici.normalizza("8001234567890") };
  });
  expect(letti).toEqual({ foto: ["8001234567897"], upc: "0036000291452", errato: null });
  // scanner: senza fotocamera si scrive il codice e il prezzo
  await page.getByRole("button", { name: "Codice a barre" }).click();
  await page.getByLabel("Codice a barre a mano").fill("8001234567897");
  await page.getByLabel("Codice a barre a mano").press("Enter");
  await page.getByLabel("Prezzo a scaffale").fill("2,49");
  await page.locator(".bc-card").getByRole("button", { name: "Aggiungi" }).click();
  await page.locator(".cam-top").getByRole("button", { name: "Fine" }).click();
  const righe = await page.evaluate(() => draft.righe.map(r => ({ ean: r.ean, prezzo: r.prezzo })));
  expect(righe).toEqual([{ ean: "8001234567897", prezzo: 2.49 }]);
  // i codici delle foto arrivano nella richiesta a Claude
  expect(await page.evaluate(() => Codici.perPrompt([{ codici: ["8001234567897"] }]))).toContain("foto 1: 8001234567897");
});
