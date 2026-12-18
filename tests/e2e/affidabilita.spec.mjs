import { test, expect, apri } from "./aiuti.mjs";
const sessione = {user:{id:"a"},access_token:"test"};
const clienti = [{id:"alfa",nome:"Alfa",ruolo:"responsabile"}];
test.use({backendVero:{sessione,rpc:{miei_clienti:clienti}}});

test("rifiuto offline recuperabile senza bloccare le altre visite", async ({page}) => {
  await apri(page);
  await page.evaluate(async () => {
    __SB__.rete = false;
    const db = Backend.use("db").collection("rilevazioni");
    for (const id of ["uno","due","uno"]) await db.doc(id).set({catena:id,righe:[],data:"2026-01-01"});
    __SB__.rete = true; __SB__.rifiuta = "uno";
    dispatchEvent(new Event("online"));
  });
  await expect(page.locator("#bk-sync")).toContainText("1 da risolvere");
  expect(await page.evaluate(() => __SB__.righe.documenti.map(x=>x.id))).toEqual(["due"]);
  await page.reload();
  await expect(page.locator("#bk-sync")).toContainText("1 da risolvere");
  await page.locator("#bk-sync").click();
  await page.getByText("Riprova invio").click();
  await expect(page.locator("#bk-sync")).toHaveCount(0);
  expect(await page.evaluate(() => __SB__.righe.documenti.map(x=>x.id))).toEqual(["uno"]);
});

test("memoria piena conserva la bozza senza confermare il salvataggio", async ({page}) => {
  await apri(page,"rileva");
  await page.evaluate(async () => {
    __SB__.rete = false;
    const original = Storage.prototype.setItem;
    Storage.prototype.setItem = function(k,v) {
      if (k.endsWith(":pending")) throw new DOMException("quota","QuotaExceededError");
      return original.call(this,k,v);
    };
    Object.assign(draft,{catena:"Alfa",luogo:"Roma",righe:[{id:"1",prodotto:"Prova"}]});
    await saveRil();
  });
  await expect(page.locator("#toast")).toContainText("Spazio insufficiente");
  expect(await page.evaluate(()=>[draft.righe.length,Backend.pendingCount()])).toEqual([1,0]);
});

test("la versione modificata altrove non viene sovrascritta o eliminata", async ({page}) => {
  await apri(page);
  expect(await page.evaluate(async () => {
    const doc = Backend.use("db").collection("rilevazioni").doc("visita");
    await doc.set({righe:[],catena:"Alfa"});
    const base = Backend.revision("rilevazioni","visita");
    await doc.set({righe:[],catena:"Beta"},base);
    const errors = [];
    for (const op of [()=>doc.set({catena:"Gamma"},base),()=>doc.delete(base)]) {
      try { await op(); } catch(e) { errors.push(e.code); }
    }
    return [errors,__SB__.righe.documenti[0].dati.catena];
  })).toEqual([["conflict","conflict"],"Beta"]);
});

test("account e cliente separano bozza, foto e coda anche dopo riavvio", async ({page}) => {
  await apri(page);
  await page.evaluate(async () => {
    __SB__.rete = false;
    draft.catena = "Riservato"; saveDraft();
    photos.push({file:new File(["x"],"x.jpg"),reparto:"LS"});
    fotoSalva(); await photoWrites;
    await Backend.use("db").collection("config").doc("nomi").set({voci:[]});
  });
  const config = await page.evaluate(()=>RILEVAZIONI_CONFIG.supabaseUrl);
  for (const [user,id] of [["b","alfa"],["a","beta"],["a","alfa"]]) {
    await page.route("**/config.js",r=>r.fulfill({contentType:"text/javascript",body:
      "window.RILEVAZIONI_CONFIG={supabaseUrl:"+JSON.stringify(config)+",supabaseAnonKey:'test'};"+
      "Object.assign(window.__SB__,"+JSON.stringify({sessione:{user:{id:user}},rpc:{miei_clienti:[{...clienti[0],id}]},rifiuta:"nomi"})+");"}));
    await page.reload();
    await expect(page.locator("#main")).not.toBeEmpty();
    expect(await page.evaluate(()=>Backend.scope())).toBe("ril:"+config+":"+user+":clienti:"+id);
    const original = user === "a" && id === "alfa";
    expect(await page.evaluate(()=>[draft.catena,photos.length,Backend.pendingCount()])).toEqual(original ? ["Riservato",1,1] : ["",0,0]);
  }
});

test("backup di 201 righe atomico, duplicati rifiutati prima di scrivere", async ({page}) => {
  await apri(page);
  expect(await page.evaluate(async () => {
    const rows = Array.from({length:201},(_,i)=>({collection:"ean",id:String(i),data:{nome:"Prodotto"}}));
    let code;
    try { await Backend.importAll([...rows,rows[0]]); } catch(e) { code=e.code; }
    const count = await Backend.importAll(rows);
    return [code,count,__SB__.chiamate.filter(x=>x.azione==="upsert").length];
  })).toEqual(["invalid_backup",201,1]);
});

test("due tocchi su Salva creano una sola visita", async ({page}) => {
  await apri(page,"rileva");
  expect(await page.evaluate(async () => {
    Object.assign(draft,{catena:"Alfa",luogo:"Roma",righe:[{id:"1",prodotto:"Prova"}]});
    await Promise.all([saveRil(),saveRil()]);
    return __SB__.righe.documenti.filter(x=>x.collezione==="rilevazioni").length;
  })).toBe(1);
});

test("diecimila documenti: aggiornamento selettivo e rimozione senza rileggere i dati invariati", async ({page}) => {
  await apri(page);
  const stats = await page.evaluate(async () => {
    const rows = __SB__.righe.documenti = Array.from({length:10000},(_,i)=>({
      cliente_id:"alfa",collezione:"prova",id:String(i),aggiornato:"v1",dati:{nome:"Prodotto "+i}
    }));
    const db = Backend.use("db").collection("prova");
    const start = performance.now();
    const counts = [];
    let first;
    return await new Promise(resolve => {
      db.onSnapshot(snap => {
        counts.push(snap.docs.length);
        if (counts.length === 1) {
          first = performance.now();
          rows.pop(); rows[1].aggiornato = "v2"; rows[1].dati = {nome:"Nuovo"};
          setTimeout(()=>document.dispatchEvent(new Event("visibilitychange")), 50);
        } else {
          const subset = __SB__.chiamate.filter(x=>x.filtri?.some(([k,v])=>k==="id" && Array.isArray(v)));
          resolve({counts,name:snap.docs.find(d=>d.id==="1").data().nome,subset:subset.length,ms:Math.round(first-start)});
        }
      });
    });
  });
  expect(stats).toMatchObject({counts:[10000,9999],name:"Nuovo",subset:1});
});

test("dati precedenti senza proprietario non vengono assegnati al primo accesso", async ({page}) => {
  await page.addInitScript(() => {
    localStorage.setItem("draft",JSON.stringify({catena:"Vecchio negozio",righe:[]}));
    localStorage.setItem("ril-pending",JSON.stringify([{id:"vecchio",col:"config",op:"delete"}]));
  });
  await apri(page);
  expect(await page.evaluate(()=>[draft.catena,Backend.pendingCount(),JSON.parse(localStorage.getItem("ril-pending")).length,
    __SB__.chiamate.some(x=>x.azione==="delete")])).toEqual(["",0,1,false]);
});

test("avviso e nuovo tentativo dopo un errore di scrittura delle foto", async ({page}) => {
  await apri(page);
  await page.evaluate(async () => {
    const put = fotoDB.put;
    fotoDB.put = async () => { throw new DOMException("quota","QuotaExceededError"); };
    photos.push({id:"scatto",file:new File(["prova"],"prova.jpg")});
    fotoSalva(); await photoWrites; fotoDB.put = put;
  });
  await expect(page.locator("#toast")).toContainText("Foto non salvate");
  expect(await page.evaluate(()=>fotoSalvate.has("scatto"))).toBe(false);
  await page.locator("#toast button").click();
  expect(await page.evaluate(async ()=>{await photoWrites;return (await fotoDB.all()).length;})).toBe(1);
});
