/* Codici a barre (EAN-13, EAN-8, UPC) letti dalla fotocamera o dalle foto.
   Usa il lettore del sistema quando c'è (Chrome su Android/Mac), altrimenti ZXing in WebAssembly
   (vendor/barcode-detector.js + vendor/zxing_reader.wasm): funziona anche senza rete, su iPhone e su Windows.
   Caricato prima dello script principale di index.html: usa a runtime el, toast, draft, eanMap, listinoDi... */
"use strict";

const Codici = (() => {
  document.head.append(Object.assign(document.createElement("style"), { textContent: `
.cam-bc{position:absolute;left:50%;top:calc(70px + env(safe-area-inset-top,0px));transform:translateX(-50%);z-index:2;background:rgba(0,0,0,.75);color:#fff;border-radius:999px;padding:6px 14px;display:flex;gap:8px;align-items:center;font-size:.85rem;max-width:calc(100% - 24px);white-space:nowrap;overflow:hidden}
.cam-bc[hidden]{display:none}
.cam-bc span{overflow:hidden;text-overflow:ellipsis}
.thumbs .bc-tag{position:absolute;right:4px;bottom:4px;background:rgba(19,32,43,.78);color:#fff;font-size:.62rem;font-weight:600;padding:1px 6px;border-radius:999px}
.bc-mirino{position:absolute;left:12%;right:12%;top:32%;height:22%;border:3px solid rgba(255,255,255,.85);border-radius:14px;box-shadow:0 0 0 9999px rgba(0,0,0,.28);pointer-events:none}
.cam [hidden]{display:none!important}
.cam.bc.nocam{background:#13202b}.cam.bc.nocam .bc-mirino{display:none}
.bc-stato{margin-left:auto;font-size:.9rem;text-align:right}
.bc-bot{position:absolute;left:0;right:0;bottom:0;display:grid;gap:10px;padding:12px max(14px,env(safe-area-inset-left,0px)) calc(14px + env(safe-area-inset-bottom,0px)) max(14px,env(safe-area-inset-right,0px));background:linear-gradient(transparent,rgba(0,0,0,.7) 30%)}
.bc-pan:empty{display:none}
.bc-card{background:var(--surface);color:var(--fg);border-radius:14px;padding:14px;display:grid;gap:10px;max-width:520px;width:100%;justify-self:center}
.bc-card .bc-k{font-family:var(--f-mono);font-size:.8rem;color:var(--muted);display:flex;gap:8px;align-items:center}
.bc-card strong{font-size:1.05rem}
.bc-card .row{justify-content:flex-end}
.bc-card input{font-size:1.2rem;font-variant-numeric:tabular-nums}
.bc-manrow{display:flex;gap:8px;max-width:520px;width:100%;justify-self:center}
.bc-man{background:rgba(255,255,255,.92);color:#13202b;border:0}
.cam .bc-card button.cam-tool{color:var(--fg);background:var(--surface);border-color:var(--line)}` }));
  const FORMATI = ["ean_13", "ean_8", "upc_a", "upc_e"];
  let pronto = null;

  /* ---------- lettore ---------- */
  function rilevatore() {
    if (!pronto) pronto = (async () => {
      if ("BarcodeDetector" in window) {
        try {
          const f = await window.BarcodeDetector.getSupportedFormats();
          if (f.includes("ean_13")) return new window.BarcodeDetector({ formats: FORMATI.filter(x => f.includes(x)) });
        } catch {}
      }
      const api = window.BarcodeDetectionAPI;
      if (!api) throw new Error("lettore non caricato");
      await api.prepareZXingModule({
        overrides: { locateFile: (p, pre) => p.endsWith(".wasm") ? new URL("vendor/zxing_reader.wasm", document.baseURI).href : pre + p },
        fireImmediately: true,
      });
      return new api.BarcodeDetector({ formats: FORMATI });
    })().catch(e => { pronto = null; throw e; });
    return pronto;
  }

  /* ---------- controllo delle cifre ---------- */
  function checkOk(d) {
    let s = 0;
    for (let i = d.length - 2, w = 3; i >= 0; i--, w = 4 - w) s += +d[i] * w;
    return (10 - s % 10) % 10 === +d[d.length - 1];
  }
  function daUpcE(d) { // 8 cifre UPC-E -> 12 cifre UPC-A
    const n = d[0], x = d.slice(1, 7), k = d[7], u = x[5];
    const corpo = u <= "2" ? x.slice(0, 2) + u + "0000" + x.slice(2, 5)
      : u === "3" ? x.slice(0, 3) + "00000" + x.slice(3, 5)
      : u === "4" ? x.slice(0, 4) + "00000" + x[4]
      : x.slice(0, 5) + "0000" + u;
    return n + corpo + k;
  }
  /* restituisce il codice a 13 (o 8) cifre se valido, altrimenti null */
  function normalizza(raw, formato) {
    let d = String(raw ?? "").replace(/\D/g, "");
    if (formato === "upc_e" && d.length === 8) d = daUpcE(d);
    if (d.length === 12) d = "0" + d;
    if (d.length === 14 && d[0] === "0") d = d.slice(1);
    if (d.length !== 13 && d.length !== 8) return null;
    return checkOk(d) ? d : null;
  }

  async function leggi(sorgente) {
    const det = await rilevatore();
    const out = await det.detect(sorgente);
    return [...new Set(out.map(b => normalizza(b.rawValue, b.format)).filter(Boolean))];
  }
  /* codici presenti in una foto (File/Blob). Una foto alla volta, mai errori: se non legge restituisce [] */
  let coda = Promise.resolve();
  function leggiFoto(file) {
    const lavoro = coda.then(async () => {
      try {
        const bmp = await createImageBitmap(file);
        const s = Math.min(1, 2400 / Math.max(bmp.width, bmp.height)), c = document.createElement("canvas");
        c.width = Math.round(bmp.width * s); c.height = Math.round(bmp.height * s);
        c.getContext("2d").drawImage(bmp, 0, 0, c.width, c.height); bmp.close?.();
        return await leggi(c);
      } catch { return []; }
    });
    coda = lavoro.catch(() => {});
    return lavoro;
  }

  /* lettura continua da un <video>: chiama onCodice(codice) a ogni lettura. Restituisce la funzione per fermarla */
  function scansione(video, onCodice, ogni = 280) {
    let fermo = false, t = null;
    const c = document.createElement("canvas"), ctx = c.getContext("2d", { willReadFrequently: true });
    const giro = async () => {
      if (fermo) return;
      if (video.videoWidth && document.visibilityState === "visible") {
        try {
          const vw = video.videoWidth, vh = video.videoHeight, s = Math.min(1, 1600 / Math.max(vw, vh));
          c.width = Math.round(vw * s); c.height = Math.round(vh * s);
          ctx.drawImage(video, 0, 0, c.width, c.height);
          const cs = await leggi(c);
          if (!fermo) for (const k of cs) onCodice(k);
        } catch {}
      }
      if (!fermo) t = setTimeout(giro, ogni);
    };
    rilevatore().then(() => { if (!fermo) giro(); }).catch(() => {});
    return () => { fermo = true; clearTimeout(t); };
  }

  /* ---------- cosa sappiamo di un codice ---------- */
  function info(codice) {
    const riga = (draft.righe || []).find(r => eanOf(r.ean) === codice);
    const ana = eanMap[codice] || null, li = typeof listinoPerEan === "function" ? listinoPerEan(codice) : null;
    const base = ana || li || riga || null;
    const desc = base ? [canon(base.prodotto), num(base.peso) ? num(base.peso) + " g" : null, base.produttore, base.marchio && base.marchio !== base.produttore ? base.marchio : null].filter(Boolean).join(" · ") : "";
    return { codice, riga, ana, li, base, desc };
  }
  /* testo da aggiungere alla richiesta a Claude per un gruppo di foto */
  function perPrompt(batch) {
    const righe = batch.map((p, i) => {
      if (!p.codici?.length) return null;
      return `foto ${i + 1}: ` + p.codici.map(k => { const x = info(k); return x.desc ? `${k} (in archivio: ${x.desc})` : k; }).join(", ");
    }).filter(Boolean);
    if (!righe.length) return "";
    return `\n\nCodici a barre letti dallo scanner dell'app (affidabili: hanno superato il controllo delle cifre). Usali come "ean" delle referenze che compaiono in quella foto, al posto di quello che leggi tu; se il codice ha un prodotto "in archivio", è quel prodotto:\n` + righe.join("\n");
  }

  /* ---------- schermata scanner ---------- */
  /* opzioni: titolo, aiuto, scheda(codice, riprendi, chiudi) -> elemento da mostrare dopo una lettura, onChiudi() */
  function apriScanner(o) {
    let stream = null, chiuso = false, ferma = null, inPausa = false, ultimo = null, tUlt = 0;
    const video = el("video", { class: "cam-v", autoplay: true, playsinline: true, muted: true });
    video.muted = true; video.setAttribute("playsinline", "");
    const mirino = el("div", { class: "bc-mirino", "aria-hidden": "true" });
    const pannello = el("div", { class: "bc-pan" });
    const manuale = el("input", { class: "bc-man", inputmode: "numeric", enterkeyhint: "go", autocomplete: "off", placeholder: "oppure scrivi il codice", "aria-label": "Codice a barre a mano" });
    const vaiMan = el("button", { class: "cam-tool", onclick: () => usaManuale() }, "Cerca");
    manuale.addEventListener("keydown", e => { if (e.key === "Enter") { e.preventDefault(); usaManuale(); } });
    const torcia = el("button", { class: "cam-tool", hidden: true, "aria-pressed": "false", onclick: async () => {
      const t = stream?.getVideoTracks()[0], on = torcia.getAttribute("aria-pressed") !== "true";
      try { await t.applyConstraints({ advanced: [{ torch: on }] }); torcia.setAttribute("aria-pressed", String(on)); } catch {}
    } }, "⚡ Luce");
    const stato = el("span", { class: "bc-stato", role: "status" }, "Avvio fotocamera…");
    const chiudi = () => {
      if (chiuso) return; chiuso = true;
      ferma?.(); stream?.getTracks().forEach(t => t.stop());
      box.remove(); document.body.classList.remove("cam-open");
      document.removeEventListener("visibilitychange", vis);
      o.onChiudi?.();
    };
    const vis = () => { if (document.hidden && stream) chiudi(); };
    const riprendi = () => { inPausa = false; pannello.replaceChildren(); ultimo = null; stato.textContent = o.aiuto || "Inquadra il codice a barre"; };
    const trovato = k => {
      if (inPausa || chiuso) return;
      if (k === ultimo && Date.now() - tUlt < 2500) return;
      ultimo = k; tUlt = Date.now(); inPausa = true;
      navigator.vibrate?.(40);
      const s = o.scheda(k, riprendi, chiudi);
      if (s) pannello.replaceChildren(s); else riprendi();
      setTimeout(() => pannello.querySelector("input")?.focus(), 50);
    };
    function usaManuale() {
      const k = normalizza(manuale.value);
      if (!k) { toast("Codice non valido: controlla le cifre"); return; }
      manuale.value = ""; ultimo = null; inPausa = false; trovato(k);
    }
    const box = el("div", { class: "cam bc", role: "dialog", "aria-modal": "true", "aria-label": o.titolo || "Codice a barre" },
      video, mirino,
      el("div", { class: "cam-top" }, el("button", { class: "cam-tool", onclick: chiudi }, o.fine || "Fine"), stato, torcia),
      el("div", { class: "bc-bot" }, pannello, el("div", { class: "bc-manrow" }, manuale, vaiMan)));
    document.body.append(box); document.body.classList.add("cam-open");
    document.addEventListener("visibilitychange", vis);
    rilevatore().catch(() => { stato.textContent = "Lettore non disponibile: scrivi il codice a mano"; });
    if (!navigator.mediaDevices?.getUserMedia) { stato.textContent = "Fotocamera non disponibile: scrivi il codice a mano o usa un lettore USB"; box.classList.add("nocam"); setTimeout(() => manuale.focus(), 50); return { chiudi }; }
    navigator.mediaDevices.getUserMedia({ audio: false, video: { facingMode: { ideal: "environment" }, width: { ideal: 1920 }, height: { ideal: 1080 }, focusMode: "continuous" } })
      .then(s => {
        if (chiuso) { s.getTracks().forEach(t => t.stop()); return; }
        stream = s; video.srcObject = s; video.play().catch(() => {});
        try { if (s.getVideoTracks()[0].getCapabilities?.().torch) torcia.hidden = false; } catch {}
        stato.textContent = o.aiuto || "Inquadra il codice a barre";
        ferma = scansione(video, trovato);
      })
      .catch(e => {
        box.classList.add("nocam");
        stato.textContent = e?.name === "NotAllowedError" ? "Fotocamera non autorizzata: scrivi il codice a mano" : "Fotocamera non disponibile: scrivi il codice a mano o usa un lettore USB";
        setTimeout(() => manuale.focus(), 50);
      });
    return { chiudi };
  }

  /* ---------- rilevazione: scansiona i prodotti e scrivi il prezzo ---------- */
  function scansionaReferenze() {
    let aggiunte = 0;
    const scheda = (k, riprendi) => {
      const x = info(k);
      if (x.riga) {
        return el("div", { class: "bc-card" },
          el("div", { class: "bc-k" }, k),
          el("strong", null, x.desc || x.riga.prodotto || "Referenza senza nome"),
          el("span", { class: "small" }, `Già nella rilevazione${num(x.riga.prezzo) != null ? " · " + fmt(num(x.riga.prezzo)) + " €" : ""}`),
          el("div", { class: "row" }, el("button", { class: "cam-fine", onclick: riprendi }, "Continua")));
      }
      const prezzo = el("input", { inputmode: "decimal", enterkeyhint: "next", autocomplete: "off", placeholder: "0,00", "aria-label": "Prezzo a scaffale" });
      const promo = el("input", { inputmode: "decimal", enterkeyhint: "done", autocomplete: "off", placeholder: "—", "aria-label": "Prezzo promo" });
      const aggiungi = () => {
        const b = x.base || {}, nome = b.prodotto ? canon(b.prodotto) : "";
        const ivaN = (nomi.voci || []).find(v => v.nome === nome)?.iva ?? num(x.li?.iva) ?? 0.04;
        const r = { id: "s" + uid(), prodotto: nome, ean: k, reparto: repValido(draft.reparto), iva: ivaN, incerti: nome ? [] : ["prodotto"] };
        for (const f of ["peso", "produttore", "marchio"]) if (b[f] != null && b[f] !== "") r[f] = b[f];
        const p = num(prezzo.value), q = num(promo.value);
        if (p != null) r.prezzo = p; if (q != null) r.prezzo_promo = q;
        if (x.ana || x.li) r.match = "ean";
        draft.righe.push(r); saveDraft(); aggiunte++;
        toast(nome ? `Aggiunto: ${nome}` : "Aggiunto: scrivi il nome o fotografa il prodotto");
        riprendi();
      };
      prezzo.addEventListener("keydown", e => { if (e.key === "Enter") { e.preventDefault(); promo.focus(); } });
      promo.addEventListener("keydown", e => { if (e.key === "Enter") { e.preventDefault(); aggiungi(); } });
      return el("div", { class: "bc-card" },
        el("div", { class: "bc-k" }, k, x.li ? el("span", { class: "pill ok" }, "Listino") : null),
        el("strong", null, x.desc || "Codice nuovo: il nome lo aggiungi dopo o con una foto"),
        el("div", { class: "g2" }, el("label", { class: "f" }, "Prezzo €", prezzo), el("label", { class: "f" }, "Promo €", promo)),
        el("div", { class: "row" }, el("button", { class: "cam-tool", onclick: riprendi }, "Salta"), el("button", { class: "cam-fine", onclick: aggiungi }, "Aggiungi")));
    };
    apriScanner({
      titolo: "Scansiona i prodotti", aiuto: `Inquadra il codice a barre · reparto ${repLabel(repValido(draft.reparto)).toLowerCase()}`, scheda,
      onChiudi: () => { render(); if (aggiunte) toast(aggiunte === 1 ? "1 referenza aggiunta" : aggiunte + " referenze aggiunte"); },
    });
  }

  /* legge in sottofondo i codici delle foto aggiunte (galleria o fotocamera) */
  function leggiFotoInSottofondo(lista) {
    (async () => {
      for (const p of lista) {
        if (p.codici) continue;
        p.codici = await leggiFoto(p.file);
        if (p.codici.length) { if (typeof fotoSalva === "function") fotoSalva(); renderSafe(); }
      }
    })();
  }

  return { normalizza, leggiFoto, scansione, info, perPrompt, apriScanner, scansionaReferenze, leggiFotoInSottofondo, rilevatore };
})();
