"use strict";
/* ---------- analisi foto (Gemini o Claude, tramite la funzione server) ---------- */
function prompt(batchInfo, known, header) {
  const names = (nomi.voci || []).map(v => v.nome);
  return `Sei un assistente per rilevazioni prezzi nei supermercati italiani (reparto latticini, formaggi, salumi, yogurt).
Ti invio ${batchInfo}. Sono foto scattate a scaffale: cartellini prezzo, prodotti, e a volte il retro della confezione (etichetta con produttore, lotto, scadenza, EAN).
Dati della rilevazione già noti: data ${header.data}${header.catena ? ", catena " + header.catena : ""}${header.luogo ? ", luogo " + header.luogo : ""}.

Compito: estrai UNA riga per ogni referenza (prodotto con il suo prezzo) visibile in modo leggibile. Ignora prodotti sullo sfondo di cui non leggi né nome né prezzo.

Regole di compilazione (seguono il file Excel del cliente):
- prodotto: nome generico breve, categoria prima e poi qualificatori, es. "Gorgonzola DOP dolce", "Gorgonzola DOP piccante", "Taleggio DOP", "Stracchino", "Stracchino 2x100", "Yogurt greco 0%", "Gorgonzola e mascarpone". Non mettere il marchio nel nome.
- peso: grammi (numero) se peso fisso; 1000 se è un prodotto a peso variabile venduto al kg.
- produttore: l'azienda che lo produce davvero. Per i prodotti a marchio del distributore leggilo dal retro ("prodotto da ... nello stabilimento di ..."), es. "Igor", "Venchiaredo", "Arrigoni Battista", "Stella bianca". Nome breve senza S.r.l./S.p.A. Se non lo leggi: null.
- marchio: marchio o linea commerciale, es. il marchio privato dell'insegna ("ValBontà", "Conad", "Carrefour") o la linea ("Fruyo", "Total"). Se il marchio coincide con il produttore lascia null.
- prezzo: prezzo al pezzo in euro (al kg se peso variabile). prezzo_promo: prezzo in promozione se c'è (calcolalo se lo sconto è in percentuale, es. "-20% alla cassa"), altrimenti null. promo_testo: testo breve della promo.
- reparto: "LS" (libero servizio, frigo con confezioni), "BT" (banco taglio, prodotto tagliato e servito al banco) oppure "TA" (take away, banco con confezioni pronte da asporto). Se non sei sicuro usa "LS".
- iva: 0.04 per formaggi, latte, burro; 0.1 per yogurt, salumi, piatti pronti.
- scadenza: data in formato AAAA-MM-GG letta sulla confezione, se visibile. tipo_scadenza: "tmc" se c'è scritto "preferibilmente entro", altrimenti "scadenza". Se ci sono più date diverse per lo stesso prodotto, metti la più vicina e scrivi le altre in note.
- prezzo_kg_cartellino: il prezzo al kg stampato sul cartellino. codice: codice interno sul cartellino. data_cartellino: data stampata sul cartellino (AAAA-MM-GG). lotto: se leggibile.
- ean: il codice a barre EAN (8 o 13 cifre, le cifre stampate sotto le barre, sulla confezione o sul cartellino). Solo cifre, e solo se le leggi tutte con sicurezza; altrimenti null.
- note: osservazioni utili e brevi su quella referenza (es. "cartone quasi vuoto").
- incerti: elenco dei nomi dei campi che hai letto con dubbio.
Usa null per ciò che non vedi. Non inventare.

${names.length ? `Nomi prodotto standard dell'anagrafica del cliente. Se la referenza corrisponde a uno di questi, usa ESATTAMENTE quel nome; altrimenti scrivi un nome nuovo nello stesso stile:
${names.join(" | ")}

` : ""}${known.length ? `Referenze già trovate nelle foto precedenti (stesso giro di rilevazione):
${JSON.stringify(known)}
Se una foto riguarda una di queste referenze (es. il retro della confezione), restituiscila con lo STESSO "id" e solo i campi nuovi o corretti. Per referenze nuove usa "id": null.` : `Usa "id": null per tutte le referenze.`}

Rispondi SOLO con JSON in questa forma:
{"catena": string|null, "luogo": string|null, "osservazioni": [string], "righe": [{"id": string|null, "prodotto": string, "peso": number|null, "produttore": string|null, "marchio": string|null, "prezzo": number|null, "prezzo_promo": number|null, "promo_testo": string|null, "reparto": "LS"|"BT"|"TA", "iva": number, "scadenza": string|null, "tipo_scadenza": "tmc"|"scadenza"|null, "prezzo_kg_cartellino": number|null, "codice": string|null, "data_cartellino": string|null, "lotto": string|null, "ean": string|null, "note": string|null, "incerti": [string]}]}
"catena" solo se l'insegna si legge o si deduce con sicurezza (es. "Prodotto per PENNY MARKET" → "Penny"). "osservazioni": scaffali vuoti, rotture di stock, prezzi incoerenti, cartellini mancanti o vecchi, prodotti concorrenti notevoli.`;
}

async function toJpeg(file) {
  const okTypes = caps.limits?.images?.mediaTypes || ["image/jpeg", "image/png", "image/webp"];
  const maxB = caps.limits?.images?.maxInputBytes || 20e6;
  const maxEdge = caps.limits?.images?.maxEdge || 2400;
  const bmp = await createImageBitmap(file);
  if (okTypes.includes(file.type) && file.size <= maxB && Math.max(bmp.width, bmp.height) <= maxEdge) { bmp.close?.(); return file; }
  const scale = Math.min(1, maxEdge / Math.max(bmp.width, bmp.height));
  const c = document.createElement("canvas"); c.width = Math.round(bmp.width * scale); c.height = Math.round(bmp.height * scale);
  c.getContext("2d").drawImage(bmp, 0, 0, c.width, c.height);
  return await new Promise(res => c.toBlob(res, "image/jpeg", 0.9));
}

function mergeRows(rows, rep) {
  for (const r of rows || []) {
    if (!r || typeof r !== "object") continue;
    const clean = {};
    for (const f of FIELDS) if (r[f] !== undefined && r[f] !== null && r[f] !== "") clean[f] = r[f];
    clean.incerti = Array.isArray(r.incerti) ? r.incerti.map(String) : [];
    const ex = r.id && draft.righe.find(x => x.id === String(r.id));
    if (ex) {
      for (const [k, v] of Object.entries(clean)) if (k !== "incerti") ex[k] = (k === "note" && ex.note && ex.note !== v) ? ex.note + " · " + v : v;
      ex.incerti = [...new Set([...(ex.incerti || []).filter(f => !(f in clean)), ...clean.incerti])];
    } else if (clean.prodotto) {
      draft.righe.push({ id: "p" + (draft.righe.length + 1) + "-" + uid().slice(-3), ...clean, reparto: rep || clean.reparto || draft.reparto });
    }
  }
}

async function analyze() {
  await ready;
  const todo = photos.filter(p => !p.done);
  if (!todo.length) return toast("Aggiungi prima le foto");
  if (!caps.sample) return setStatus("L'analisi automatica non è disponibile: controlla di aver fatto l'accesso.", "warn");
  const per = Math.max(1, Math.min(caps.limits.images.maxCount || 5, 6));
  busy = new AbortController();
  let lock = null; try { lock = await navigator.wakeLock?.request("screen"); } catch {}
  busy.lock = lock;
  render();
  const total = todo.length;
  let doneN = 0;
  try {
    const batches = [];
    for (const rp of ["LS", "BT", "TA"]) { const g = todo.filter(p => repValido(p.reparto) === rp); for (let j = 0; j < g.length; j += per) batches.push(g.slice(j, j + per)); }
    let i = 0;
    for (const batch of batches) {
      const rep = repValido(batch[0].reparto);
      setStatus(`Analizzo le foto ${i + 1}–${i + batch.length} di ${total} (${repLabel(rep).toLowerCase()})…`, null, doneN / total);
      const imgs = [];
      for (const p of batch) imgs.push(await toJpeg(p.file));
      const known = draft.righe.map(r => ({ id: r.id, prodotto: r.prodotto, peso: r.peso, marchio: r.marchio || null, produttore: r.produttore || null, prezzo: r.prezzo ?? null, ean: r.ean || null }));
      const info = (batch.length === 1 ? "1 foto" : batch.length + " foto, nell'ordine in cui sono state scattate") + `, tutte del reparto ${repLabel(rep).toUpperCase()} (usa "reparto": "${rep}")` + Codici.perPrompt(batch);
      const res = await caps.sample.json(prompt(info, known, draft), { images: imgs, signal: busy.signal, modelTier: "default" });
      if (res && typeof res === "object") {
        if (!draft.catena && res.catena) draft.catena = String(res.catena);
        if (!draft.luogo && res.luogo) draft.luogo = String(res.luogo);
        mergeRows(res.righe, rep);
        draft.righe.forEach(matchRow);
        for (const o of res.osservazioni || []) if (o && !draft.osservazioni.includes(String(o))) draft.osservazioni.push(String(o));
      }
      batch.forEach(p => p.done = true);
      doneN += batch.length; i += batch.length; draft.foto += batch.length;
      saveDraft(); render();
      setStatus(`Analizzate ${doneN} foto di ${total}. Trovate ${draft.righe.length} referenze.`, null, doneN / total);
    }
    setStatus(`Fatto: ${draft.righe.length} referenze da ${draft.foto} foto. Controlla i campi in giallo e salva.`, "ok", 1);
  } catch (e) {
    const msg = {
      cancelled: "Analisi interrotta. Le referenze trovate finora restano in tabella.",
      not_granted: "Sessione scaduta: esci e rientra, poi premi di nuovo Analizza.",
      not_configured: "La lettura automatica delle foto non è ancora attiva su questa app. Puoi inserire le referenze a mano.",
      timeout: "L'analisi di queste foto ha richiesto troppo tempo. Premi di nuovo Analizza: ripartirà dalle foto mancanti.",
      unavailable: "Servizio di analisi non raggiungibile. Controlla la connessione e premi di nuovo Analizza: ripartirà dalle foto mancanti.",
      no_credit: "Credito del servizio di lettura foto esaurito o chiave non valida. Avvisa chi gestisce l'app.",
      rate_limited: "Troppe richieste o limite di utilizzo raggiunto. Riprova tra qualche minuto: le foto già analizzate sono salvate.",
      image_rejected: "Una foto non è stata accettata (formato o dimensione). Toglila e riprova.",
      invalid_json: "La risposta non era leggibile. Premi di nuovo Analizza: ripartirà dalle foto mancanti.",
      refused: "Il servizio di lettura non ha elaborato queste foto. Prova a toglierne alcune.",
    }[e?.code] || "Errore temporaneo durante l'analisi. Premi di nuovo Analizza: ripartirà dalle foto mancanti.";
    setStatus(msg, "warn");
  } finally { try { busy?.lock?.release(); } catch {} busy = null; render(); }
}
let statusMsg = null;
function setStatus(t, kind, p) { statusMsg = { t, kind, p }; const s = $("#status"); if (s) paintStatus(s); }
function paintStatus(box) {
  box.replaceChildren();
  if (!statusMsg) return;
  if (statusMsg.p != null) { const bar = el("div", { class: "progress" }, el("i")); bar.firstChild.style.width = Math.round(statusMsg.p * 100) + "%"; box.append(bar); }
  box.append(el("div", { class: "status " + (statusMsg.kind === "warn" ? "note warn" : statusMsg.kind === "ok" ? "note" : "muted"), text: statusMsg.t }));
}
