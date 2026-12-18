/* Rilevazioni Scaffale - Registro modifiche (GDPR art. 5.2 e 32).
   Il server annota da solo chi inserisce, modifica o elimina un documento; qui lo si consulta e lo si scarica.
   Pannello mostrato nelle Impostazioni (viewAccount in rileva.js). Usa el, toast, render, caps dell'app. */
"use strict";
const registroStato = { voci: null, fine: false, carica: false, errore: null, aperta: null, dettagli: new Map() };

const REG_AZIONE = { inserimento: ["Aggiunta", "ok"], modifica: ["Modifica", "info"], eliminazione: ["Eliminazione", "bad"] };
(() => {
  const st = document.createElement("style");
  st.textContent = `.reg-lista{display:grid;border:1px solid var(--line);border-radius:8px;overflow:hidden;max-height:420px;overflow-y:auto}
.reg-voce+.reg-voce{border-top:1px solid var(--line)}
.reg-riga{display:grid;grid-template-columns:auto minmax(0,1fr) auto;gap:10px;align-items:center;width:100%;text-align:left;background:none;border:0;border-radius:0;padding:10px 12px;color:var(--fg);font:inherit;cursor:pointer;min-height:44px}
.reg-riga:hover{background:var(--sunk)}
.reg-riga .pill{justify-self:start}
.reg-testo{display:grid;gap:2px;min-width:0;overflow-wrap:anywhere}
.reg-det{margin:0;padding:0 12px 12px 34px;display:grid;gap:4px;overflow-wrap:anywhere}`;
  document.head.append(st);
})();
const regQuando = iso => new Date(iso).toLocaleString("it-IT", { day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit" });

async function registroCarica(altre) {
  if (registroStato.carica) return;
  registroStato.carica = true; render();
  try {
    const ultime = registroStato.voci || [];
    const nuove = await Backend.registro({ prima: altre && ultime.length ? ultime[ultime.length - 1].id : null, limite: 50 });
    registroStato.voci = altre ? ultime.concat(nuove) : nuove;
    registroStato.fine = nuove.length < 50; registroStato.errore = null;
  } catch (e) { registroStato.errore = e?.code === "not_configured" ? "spento" : "rete"; }
  registroStato.carica = false; render();
}

/* Cosa e' cambiato tra due versioni di un documento, in frasi brevi. */
function registroDifferenze(col, prima, dopo) {
  const out = [];
  if (!prima && !dopo) return out;
  if (!prima) { out.push("Documento creato" + (col === "rilevazioni" && dopo?.righe ? ` con ${dopo.righe.length} prezzi` : "")); return out; }
  if (!dopo) { out.push("Documento eliminato" + (col === "rilevazioni" && prima?.righe ? ` (aveva ${prima.righe.length} prezzi)` : "")); return out; }
  const nomeCampo = { catena: "Insegna", luogo: "Luogo", data: "Data", reparto: "Reparto", osservazioni: "Osservazioni", foto: "Foto" };
  const val = v => v == null || v === "" ? "vuoto" : typeof v === "number" ? v.toLocaleString("it-IT", { maximumFractionDigits: 4 }) : typeof v === "object" ? JSON.stringify(v).slice(0, 80) : String(v);
  if (col === "rilevazioni") {
    for (const k of Object.keys(nomeCampo)) if (JSON.stringify(prima[k]) !== JSON.stringify(dopo[k])) out.push(`${nomeCampo[k]}: ${val(prima[k])} → ${val(dopo[k])}`);
    const desc = r => [r.prodotto, r.peso ? r.peso + " g" : null, r.marchio || r.produttore].filter(Boolean).join(", ");
    const pr = new Map((prima.righe || []).map(r => [r.id, r])), dp = new Map((dopo.righe || []).map(r => [r.id, r]));
    for (const [id, r] of dp) if (!pr.has(id)) out.push(`Aggiunto: ${desc(r)} a ${val(r.prezzo)} €`);
    for (const [id, r] of pr) if (!dp.has(id)) out.push(`Tolto: ${desc(r)}`);
    const campiRiga = { prodotto: "prodotto", peso: "peso", produttore: "produttore", marchio: "marchio", prezzo: "prezzo", prezzo_promo: "prezzo promo", reparto: "reparto", costo: "costo" };
    for (const [id, a] of pr) {
      const b = dp.get(id); if (!b) continue;
      const diff = Object.keys(campiRiga).filter(k => JSON.stringify(a[k]) !== JSON.stringify(b[k])).map(k => `${campiRiga[k]} ${val(a[k])} → ${val(b[k])}`);
      if (diff.length) out.push(`${desc(a)}: ${diff.join("; ")}`);
    }
  } else if (Array.isArray(prima.voci) && Array.isArray(dopo.voci)) {
    const chiave = v => v?.nome ?? (v?.catena ? v.catena + " " + (v.luogo || "") : JSON.stringify(v));
    const a = new Map(prima.voci.map(v => [chiave(v), v])), b = new Map(dopo.voci.map(v => [chiave(v), v]));
    for (const k of b.keys()) if (!a.has(k)) out.push("Aggiunto: " + k);
    for (const k of a.keys()) if (!b.has(k)) out.push("Tolto: " + k);
    for (const [k, v] of a) if (b.has(k) && JSON.stringify(v) !== JSON.stringify(b.get(k))) out.push("Modificato: " + k);
  } else {
    for (const k of new Set([...Object.keys(prima), ...Object.keys(dopo)])) if (JSON.stringify(prima[k]) !== JSON.stringify(dopo[k])) out.push(`${k}: ${val(prima[k])} → ${val(dopo[k])}`);
  }
  return out.length ? out : ["Nessuna differenza nei campi principali"];
}

async function registroApri(v) {
  registroStato.aperta = registroStato.aperta === v.id ? null : v.id;
  if (registroStato.aperta && !registroStato.dettagli.has(v.id)) {
    registroStato.dettagli.set(v.id, null); render();
    try { const [d] = await Backend.registro({ id: v.id, limite: 1 }); registroStato.dettagli.set(v.id, registroDifferenze(v.collezione, d?.prima, d?.dopo)); }
    catch { registroStato.dettagli.delete(v.id); toast("Dettaglio non disponibile: serve la connessione"); }
  }
  render();
}

async function registroScarica() {
  try {
    const tutte = [];
    for (let prima = null; ;) {
      const blocco = await Backend.registro({ prima, limite: 1000 });
      tutte.push(...blocco);
      if (blocco.length < 1000) break;
      prima = blocco[blocco.length - 1].id;
    }
    const righe = [["Data e ora", "Utente", "Azione", "Tipo di dato", "Documento", "Descrizione"],
      ...tutte.map(v => [regQuando(v.quando), v.email || "sistema", (REG_AZIONE[v.azione] || [v.azione])[0], v.collezione, v.documento_id, v.descrizione || ""])];
    const ws = XLSX.utils.aoa_to_sheet(righe);
    ws["!cols"] = [{ wch: 17 }, { wch: 28 }, { wch: 13 }, { wch: 12 }, { wch: 34 }, { wch: 50 }];
    const wb = XLSX.utils.book_new(); XLSX.utils.book_append_sheet(wb, ws, "Registro modifiche");
    await caps.downloads.save({ filename: `registro-modifiche-${todayISO()}.xlsx`, data: new Blob([XLSX.write(wb, { type: "array", bookType: "xlsx" })]) });
  } catch { toast("Registro non scaricato: serve la connessione"); }
}

function pannelloRegistro() {
  if (registroStato.voci === null && !registroStato.carica && !registroStato.errore) queueMicrotask(() => registroCarica(false));
  const s = registroStato, voci = s.voci || [];
  let corpo;
  if (s.errore === "spento") corpo = el("p", { class: "small muted", style: "margin:0" }, "Il registro non è ancora attivo sul server: va eseguito una volta lo script del registro modifiche (vedi la guida, sezione Privacy).");
  else if (s.errore) corpo = el("div", { class: "row" }, el("span", { class: "small muted" }, "Registro non caricato: serve la connessione."), el("button", { class: "soft", onclick: () => { s.errore = null; registroCarica(false); } }, "Riprova"));
  else if (s.voci === null) corpo = el("p", { class: "small muted", style: "margin:0" }, "Caricamento…");
  else if (!voci.length) corpo = el("p", { class: "small muted", style: "margin:0" }, "Nessuna modifica registrata finora. Da qui in avanti ogni salvataggio, modifica o eliminazione viene annotato.");
  else corpo = el("div", { class: "reg-lista" }, ...voci.map(v => {
    const [az, tono] = REG_AZIONE[v.azione] || [v.azione, "neutral"], aperta = s.aperta === v.id, det = s.dettagli.get(v.id);
    return el("div", { class: "reg-voce" },
      el("button", { class: "reg-riga", "aria-expanded": aperta ? "true" : "false", onclick: () => registroApri(v) },
        el("span", { class: "pill " + tono }, az),
        el("span", { class: "reg-testo" }, el("span", null, v.descrizione || v.documento_id), el("span", { class: "small muted" }, `${regQuando(v.quando)} · ${v.email || "sistema"}`)),
        el("span", { class: "chev", "aria-hidden": "true" }, aperta ? "▾" : "›")),
      aperta ? el("ul", { class: "reg-det small" }, ...(det === null || det === undefined ? [el("li", { class: "muted" }, "Caricamento…")] : det.map(t => el("li", null, t)))) : null);
  }));
  return el("section", { class: "panel", "aria-labelledby": "rg-h" },
    el("div", { class: "row" }, el("h2", { id: "rg-h" }, "Registro modifiche"),
      el("button", { class: "soft", style: "margin-left:auto", onclick: registroScarica, disabled: !voci.length || null }, "Scarica in Excel")),
    el("p", { class: "small muted", style: "margin:0" }, "Chi ha aggiunto, modificato o eliminato dati e quando. Lo scrive il server in automatico e nessuno può cambiarlo; le voci si conservano per 24 mesi."),
    corpo,
    voci.length > 0 && !s.fine ? el("div", { class: "row" }, el("button", { class: "soft", disabled: s.carica || null, onclick: () => registroCarica(true) }, s.carica ? "Caricamento…" : "Mostra altre")) : null);
}
