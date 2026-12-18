// Calcoli, avvisi ed export: le funzioni dell'app usate direttamente nella pagina.
import { test, expect, apri, registro } from "./aiuti.mjs";

test.beforeEach(async ({ page }) => { await apri(page); });

test("numeri scritti all'italiana e prezzo al kg", async ({ page }) => {
  const r = await page.evaluate(() => ({
    virgola: num("2,49"), spazi: num(" 1 250,5 "), vuoto: num(""), testo: num("abc"),
    kg: perKg({ prezzo: "2,49", peso: 200 }), kgPromo: perKg({ prezzo_promo: 0.99, peso: 150 }, true), senzaPeso: perKg({ prezzo: 3 }),
    formato: fmt(12.5),
  }));
  expect(r).toMatchObject({ virgola: 2.49, spazi: 1250.5, vuoto: null, testo: null, senzaPeso: null, formato: "12,50" });
  expect(r.kg).toBeCloseTo(12.45, 5);
  expect(r.kgPromo).toBeCloseTo(6.6, 5);
});

test("avvisi: scaduto, TMC, in scadenza, €/kg del cartellino, promo, campi incerti", async ({ page }) => {
  const r = await page.evaluate(() => {
    const k = (riga, data = "2026-11-10") => flags(riga, data).map(f => f.k);
    return {
      scaduto: k({ scadenza: "2026-11-08" }),
      tmc: k({ scadenza: "2026-11-08", tipo_scadenza: "tmc" }),
      oggi: k({ scadenza: "2026-11-10" }),
      traTre: k({ scadenza: "2026-11-13" }),
      kgDiverso: k({ prezzo: 2.49, peso: 200, prezzo_kg_cartellino: 13.5 }),
      kgUguale: k({ prezzo: 2.49, peso: 200, prezzo_kg_cartellino: 12.45 }),
      promo: k({ prezzo: 2, prezzo_promo: 1.5 }),
      incerto: k({ incerti: ["prezzo"] }),
      riepilogo: summary({ data: "2026-11-10", righe: [{ scadenza: "2026-11-01" }, { prezzo_promo: 1 }, { incerti: ["peso"] }] }),
    };
  });
  expect(r.scaduto).toEqual(["scaduto"]);
  expect(r.tmc).toEqual(["tmc"]);
  expect(r.oggi).toEqual(["inscadenza"]);
  expect(r.traTre).toEqual([]);
  expect(r.kgDiverso).toEqual(["kg"]);
  expect(r.kgUguale).toEqual([]);
  expect(r.promo).toEqual(["promo"]);
  expect(r.incerto).toEqual(["incerto"]);
  expect(r.riepilogo).toMatchObject({ righe: 3, scaduti: 1, promo: 1, incerti: 1 });
});

test("reparti: LS, banco taglio, take away e vecchie sigle", async ({ page }) => {
  const r = await page.evaluate(() => ["LS", "bt", "TA", "BT/TA", "TA/BT", "", null, "xyz"].map(repNorm));
  expect(r).toEqual(["LS", "BT", "TA", "TA/BT", "TA/BT", "LS", "LS", "LS"]);
});

test("unione delle referenze: le foto del retro completano la stessa referenza", async ({ page }) => {
  const righe = await page.evaluate(() => {
    draft = newDraft();
    mergeRows([{ id: null, prodotto: "Stracchino", prezzo: 0.99, incerti: ["produttore"] }], "LS");
    const id = draft.righe[0].id;
    mergeRows([{ id, produttore: "Latteria Due", lotto: "L123", incerti: [] }], "LS");
    mergeRows([{ id: null, prezzo: 3 }], "LS"); // senza nome prodotto: ignorata
    return draft.righe;
  });
  expect(righe).toHaveLength(1);
  expect(righe[0]).toMatchObject({ prodotto: "Stracchino", prezzo: 0.99, produttore: "Latteria Due", lotto: "L123", incerti: [] });
});

test("Excel: colonne del file del cliente, date vere e formule", async ({ page }) => {
  const x = await page.evaluate(async () => {
    const blob = buildXlsx(archive.filter(a => a.catena === "Super Beta"));
    const wb = XLSX.read(await blob.arrayBuffer(), { type: "array", cellFormula: true, cellDates: false, sheetStubs: true });
    const ws = wb.Sheets[wb.SheetNames[0]];
    return { fogli: wb.SheetNames, testata: XLSX.utils.sheet_to_json(ws, { header: 1 })[0], A2: ws.A2, E2: ws.E2?.v, I2: ws.I2?.v, K2: ws.K2?.f, M3: ws.M3?.v, righe: XLSX.utils.decode_range(ws["!ref"]).e.r };
  });
  expect(x.fogli).toEqual(["Rilevazioni"]);
  expect(x.testata.slice(0, 10)).toEqual(["Data", "Catena", "Luogo", "Reparto", "Prodotto", "Peso", "Produttore", "Marchio o info", "€/pz (ap)", "€/pz promo (ap)"]);
  expect(x.testata).toHaveLength(24);
  expect(x.A2).toMatchObject({ t: "n", v: 46328 }); // 02/11/2026 come data di Excel
  expect(x.E2).toBe("Gorgonzola DOP dolce");
  expect(x.I2).toBe(2.79);
  expect(x.K2).toBe('IF(AND(ISNUMBER(I2),F2>0),I2/F2*1000,"")');
  expect(x.M3).toBe(0.1);
  expect(x.righe).toBe(3);
});

test("download di Excel e PDF dal dettaglio e Excel completo dall'archivio", async ({ page }) => {
  await page.evaluate(() => { location.hash = "archivio"; });
  await page.getByRole("button", { name: "Scarica tutto in Excel" }).click();
  await page.getByRole("listitem").filter({ hasText: "Super Beta" }).first().click();
  await page.getByRole("button", { name: "Excel", exact: true }).click();
  await page.getByRole("button", { name: "PDF", exact: true }).click();
  await expect.poll(async () => (await registro(page)).download.length).toBe(3);
  const d = (await registro(page)).download;
  expect(d[0].filename).toMatch(/^Rilevazioni complete \d{4}-\d{2}-\d{2}\.xlsx$/);
  expect(d[1].filename).toBe("Rilevazione Super Beta Torino 2026-11-02.xlsx");
  expect(d[2].filename).toBe("Rilevazione Super Beta Torino 2026-11-02.pdf");
  for (const f of d) expect(f.size).toBeGreaterThan(1000);
});

test("backup completo: esporta tutti i documenti", async ({ page }) => {
  const n = await page.evaluate(async () => (await Backend.exportAll()).length);
  expect(n).toBe(5);
});

test("Excel protegge peso nullo e promo assente senza scartare prezzi zero", async ({page}) => {
  const values = await page.evaluate(async () => {
    const blob = buildXlsx([{data:"2026-02-02",righe:[{peso:0,prezzo:2.5},{peso:250,prezzo:0}]}]);
    const sheet = XLSX.read(await blob.arrayBuffer(),{type:"array",cellFormula:true,sheetStubs:true}).Sheets.Rilevazioni;
    return [sheet.K2.f,sheet.L3.f,sheet.I3.v,!!sheet.J3];
  });
  expect(values).toEqual(['IF(AND(ISNUMBER(I2),F2>0),I2/F2*1000,"")','IF(AND(ISNUMBER(J3),F3>0),J3/F3*1000,"")',0,false]);
});
