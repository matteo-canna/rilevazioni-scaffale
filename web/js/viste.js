"use strict";
/* ---------- viste ---------- */
const mq = matchMedia("(max-width: 760px)");
const isMobile = () => mq.matches;
mq.addEventListener?.("change", () => render());
let missing = false;        // evidenzia catena/luogo mancanti
let confirmReset = false;

const VIEWS = ["home", "rileva", "account", "archivio", "analisi", "negozi", "impostazioni", "listino"];
function view() { const h = location.hash.slice(1); return h === "prezzi" ? "analisi" : h === "nuova" ? "rileva" : VIEWS.includes(h) ? h : "home"; }
function render() {
  if (!initialized) return;
  const v = view();
  document.querySelectorAll("nav.tabs a").forEach(a => { if (a.dataset.v === v) a.setAttribute("aria-current", "page"); else a.removeAttribute("aria-current"); });
  killCharts();
  const m = $("#main"); m.replaceChildren();
  const back = $("#back"); if (back) back.hidden = v === "home";
  document.body.dataset.view = v;
  const gear = $("#gear"); if (gear) { if (v === "account") gear.setAttribute("aria-current", "page"); else gear.removeAttribute("aria-current"); }
  const parts = { home: viewHome, rileva: viewRileva, account: viewAccount, archivio: viewArchivio, analisi: viewAnalisi, negozi: viewNegozi, impostazioni: viewImpostazioni, listino: viewListino }[v]();
  const nd = archive.length ? dueList().length : 0, bd = $("#due-badge"); if (bd) { bd.hidden = !nd; bd.textContent = nd; bd.setAttribute("aria-label", nd + " da rilevare"); }
  const arcV = ["archivio", "analisi", "negozi", "impostazioni", "listino"];
  if (arcV.includes(v) && !(v === "archivio" && openId)) m.append(navArchivio(v));
  m.append(...parts.filter(Boolean));
  const det = !!m.querySelector(".det");
  document.body.classList.toggle("wide", det);
  if (!det) document.body.classList.remove("fs");
  if (det) requestAnimationFrame(fitTable);
  fotoSalva();
}
/* la tabella del dettaglio occupa tutta l'altezza disponibile dello schermo */
function fitTable() {
  const t = $(".tbl.fill"); if (!t) return;
  const top = t.getBoundingClientRect().top + scrollY;
  const head = document.body.classList.contains("fs") ? 0 : ($("header.top")?.offsetHeight || 0);
  const ab = $(".det .actionbar"), reserve = (ab && getComputedStyle(ab).position === "fixed" ? ab.offsetHeight : 0) + (isMobile() && !document.body.classList.contains("fs") ? 66 : 0) + 12;
  const fromTop = innerHeight - top - reserve, fromHead = innerHeight - head - reserve - 8;
  t.style.setProperty("--fillh", Math.max(320, fromTop >= 420 ? fromTop : fromHead) + "px");
}
addEventListener("resize", () => requestAnimationFrame(fitTable));
addEventListener("keydown", e => { if (e.key === "Escape" && document.body.classList.contains("fs")) { document.body.classList.remove("fs"); render(); } });
let hashTorna = false;
window.addEventListener("hashchange", () => {
  if (hashTorna) { hashTorna = false; return; }
  if (openId && view() !== "archivio") { if (!lasciaDettaglio()) { hashTorna = true; location.hash = "archivio"; return; } openId = null; }
  confirmReset = false; render(); scrollTo(0, 0);
});

function headerFields(obj, onChange, showErr) {
  const inp = (k, label, type = "text", extra, req) => {
    const bad = showErr && req && !obj[k];
    return el("label", { class: "f" }, el("span", null, label, req ? el("span", { class: "req", "aria-hidden": "true" }, " *") : null),
      el("input", { id: "h-" + k, type, value: obj[k] || "", required: req, "aria-invalid": bad ? "true" : null, autocomplete: "off", ...extra,
        oninput: e => { obj[k] = e.target.value; if (e.target.value) e.target.removeAttribute("aria-invalid"); onChange(); } }));
  };
  const uniq = k => [...new Set(archive.map(a => a[k]).filter(Boolean))].map(c => el("option", { value: c }));
  return el("div", { class: "grid4" },
    inp("catena", "Catena", "text", { placeholder: "es. Penny", list: "catene", enterkeyhint: "next" }, true),
    inp("luogo", "Luogo", "text", { placeholder: "es. Grugliasco", list: "luoghi", enterkeyhint: "done" }, true),
    inp("data", "Data", "date"),
    el("label", { class: "f" }, "Reparto predefinito",
      el("select", { id: "h-reparto", onchange: e => { obj.reparto = e.target.value; onChange(); } },
        ...REPARTI.map(([o, t]) => el("option", { value: o, selected: repValido(obj.reparto) === o }, o + " · " + t.toLowerCase())))),
    el("datalist", { id: "catene" }, ...uniq("catena")),
    el("datalist", { id: "luoghi" }, ...uniq("luogo")));
}

/* campi delle referenze, condivisi tra tabella (PC) e schede (telefono) */
const LABELS = { ean: "EAN", prodotto: "Prodotto", peso: "Peso in grammi", produttore: "Produttore", marchio: "Marchio o info", prezzo: "Prezzo al pezzo", prezzo_promo: "Prezzo promo", scadenza: "Scadenza", note: "Note", costo: "Costo acquisto", costo_netnet: "Costo net net", sconto_promo: "Sconto promo %" };
const EURO = /^(prezzo|costo)/; // importi in euro: sempre con due decimali (1,90 e non 1,9)
function fieldInput(r, k, kind, refresh, onChange, cls) {
  const unc = r.incerti?.includes(k);
  return el("input", { class: (cls || "") + (unc ? " unc" : ""), type: kind === "date" ? "date" : "text", inputmode: kind === "num" || kind === "pct" ? "decimal" : null,
    enterkeyhint: "next", autocomplete: "off", "aria-label": LABELS[k] || k, placeholder: segnapostoListino(r, k), title: segnapostoListino(r, k) ? "Vuoto: si usa il costo del listino" : null,
    value: kind === "num" && EURO.test(k) && num(r[k]) != null ? num(r[k]).toFixed(2).replace(".", ",") : kind === "num" && r[k] != null ? String(r[k]).replace(".", ",") : kind === "pct" && num(r[k]) != null ? String(+(num(r[k]) * 100).toFixed(2)).replace(".", ",") : (r[k] ?? ""),
    onchange: e => { let v = e.target.value.trim(); if (kind === "num") { v = num(v); if (v != null && EURO.test(k)) e.target.value = v.toFixed(2).replace(".", ","); } if (kind === "pct") { v = num(v); v = v == null ? "" : v / 100; } r[k] = v === "" ? null : v; if (r.incerti) r.incerti = r.incerti.filter(f => f !== k); if (k === "prodotto" && r.match) { matchName(r); e.target.value = r.prodotto ?? ""; } e.target.classList.remove("unc");
      if (k === "ean") { if (v) r.ean = Codici.normalizza(v) || String(v).replace(/\D/g, "") || null; const prima = r.prodotto; matchRow(r); refresh(); onChange(r.prodotto !== prima); return; }
      refresh(); onChange(false); } });
}
function repSelect(r, onChange) {
  return el("select", { "aria-label": "Reparto", onchange: e => { r.reparto = e.target.value; onChange(false); } }, ...[...REPARTI.map(x => x[0]), ...(r.reparto === "TA/BT" ? ["TA/BT"] : [])].map(o => el("option", { value: o, selected: (r.reparto || "LS") === o }, o)));
}
function removeRow(ril, i, onChange) {
  const [gone] = ril.righe.splice(i, 1); onChange(true);
  toast(`"${gone.prodotto || "Referenza"}" eliminata`, { label: "Annulla", fn: () => { ril.righe.splice(i, 0, gone); onChange(true); } });
}
const pills = (r, data) => flags(r, data).map(f => el("span", { class: "pill " + f.c, text: f.t }));

function rowsEditor(ril, onChange) { return isMobile() ? rowsCards(ril, onChange) : rowsTable(ril, onChange); }
function rowsCards(ril, onChange) {
  const wrap = el("div", { class: "cards" });
  ril.righe.forEach((r, i) => {
    const kgV = el("output", { class: "kgv" }), fl = el("div", { class: "flags" }), card = el("article", { class: "card", "aria-label": r.prodotto || "Referenza" });
    const refresh = () => {
      const kg = perKg(r); kgV.textContent = kg == null ? "–" : fmt(kg) + " €";
      const fs = flags(r, ril.data); fl.replaceChildren(...fs.map(f => el("span", { class: "pill " + f.c, text: f.t })), ...matchPills(r, () => onChange(true)));
      card.classList.toggle("alert", fs.some(f => f.k === "scaduto"));
    };
    const field = (k, label, kind = "text", cls) => el("label", { class: "f" + (cls ? " " + cls : "") }, label, fieldInput(r, k, kind, refresh, onChange));
    refresh();
    card.append(
      field("prodotto", "Prodotto", "text", "prod"), fl,
      el("div", { class: "g2" },
        field("prezzo", "Prezzo €/pz", "num"), field("prezzo_promo", "Prezzo promo €", "num"),
        field("peso", "Peso (g)", "num"), el("div", { class: "f" }, "€/kg calcolato", kgV),
        field("produttore", "Produttore"), field("marchio", "Marchio o info"),
        el("label", { class: "f" }, "Reparto", repSelect(r, onChange)), field("scadenza", "Scadenza", "date"),
        field("ean", "EAN (codice a barre)"), field("note", "Note")),
      el("div", { class: "row end" }, el("button", { class: "ghost danger", onclick: () => removeRow(ril, i, onChange) }, "Elimina referenza")));
    wrap.append(card);
  });
  return wrap;
}
const hasCost = ril => (ril.righe || []).some(r => ["costo", "costo_netnet", "sconto_promo"].some(k => num(r[k]) != null) || listinoDi(r));
function margin(r, costKey, promo) {
  const p = num(promo ? r.prezzo_promo : r.prezzo), c = costoDi(r, costKey), iva = costoDi(r, "iva") ?? 0.04; // costo dalla riga o dal listino
  if (p == null || c == null || !p) return null;
  const net = p / (1 + iva); return (net - c) / net;
}
const pct = v => v == null ? "" : Math.round(v * 100) + "%";
function rowsTable(ril, onChange, opt = {}) {
  const cost = opt.cost, tb = el("tbody");
  ril.righe.forEach((r, i) => {
    const kgTd = el("td", { class: "num" }), flDiv = el("div", { class: "flags" });
    const mTd = el("td", { class: "num grp" }), mnTd = el("td", { class: "num grp" });
    const refresh = () => { kgTd.textContent = fmt(perKg(r)); flDiv.replaceChildren(...pills(r, ril.data), ...matchPills(r, () => onChange(true))); mTd.textContent = pct(margin(r, "costo")); mnTd.textContent = pct(margin(r, "costo_netnet")); };
    const cell = (k, cls, kind = "text", tdc) => el("td", { class: tdc || null }, fieldInput(r, k, kind, refresh, onChange, cls));
    const ivaSel = el("td", { class: "grp" }, el("select", { "aria-label": "IVA", onchange: e => { r.iva = +e.target.value; refresh(); onChange(false); } },
      ...[0.04, 0.1, 0.22].map(v => el("option", { value: v, selected: (num(r.iva) ?? 0.04) === v }, Math.round(v * 100) + "%"))));
    refresh();
    tb.append(el("tr", null,
      el("td", null, el("div", { style: "display:grid;gap:4px" }, fieldInput(r, "prodotto", "text", refresh, onChange, "w-prod"), flDiv)), cell("peso", "w-num", "num"), cell("produttore", "w-mid"), cell("marchio", "w-mid"),
      cell("prezzo", "w-num", "num"), cell("prezzo_promo", "w-num", "num"), kgTd,
      el("td", null, repSelect(r, onChange)),
      cost ? [ivaSel, cell("costo", "w-num", "num", "grp"), mTd, cell("costo_netnet", "w-num", "num", "grp"), mnTd, cell("sconto_promo", "w-num", "pct", "grp")] : null,
      cell("scadenza", "w-date", "date"), cell("note", "w-mid"), cell("ean", "w-mid"),
      el("td", null, el("button", { class: "icon danger", title: "Elimina riga", "aria-label": "Elimina " + (r.prodotto || "riga"), onclick: () => removeRow(ril, i, onChange) }, "✕"))));
  });
  const heads = [["Prodotto e avvisi"], ["Peso g", "num"], ["Produttore"], ["Marchio o info"], ["€/pz", "num"], ["€/pz promo", "num"], ["€/kg", "num"], ["Rep."],
    ...(cost ? [["IVA", "grp"], ["Costo", "num grp"], ["Margine", "num grp"], ["Costo NN", "num grp"], ["Marg. NN", "num grp"], ["Sc. promo", "num grp"]] : []),
    ["Scadenza"], ["Note"], ["EAN"], [el("span", { class: "vh" }, "Elimina")]];
  return el("div", { class: "tbl edit" + (opt.dense ? " dense fill" : "") }, el("table", null,
    el("thead", null, el("tr", null, ...heads.map(([h, c]) => el("th", { scope: "col", class: c || null }, h)))),
    tb));
}

function kpis(ril) {
  const s = summary(ril);
  const k = (n, label, cls) => el("div", { class: "kpi" + (cls ? " " + cls : "") }, el("b", null, n), el("span", { class: "small muted" }, label));
  return el("div", { class: "kpis" },
    k(s.righe, "referenze"),
    k(s.scaduti, "scaduti a scaffale", s.scaduti ? "bad" : "ok"),
    k(s.tmc + s.inscadenza, "TMC superato o in scadenza", s.tmc + s.inscadenza ? "warn" : "ok"),
    k(s.promo, "in promo"));
}

function addFiles(list) {
  let n = 0;
  const nuove = [];
  for (const f of list) if (f.type.startsWith("image/") || /\.(heic|heif)$/i.test(f.name)) { const p = { file: f, url: URL.createObjectURL(f), done: false, reparto: repValido(draft.reparto) }; photos.push(p); nuove.push(p); n++; }
  Codici.leggiFotoInSottofondo(nuove);
  render(); if (n) toast(n === 1 ? "Foto aggiunta" : n + " foto aggiunte");
}

function viewArchivio() {
  const out = [el("div", { class: "row" }, el("h1", null, "Archivio"),
    archive.length && !openId ? el("button", { class: "ghost", style: "margin-left:auto", onclick: () => save(`Rilevazioni complete ${todayISO()}.xlsx`, buildXlsx([...archive].reverse())) }, "Scarica tutto in Excel") : null)];
  if (archiveState === "nodb") return [...out, el("div", { class: "note warn", text: "L'archivio non è disponibile: controlla di aver fatto l'accesso." })];
  if (archiveState === "err") return [...out, el("div", { class: "note warn", text: "L'archivio non risponde. Ricarica la pagina." })];
  if (archiveState === "loading" || archiveState === "slow") out.push(el("div", { class: "muted", role: "status", text: archiveState === "slow" ? "L'archivio non risponde ancora…" : "Carico l'archivio…" }));
  const ril = openId && archive.find(a => a.id === openId);
  if (ril) return [detail(ril)];
  if (!archive.length && archiveState !== "loading") return [...out, el("div", { class: "panel" }, el("h2", null, "Ancora nessuna rilevazione"), el("p", { class: "muted", style: "margin:0" }, "Le rilevazioni salvate compaiono qui, uguali su PC e telefono."), el("div", null, el("a", { class: "btnlink", href: "#rileva" }, "Fai la prima rilevazione")))];
  const cerca = el("input", { id: "arcq", type: "search", value: arcQ, placeholder: "Cerca insegna, città o data…", "aria-label": "Cerca nell'archivio", autocomplete: "off",
    oninput: e => { arcQ = e.target.value; clearTimeout(viewArchivio.t); viewArchivio.t = setTimeout(() => { render(); const i = $("#arcq"); i.focus(); i.setSelectionRange(arcQ.length, arcQ.length); }, 250); } });
  const qq = nz(arcQ).split(" ").filter(Boolean);
  const vis = qq.length ? archive.filter(a => { const t = nz(`${a.catena} ${a.luogo} ${itDate(a.data)}`); return qq.every(w => t.includes(w)); }) : archive;
  out.push(cerca);
  if (!vis.length) out.push(el("div", { class: "panel" }, el("p", { style: "margin:0" }, `Nessuna rilevazione per "${arcQ}".`), el("div", null, el("button", { class: "soft", onclick: () => { arcQ = ""; render(); } }, "Mostra tutte"))));
  const mesi = new Map();
  for (const a of vis) { const k = (a.data || "").slice(0, 7); if (!mesi.has(k)) mesi.set(k, []); mesi.get(k).push(a); }
  const nomeMese = k => k ? new Date(k + "-15").toLocaleDateString("it-IT", { month: "long", year: "numeric" }) : "Senza data";
  for (const [k, lista] of mesi) out.push(el("section", { class: "mese", "aria-label": nomeMese(k) },
    el("h2", { class: "mese-h" }, nomeMese(k), el("span", { class: "small muted" }, " · " + lista.length)),
    el("div", { class: "list", role: "list" }, ...lista.map(a => el("div", { role: "listitem" }, rigaArchivio(a))))));
  return out;
}
let arcQ = "";
function rigaArchivio(a) {
  {
    const s = summary(a);
    return el("button", { class: "item", onclick: () => { openId = a.id; render(); scrollTo(0, 0); } },
      el("span", { class: "it-main" }, el("span", { class: "t" }, `${a.catena} · ${a.luogo}`), el("span", { class: "small muted" }, `${itDate(a.data)} · ${s.righe} referenze`)),
      el("span", { class: "r" }, ...(() => { const d = diffVisit(a); return d ? [d.su.length ? el("span", { class: "pill bad", text: "▲ " + d.su.length }) : null, d.giu.length ? el("span", { class: "pill ok", text: "▼ " + d.giu.length }) : null, d.promoNuove.length ? el("span", { class: "pill info", text: d.promoNuove.length + " nuove promo" }) : null] : []; })(), s.scaduti ? el("span", { class: "pill bad", text: s.scaduti + " scaduti" }) : null, s.tmc + s.inscadenza ? el("span", { class: "pill warn", text: (s.tmc + s.inscadenza) + " TMC/in scadenza" }) : null, s.promo ? el("span", { class: "pill neutral", text: s.promo + " promo" }) : null),
      el("span", { class: "chev", "aria-hidden": "true" }, "›"));
  }
}
let detView = lsGet("detView") || "cards";   // telefono: schede o tabella
/* modifiche in corso nel dettaglio: sopravvivono agli aggiornamenti dell'archivio finché non si salva o si esce */
let det = null; // { id, edit, dirty }
function lasciaDettaglio() {
  if (det?.dirty && !confirm("Hai modifiche non salvate in questa rilevazione. Uscire senza salvarle?")) return false;
  det = null; return true;
}
addEventListener("beforeunload", e => { if (det?.dirty) { e.preventDefault(); e.returnValue = ""; } });
function detail(ril) {
  if (!det || det.id !== ril.id || (!det.dirty && !det.saving)) det = { id: ril.id, base: Backend.revision("rilevazioni",ril.id), edit: JSON.parse(JSON.stringify(ril)), dirty: false };
  const edit = det.edit;
  const sporco = () => { det.editVersion = (det.editVersion || 0) + 1; det.dirty = true; saveBtn.disabled = false; };
  let confirmDel = false;
  const cost = hasCost(edit);
  const wrap = el("section", { class: "panel det", "aria-label": "Dettaglio rilevazione" });
  const kpiSlot = el("span");
  const ckpi = () => { const s = summary(edit); return el("div", { class: "kc" },
    el("span", { class: "pill info", text: s.righe + " referenze" }),
    s.scaduti ? el("span", { class: "pill bad", text: s.scaduti + " scaduti" }) : null,
    s.tmc + s.inscadenza ? el("span", { class: "pill warn", text: (s.tmc + s.inscadenza) + " TMC/in scadenza" }) : null,
    s.promo ? el("span", { class: "pill info", text: s.promo + " in promo" }) : null); };
  const saveBtn = el("button", { class: "primary", disabled: !det.dirty, onclick: async () => {
    const current = det;
    if (current.saving) return;
    const editVersion = current.editVersion;
    current.saving = true; saveBtn.disabled = true;
    try {
      const { id, ...body } = edit;
      body.aggiornata = new Date().toISOString();
      const result = await caps.db.collection("rilevazioni").doc(id).set(structuredClone(body),current.base);
      current.base = Backend.revision("rilevazioni",id);
      current.dirty = current.editVersion !== editVersion;
      toast(result?.local ? "Modifiche in attesa di invio" : "Modifiche salvate");
    } catch (e) {
      current.dirty = true;
      toast(e.code === "conflict" ? "Conflitto. Scarica le modifiche prima di riaprire la visita." : "Salvataggio non riuscito, riprova",
        {label:"Scarica copia",fn: () => save("modifica.json",new Blob([JSON.stringify(edit)],{type:"application/json"}))});
    } finally { current.saving = false; if (current === det) render(); }
  } }, "Salva modifiche");
  let hdrOpen = false;
  const paint = () => {
    const fs = document.body.classList.contains("fs"), mob = isMobile(), table = !mob || detView === "table";
    kpiSlot.replaceChildren(ckpi());
    const fsBtn = table ? el("button", { onclick: () => { document.body.classList.toggle("fs"); paint(); scrollTo(0, 0); requestAnimationFrame(fitTable); } }, fs ? (mob ? "✕ Esci" : "✕ Esci da schermo intero") : "⤢ Schermo intero") : null;
    const hdr = hdrOpen && !fs ? el("div", { class: "hdrbox" }, headerFields(edit, sporco, false)) : null;
    wrap.replaceChildren(...[
      el("div", { class: "dtop" },
        fs ? null : el("button", { class: "ghost", style: "padding-inline:6px", onclick: () => { if (!lasciaDettaglio()) return; openId = null; render(); } }, "‹ Archivio"),
        el("h1", { class: "det-h" }, `${edit.catena} · ${edit.luogo} · ${itDate(edit.data)}`),
        kpiSlot,
        el("div", { class: "sp" },
          mob ? el("div", { class: "seg hide-fs", role: "group", "aria-label": "Vista" },
            ...[["cards", "Schede"], ["table", "Tabella"]].map(([v, l]) => el("button", { "aria-pressed": detView === v ? "true" : "false", onclick: () => { detView = v; lsSet("detView", v); paint(); requestAnimationFrame(fitTable); } }, l))) : null,
          el("button", { class: "hide-fs", "aria-expanded": hdrOpen ? "true" : "false", onclick: () => { hdrOpen = !hdrOpen; paint(); requestAnimationFrame(fitTable); } }, hdrOpen ? "Chiudi intestazione" : "Modifica intestazione"),
          fsBtn,
          el("button", { class: "hide-fs", onclick: () => save(fname(edit, "xlsx"), buildXlsx([edit])) }, "Excel"),
          el("button", { class: "hide-fs", onclick: () => save(fname(edit, "pdf"), buildPdf(edit)) }, "PDF"),
          mob ? null : saveBtn)),
      hdr,
      alertsPanel(edit),
      table ? rowsTable(edit, full => { sporco(); if (full) { paint(); requestAnimationFrame(fitTable); } else kpiSlot.replaceChildren(ckpi()); }, { cost, dense: true })
        : rowsCards(edit, full => { sporco(); if (full) paint(); else kpiSlot.replaceChildren(ckpi()); }),
      edit.osservazioni?.length ? el("div", { class: "hide-fs", style: "display:grid;gap:6px" }, el("h3", null, "Osservazioni"), el("ul", { class: "obs" }, ...edit.osservazioni.map(o => el("li", null, o)))) : null,
      !Backend.puo("eliminare") ? null : el("div", { class: "row hide-fs" },
        confirmDel ? el("span", { class: "row" }, el("span", { class: "small" }, "Eliminare definitivamente questa rilevazione?"), el("button", { class: "danger", onclick: () => deleteRil(ril.id) }, "Sì, elimina"), el("button", { onclick: () => { confirmDel = false; paint(); } }, "Annulla"))
          : el("button", { class: "ghost danger", onclick: () => { confirmDel = true; paint(); } }, "Elimina rilevazione")),
      mob ? el("div", { class: "actionbar" }, saveBtn) : null].filter(Boolean));
  };
  paint();
  return wrap;
}

let q = "";
