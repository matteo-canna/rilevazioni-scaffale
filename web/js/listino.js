/* Listino del cliente: costi di cessione per prodotto, importati da Excel.
   Con il listino l'app calcola da sola il margine delle insegne su ogni prezzo rilevato
   e il posizionamento dei prodotti del cliente rispetto ai concorrenti sullo stesso scaffale.
   Il listino e' il documento config/listino dell'archivio condiviso (config/listino-precedente = versione prima dell'ultimo import).
   Caricato prima dello script principale di index.html: usa a runtime el, toast, caps, archive, nomi, canon, refKey... */
"use strict";

let listino = { voci: [] }, listinoPrec = null;

/* ---------- riconoscere i prodotti del listino nelle righe rilevate ---------- */
const pulisciProd = s => tidy(String(s ?? "").replace(/(^|[\s,])(s\.?\s?r\.?\s?l|s\.?\s?p\.?\s?a|s\.?\s?n\.?\s?c|s\.?\s?a\.?\s?s|soc\.?\s?coop(\.?\s?agr(icola)?)?)\.?(?=[\s,]|$)/gi, " ").replace(/[\s,.;-]+$/, ""));
function chiaveLs(x, nome) {
  const n = nz(canon(nome || x.prodotto)), g = num(x.peso);
  if (!n || g == null) return null;
  const p = nz(pulisciProd(x.produttore)), m = nz(x.marchio) === nz(x.produttore) ? "" : nz(x.marchio);
  return { e: [n, g, p, m].join("|"), l: [n, g, p].join("|") };
}
let lsIdx = null, lsFirma = "", lsVoci = null;
function lsIndice() {
  const firma = (listino.aggiornato || "") + "|" + (listino.voci || []).length + "|" + aliasIdx.size + "|" + tokIdx.size;
  if (lsIdx && firma === lsFirma && lsVoci === listino.voci) return lsIdx;
  lsVoci = listino.voci;
  const ean = new Map(), esatto = new Map(), largo = new Map();
  for (const v of listino.voci || []) {
    const e = eanOf(v.ean); if (e && !ean.has(e)) ean.set(e, v);
    const k = chiaveLs(v, v.nome_std); if (!k) continue;
    if (!esatto.has(k.e)) esatto.set(k.e, v);
    largo.set(k.l, largo.has(k.l) && largo.get(k.l) !== v ? null : v);
  }
  lsFirma = firma; lsIdx = { ean, esatto, largo };
  return lsIdx;
}
/* voce del listino che corrisponde a una riga rilevata (per EAN, poi per nome standard + peso + produttore [+ marchio]) */
function listinoDi(r) {
  if (!r || !(listino.voci || []).length) return null;
  const ix = lsIndice(), e = eanOf(r.ean);
  if (e && ix.ean.has(e)) return ix.ean.get(e);
  const k = chiaveLs(r); if (!k) return null;
  return ix.esatto.get(k.e) || ix.largo.get(k.l) || null;
}
const listinoPerEan = e => { const k = eanOf(e); return k && (listino.voci || []).length ? lsIndice().ean.get(k) || null : null; };
/* costo (o altro dato del listino) di una riga: quello scritto sulla riga, altrimenti quello del listino */
function costoDi(r, k) {
  const v = num(r?.[k]); if (v != null) return v;
  const li = listinoDi(r); return li ? num(li[k]) : null;
}
const COSTI_LS = ["costo", "costo_netnet", "sconto_promo"];
function segnapostoListino(r, k) {
  if (!COSTI_LS.includes(k) || num(r[k]) != null) return null;
  const li = listinoDi(r), v = li ? num(li[k]) : null; if (v == null) return null;
  return k === "sconto_promo" ? String(+(v * 100).toFixed(2)).replace(".", ",") : v.toFixed(2).replace(".", ",");
}
function pillListino(r) {
  const li = listinoDi(r); if (!li) return null;
  const m = margin(r, "costo");
  return el("span", { class: "pill ok", title: "Prodotto del listino" + (li.codice ? " · codice " + li.codice : "") + (num(li.costo) != null ? " · costo " + fmt(num(li.costo)) + " €" : "") },
    m == null ? "Listino" : "Listino · margine " + pct(m));
}

/* ---------- lettura del file Excel / CSV ---------- */
const normH = s => String(s ?? "").toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/€/g, " eur ").replace(/[^a-z0-9%]+/g, " ").trim();
const CAMPI_LS = [
  ["codice", "Codice articolo", h => /^(cod|codice|codice articolo|cod art|cod articolo|articolo|sku|rif|riferimento|codice interno|codice prodotto)$/.test(h)],
  ["ean", "EAN / codice a barre", h => /\b(ean|ean13|ean 13|gtin|barcode|codice a barre|bar code|upc)\b/.test(h)],
  ["prodotto", "Prodotto", h => /^(prodotto|prodotti|descrizione|desc|nome|nome prodotto|denominazione|referenza|articolo descrizione|descrizione articolo|descrizione prodotto)$/.test(h) || /^descrizione\b/.test(h)],
  ["peso", "Peso in grammi", h => /^(peso|pesi|grammatura|formato|gr|g|grammi|peso netto)\b/.test(h)],
  ["produttore", "Produttore", h => /^(produttore|fornitore|azienda|casa produttrice|ditta|casa)\b/.test(h)],
  ["marchio", "Marchio o linea", h => /^(marchio|marca|brand|linea)\b/.test(h)],
  ["costo_netnet", "Costo net net", h => /net ?net/.test(h)],
  ["sconto_promo", "Sconto promo %", h => /^sconto/.test(h)],
  ["margine_ipotetico", "Margine ipotetico %", h => /^margine (ipotetico|obiettivo|target|atteso)$/.test(h)],
  ["prezzo_consigliato", "Prezzo al pubblico consigliato", h => /(consigliat|al pubblico|^pvp|^ppc|prezzo vendita|prezzo di vendita)/.test(h)],
  ["costo", "Costo / prezzo di cessione", h => /^(costo|costi|listino|prezzo listino|prezzo di listino|prezzo cessione|prezzo di cessione|prezzo netto|prezzo|cessione|costo acquisto|prezzo acquisto)\b/.test(h) || (/\bac\b/.test(h) && /\beur\b/.test(h))],
  ["iva", "IVA %", h => /^(iva|aliquota)\b/.test(h)],
];
function numIt(v) {
  if (v == null || v === "") return null;
  if (typeof v === "number") return isFinite(v) ? v : null;
  let s = String(v).replace(/[€%\s]/g, "").replace(/[^\d.,-]/g, "");
  if (s.includes(",") && s.includes(".")) s = s.lastIndexOf(",") > s.lastIndexOf(".") ? s.replace(/\./g, "").replace(",", ".") : s.replace(/,/g, "");
  else s = s.replace(",", ".");
  const n = parseFloat(s); return isFinite(n) ? n : null;
}
function pesoDa(v) {
  if (v == null || v === "") return null;
  const s = String(v).toLowerCase();
  if (/var|al kg|a peso|sfuso/.test(s)) return 1000;
  const n = numIt(v); if (n == null || n <= 0) return null;
  if (/\bkg\b|\bkg$|\d\s*kg|\bl\b|\d\s*l$|litr/.test(s)) return Math.round(n * 1000);
  if (typeof v === "number" && n <= 5 && !Number.isInteger(n)) return Math.round(n * 1000); // 0,200 = 200 g
  return Math.round(n);
}
const pctDa = v => { const n = numIt(v); if (n == null) return null; return typeof v === "string" && v.includes("%") ? n / 100 : n > 1 ? n / 100 : n; };
function trovaIntestazione(aoa) {
  let best = null;
  for (let i = 0; i < Math.min(15, aoa.length); i++) {
    const map = {}; let dataCol = null;
    (aoa[i] || []).forEach((c, j) => {
      const h = normH(c); if (!h) return;
      if (h === "data" || h === "data rilevazione") { dataCol = j; return; }
      const f = CAMPI_LS.find(x => x[2](h)); if (f && !(f[0] in map)) map[f[0]] = j;
    });
    const n = Object.keys(map).length;
    if ((map.prodotto != null || map.ean != null) && n >= 2 && (!best || n > best.n)) best = { riga: i, map, dataCol, n };
  }
  return best;
}
function vociDaFoglio(imp) {
  const m = imp.map, out = new Map(); let righe = 0;
  const v = (row, k) => m[k] == null ? null : row[m[k]];
  for (const row of imp.aoa.slice(imp.riga + 1)) {
    if (!row || !row.some(x => x != null && x !== "")) continue;
    const prodotto = tidy(v(row, "prodotto") ?? ""), ean = Codici.normalizza(v(row, "ean")) || eanOf(v(row, "ean"));
    if (!prodotto && !ean) continue;
    righe++;
    const x = { id: uid(), prodotto, ean, codice: v(row, "codice") != null ? tidy(v(row, "codice")) : null, peso: pesoDa(v(row, "peso")),
      produttore: v(row, "produttore") ? pulisciProd(v(row, "produttore")) : null, marchio: v(row, "marchio") ? tidy(v(row, "marchio")) : null,
      costo: numIt(v(row, "costo")), costo_netnet: numIt(v(row, "costo_netnet")), sconto_promo: pctDa(v(row, "sconto_promo")),
      margine_ipotetico: pctDa(v(row, "margine_ipotetico")), prezzo_consigliato: numIt(v(row, "prezzo_consigliato")), iva: pctDa(v(row, "iva")) };
    for (const k of Object.keys(x)) if (x[k] == null || x[k] === "") delete x[k];
    const std = x.prodotto && findStd(x.prodotto); if (std) x.nome_std = std;
    const kk = chiaveLs(x, x.nome_std), chiave = x.ean || kk?.e || (x.codice ? "c:" + x.codice : "n:" + nz(x.prodotto) + "|" + (x.peso ?? ""));
    const data = imp.dataCol != null ? row[imp.dataCol] : null, t = data instanceof Date ? data.getTime() : typeof data === "number" ? data : 0;
    const o = out.get(chiave);
    if (!o || t >= (o._t || 0)) { if (o) { for (const [k, val] of Object.entries(o)) if (x[k] == null && k !== "_t") x[k] = val; x.id = o.id; } x._t = t; out.set(chiave, x); }
  }
  const voci = [...out.values()].map(({ _t, ...x }) => x);
  return { voci, righe };
}
/* listino dai costi gia' scritti nelle rilevazioni (le colonne "ac" del file Excel storico) */
function vociDaStorico() {
  const out = new Map();
  for (const a of [...archive].sort((x, y) => (x.data || "").localeCompare(y.data || ""))) for (const r of a.righe || []) {
    if (![...COSTI_LS, "margine_ipotetico"].some(k => num(r[k]) != null) || num(r.costo) == null && num(r.costo_netnet) == null) continue;
    const nome = canon(r.prodotto); if (!nome) continue;
    const x = { prodotto: nome, peso: num(r.peso), produttore: r.produttore ? pulisciProd(r.produttore) : null, marchio: r.marchio || null, ean: eanOf(r.ean),
      costo: num(r.costo), costo_netnet: num(r.costo_netnet), sconto_promo: num(r.sconto_promo), margine_ipotetico: num(r.margine_ipotetico), iva: num(r.iva) };
    if (findStd(nome)) x.nome_std = findStd(nome);
    const k = refKey(r), o = out.get(k);
    const y = { id: o?.id || uid(), ...(o || {}) };
    for (const [f, val] of Object.entries(x)) if (val != null && val !== "") y[f] = val;
    out.set(k, y);
  }
  return [...out.values()];
}

/* ---------- salvataggio ---------- */
async function salvaListino(voci, origine, tieniPrecedente) {
  await ready;
  if (!caps.db) { toast("Archivio non disponibile: controlla di aver fatto l'accesso"); return false; }
  const doc = JSON.parse(JSON.stringify({ voci, aggiornato: new Date().toISOString(), origine: origine || listino.origine || null }));
  try {
    if (tieniPrecedente && (listino.voci || []).length) { const prec = JSON.parse(JSON.stringify(listino)); await caps.db.collection("config").doc("listino-precedente").set(prec); listinoPrec = prec; }
    await caps.db.collection("config").doc("listino").set(doc);
    listino = doc; lsIdx = null; diffCache?.clear?.();
    return true;
  } catch (e) { toast(e?.code === "invalid_argument" ? "Non hai i permessi per modificare il listino" : "Listino non salvato, riprova"); return false; }
}
let lsSalvaT = null;
function salvaVoceDopo() { clearTimeout(lsSalvaT); lsIdx = null; lsSalvaT = setTimeout(() => salvaListino(listino.voci, null, false), 700); }

/* ---------- posizionamento e margini ---------- */
const mediaGeo = xs => xs.length ? Math.exp(xs.reduce((s, x) => s + Math.log(x), 0) / xs.length) : null;
const mediaA = xs => xs.length ? xs.reduce((s, x) => s + x, 0) / xs.length : null;
function posizionamento(rils) {
  const prodotti = new Map();
  for (const a of rils) {
    const mie = [], perNome = new Map();
    for (const r of a.righe || []) {
      const li = listinoDi(r);
      if (li) { mie.push([r, li]); continue; }
      const kg = perKg(r); if (kg == null || kg <= 0) continue;
      const n = nz(canon(r.prodotto)); if (!perNome.has(n)) perNome.set(n, []); perNome.get(n).push({ r, kg });
    }
    for (const [r, li] of mie) {
      const p = num(r.prezzo); if (p == null) continue;
      const kg = perKg(r), conc = perNome.get(nz(canon(r.prodotto))) || [];
      const media = mediaGeo(conc.map(x => x.kg)), min = conc.reduce((m, x) => !m || x.kg < m.kg ? x : m, null);
      const o = { a, r, li, p, promo: num(r.prezzo_promo), kg, n: conc.length, media, min, idx: kg != null && media ? 100 * kg / media : null,
        marg: margin(r, "costo"), margNN: margin(r, "costo_netnet"), ipot: costoDi(r, "margine_ipotetico") ?? 0.4 };
      o.sotto = o.marg != null && o.marg < o.ipot - 0.005;
      if (!prodotti.has(li)) prodotti.set(li, { li, obs: [] });
      prodotti.get(li).obs.push(o);
    }
  }
  // per ogni prodotto: l'ultima osservazione in ogni insegna
  for (const g of prodotti.values()) {
    g.obs.sort((x, y) => (y.a.data || "").localeCompare(x.a.data || ""));
    const perC = new Map(); for (const o of g.obs) { const c = chainOf(o.a.catena); if (!perC.has(c)) perC.set(c, o); }
    g.ultime = [...perC.values()];
    g.marg = mediaA(g.ultime.map(o => o.marg).filter(v => v != null));
    g.idx = mediaGeo(g.ultime.map(o => o.idx).filter(v => v != null));
    g.sotto = g.ultime.filter(o => o.sotto).length;
    const ps = g.ultime.map(o => o.p); g.min = Math.min(...ps); g.max = Math.max(...ps);
  }
  const catene = new Map();
  for (const g of prodotti.values()) for (const o of g.ultime) {
    const c = chainOf(o.a.catena); let x = catene.get(c); if (!x) catene.set(c, x = { catena: c, prodotti: 0, marg: [], margNN: [], idx: [], sotto: 0 });
    x.prodotti++; if (o.marg != null) x.marg.push(o.marg); if (o.margNN != null) x.margNN.push(o.margNN); if (o.idx != null) x.idx.push(o.idx); if (o.sotto) x.sotto++;
  }
  const perCatena = [...catene.values()].map(x => ({ ...x, margM: mediaA(x.marg), margNNM: mediaA(x.margNN), indice: mediaGeo(x.idx), n: x.idx.length })).sort((a, b) => b.prodotti - a.prodotti || a.catena.localeCompare(b.catena));
  const tutte = [...prodotti.values()].flatMap(g => g.ultime);
  return { prodotti, perCatena, marg: mediaA(tutte.map(o => o.marg).filter(v => v != null)), idx: mediaGeo(tutte.map(o => o.idx).filter(v => v != null)), sotto: tutte.filter(o => o.sotto).length, nOss: tutte.length };
}
const idxTesto = v => v == null ? "–" : Math.abs(v - 100) < 0.5 ? "in linea" : (v > 100 ? "+" : "−") + fmt(Math.abs(v - 100), 0) + "%";
const idxClasse = v => v == null ? "neutral" : v > 105 ? "bad" : v < 95 ? "ok" : "info";

/* ---------- export Excel ---------- */
const COL_LS = [["codice", "Codice"], ["ean", "EAN"], ["prodotto", "Prodotto"], ["nome_std", "Nome in anagrafica"], ["peso", "Peso (g)"], ["produttore", "Produttore"], ["marchio", "Marchio"],
  ["costo", "Costo €/pz o €/kg"], ["costo_netnet", "Costo net net"], ["sconto_promo", "Sconto promo %"], ["margine_ipotetico", "Margine ipotetico %"], ["prezzo_consigliato", "Prezzo al pubblico consigliato"], ["iva", "IVA %"]];
function xlsxListino(voci) {
  const pctK = ["sconto_promo", "margine_ipotetico", "iva"];
  const aoa = [COL_LS.map(c => c[1]), ...voci.map(v => COL_LS.map(([k]) => v[k] == null ? null : pctK.includes(k) ? +(v[k] * 100).toFixed(2) : v[k]))];
  const ws = XLSX.utils.aoa_to_sheet(aoa); ws["!cols"] = COL_LS.map(([k]) => ({ wch: k === "prodotto" || k === "nome_std" ? 32 : k === "ean" ? 15 : 13 }));
  const wb = XLSX.utils.book_new(); XLSX.utils.book_append_sheet(wb, ws, "Listino");
  if (!voci.length) XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet([["Come compilare il listino"], [""],
    ["Una riga per prodotto. Servono almeno Prodotto (o EAN) e Costo."], ["Peso in grammi (1000 per i prodotti a peso variabile venduti al kg)."],
    ["Costo: prezzo di cessione all'insegna, al pezzo se peso fisso, al kg se peso variabile (come la colonna €/kg o pz (ac) del file Rilevazioni)."],
    ["Le percentuali si possono scrivere 30 oppure 30%."], ["L'EAN collega il prodotto senza errori: se manca, l'app usa nome, peso, produttore e marchio."]]), "Istruzioni");
  return new Blob([XLSX.write(wb, { type: "array", bookType: "xlsx" })]);
}
function xlsxPosizionamento(pos, periodo) {
  const r2 = v => v == null ? null : +v.toFixed(2), p1 = v => v == null ? null : +(v * 100).toFixed(1);
  const oss = [["Data", "Insegna", "Luogo", "Codice", "EAN", "Prodotto", "Peso (g)", "Produttore", "Marchio", "Prezzo €", "Promo €", "€/kg", "Costo", "Costo net net", "Margine insegna %", "Margine net net %", "Margine ipotetico %", "Concorrenti sullo scaffale", "€/kg medio concorrenti", "Indice (100 = media concorrenti)", "Concorrente più economico", "€/kg più economico"]];
  for (const g of pos.prodotti.values()) for (const o of g.obs) oss.push([itDate(o.a.data), o.a.catena, o.a.luogo, g.li.codice || null, g.li.ean || eanOf(o.r.ean), canon(o.r.prodotto), num(o.r.peso), o.r.produttore || null, o.r.marchio || null,
    r2(o.p), r2(o.promo), r2(o.kg), r2(costoDi(o.r, "costo")), r2(costoDi(o.r, "costo_netnet")), p1(o.marg), p1(o.margNN), p1(o.ipot), o.n, r2(o.media), o.idx == null ? null : +o.idx.toFixed(1), o.min ? prodLabel(o.min.r) : null, r2(o.min?.kg)]);
  const prod = [["Codice", "Prodotto", "Peso (g)", "Produttore", "Marchio", "Costo", "Insegne in cui è stato trovato", "Prezzo min €", "Prezzo max €", "Margine medio insegne %", "Indice medio (100 = media concorrenti)", "Prezzi sotto il margine ipotetico"]];
  for (const g of pos.prodotti.values()) prod.push([g.li.codice || null, g.li.nome_std || g.li.prodotto, num(g.li.peso), g.li.produttore || null, g.li.marchio || null, num(g.li.costo), g.ultime.length, r2(g.min), r2(g.max), p1(g.marg), g.idx == null ? null : +g.idx.toFixed(1), g.sotto]);
  const cat = [["Insegna", "Prodotti del listino trovati", "Margine medio %", "Margine net net medio %", "Indice (100 = media concorrenti)", "Prezzi sotto il margine ipotetico"], ...pos.perCatena.map(x => [x.catena, x.prodotti, p1(x.margM), p1(x.margNNM), x.indice == null ? null : +x.indice.toFixed(1), x.sotto])];
  const wb = XLSX.utils.book_new();
  for (const [n, a, w] of [["Per insegna", cat, 18], ["Per prodotto", prod, 16], ["Tutti i prezzi", oss, 14]]) { const ws = XLSX.utils.aoa_to_sheet(a); ws["!cols"] = a[0].map(() => ({ wch: w })); XLSX.utils.book_append_sheet(wb, ws, n); }
  XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet([["Periodo", periodo], ["Margine insegna", "(prezzo a scaffale senza IVA − costo del listino) / prezzo senza IVA"], ["Indice", "€/kg del prodotto del cliente diviso la media (geometrica) dei €/kg degli stessi prodotti di altri produttori nella stessa rilevazione, × 100. Sopra 100 il prodotto del cliente costa di più."], ["Prezzi", "Prezzi a scaffale, promo escluse. Per insegna e prodotto si usa l'ultima rilevazione."]]), "Note");
  return new Blob([XLSX.write(wb, { type: "array", bookType: "xlsx" })]);
}

/* ---------- vista Listino ---------- */
let lsImp = null, lsQ = "", lsAperto = null, lsOrd = "pos", lsPer = (() => { try { return JSON.parse(localStorage.getItem("lsPer")); } catch { return null; } })() || "12m", lsTutti = false, lsElimina = false;
const CSS_LS = `
.ls-map{display:grid;grid-template-columns:repeat(auto-fill,minmax(220px,1fr));gap:10px}
.ls-map select{min-height:38px;font-size:.88rem}
.ls-h{display:grid;gap:4px}
.ls-sum{display:flex;flex-wrap:wrap;gap:6px}
details.ls-p{border:1px solid var(--line);border-radius:10px;background:var(--surface)}
details.ls-p[open]{border-color:var(--accent)}
details.ls-p>summary{list-style:none;cursor:pointer;display:flex;flex-wrap:wrap;gap:6px 12px;align-items:center;padding:10px 12px;min-height:56px}
details.ls-p>summary::-webkit-details-marker{display:none}
details.ls-p>summary .r{margin-left:auto;display:flex;flex-wrap:wrap;gap:6px;align-items:center;justify-content:flex-end}
details.ls-p[open]>summary .chev{transform:rotate(90deg)}
.ls-body{display:grid;gap:12px;padding:0 12px 12px}
.ls-ed{display:grid;grid-template-columns:repeat(auto-fill,minmax(150px,1fr));gap:10px}
.ls-ed input{min-height:38px;font-size:.9rem}
.ls-list{display:grid;gap:8px}
@media (max-width:760px){.ls-ed input{min-height:44px;font-size:16px}.ls-map select{min-height:44px;font-size:16px}}`;
document.head.append(Object.assign(document.createElement("style"), { textContent: CSS_LS }));

function scegliFileListino() {
  const f = el("input", { type: "file", accept: ".xlsx,.xls,.xlsm,.csv,.ods,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,application/vnd.ms-excel,text/csv", hidden: true,
    onchange: async e => { const file = e.target.files?.[0]; f.remove(); if (file) await leggiFileListino(file); } });
  document.body.append(f); f.click();
}
async function leggiFileListino(file) {
  if (!window.XLSX) return toast("Libreria Excel non caricata, ricarica la pagina");
  let wb; try { wb = XLSX.read(await file.arrayBuffer(), { type: "array", cellDates: true }); } catch { return toast("Non riesco ad aprire il file: serve un Excel (.xlsx, .xls) o un CSV"); }
  let best = null;
  for (const n of wb.SheetNames) {
    const aoa = XLSX.utils.sheet_to_json(wb.Sheets[n], { header: 1, raw: true, defval: null, blankrows: false });
    const h = trovaIntestazione(aoa); if (h && (!best || h.n > best.h.n)) best = { n, aoa, h };
  }
  if (!best) return toast("Non trovo le intestazioni: servono almeno le colonne Prodotto (o EAN) e Costo. Scarica il modello.");
  lsImp = { origine: file.name + (wb.SheetNames.length > 1 ? ` (foglio ${best.n})` : ""), aoa: best.aoa, riga: best.h.riga, map: best.h.map, dataCol: best.h.dataCol, modo: (listino.voci || []).length ? "aggiorna" : "sostituisci" };
  ricalcolaImp(); location.hash = "listino"; render(); scrollTo(0, 0);
}
function ricalcolaImp() { if (lsImp.aoa) Object.assign(lsImp, vociDaFoglio(lsImp)); }
function unisciVoci(vecchie, nuove) {
  const out = vecchie.map(v => ({ ...v })), ix = new Map();
  const chiavi = v => [eanOf(v.ean) && "e:" + eanOf(v.ean), chiaveLs(v, v.nome_std)?.e && "k:" + chiaveLs(v, v.nome_std).e, v.codice && "c:" + nz(v.codice)].filter(Boolean);
  for (const v of out) for (const k of chiavi(v)) if (!ix.has(k)) ix.set(k, v);
  let agg = 0, nuoviN = 0;
  for (const n of nuove) {
    const t = chiavi(n).map(k => ix.get(k)).find(Boolean);
    if (t) { const { id, ...resto } = n; Object.assign(t, resto); agg++; }
    else { out.push(n); for (const k of chiavi(n)) ix.set(k, n); nuoviN++; }
  }
  return { voci: out, agg, nuoviN };
}
async function confermaImport() {
  const imp = lsImp; if (!imp?.voci?.length) return;
  let voci = imp.voci, msg;
  if (imp.modo === "aggiorna" && (listino.voci || []).length) { const u = unisciVoci(listino.voci, imp.voci); voci = u.voci; msg = `Listino aggiornato: ${u.agg} prodotti aggiornati, ${u.nuoviN} nuovi`; }
  else msg = `Listino importato: ${voci.length} prodotti`;
  const cePrima = (listino.voci || []).length > 0;
  if (await salvaListino(voci, imp.origine, true)) { lsImp = null; toast(msg, cePrima ? { label: "Annulla", fn: ripristinaPrecedente } : null); render(); }
}
async function ripristinaPrecedente() {
  if (!listinoPrec?.voci) return toast("Non c'è una versione precedente del listino");
  const prec = listinoPrec;
  if (await salvaListino(prec.voci, prec.origine, true)) { toast("Ripristinato il listino precedente"); render(); }
}

const puoModificareLs = () => typeof Backend.puo !== "function" || Backend.puo("importare") !== false; // con i ruoli: solo responsabile e amministratore modificano il listino
function viewListino() {
  const voci = listino.voci || [], modifica = puoModificareLs();
  const out = [el("div", { class: "ls-h" }, el("h1", null, "Listino"),
    el("span", { class: "small muted" }, "I prezzi di cessione del cliente. Con il listino l'app calcola da sola il margine delle insegne su ogni prezzo rilevato e il posizionamento dei prodotti rispetto ai concorrenti sullo stesso scaffale."))];
  if (archiveState === "nodb") return [...out, el("div", { class: "note warn", text: "L'archivio non è disponibile: controlla di aver fatto l'accesso." })];
  if (lsImp) return [...out, pannelloImport()];
  const storico = archive.length ? vociDaStorico().length : 0;
  const bottoni = !modifica ? [voci.length ? el("button", { class: "ghost", onclick: () => save(`Listino ${todayISO()}.xlsx`, xlsxListino(voci)) }, "Scarica listino Excel") : null] : [
    el("button", { class: voci.length ? "soft" : "primary", onclick: scegliFileListino }, voci.length ? "Aggiorna da Excel…" : "Importa da Excel…"),
    storico ? el("button", { class: "soft", onclick: () => { lsImp = { origine: "costi già inseriti nelle rilevazioni", voci: vociDaStorico(), righe: null, modo: voci.length ? "aggiorna" : "sostituisci" }; render(); } }, `Crea dai costi già inseriti (${storico})`) : null,
    voci.length ? el("button", { class: "ghost", onclick: () => save(`Listino ${todayISO()}.xlsx`, xlsxListino(voci)) }, "Scarica listino Excel") : el("button", { class: "ghost", onclick: () => save("Modello listino.xlsx", xlsxListino([])) }, "Scarica il modello"),
  ];
  if (!voci.length) {
    out.push(el("section", { class: "panel" }, el("h2", null, "Nessun listino caricato"),
      el("p", { class: "small muted", style: "margin:0" }, "Importa il file Excel del cliente: l'app riconosce da sola le colonne (prodotto, EAN, peso, produttore, marchio, costo, costo net net, sconto, margine ipotetico, IVA) e ti fa controllare prima di salvare. Va bene anche il file Rilevazioni con le colonne dei costi."),
      el("div", { class: "row" }, ...bottoni)));
    return out;
  }
  const conEan = voci.filter(v => eanOf(v.ean)).length, collegati = voci.filter(v => v.nome_std || findStd(v.prodotto)).length;
  const agg = listino.aggiornato ? new Date(listino.aggiornato).toLocaleDateString("it-IT") : null;
  out.push(el("section", { class: "panel", "aria-label": "Listino attivo" },
    el("div", { class: "ls-sum" }, el("span", { class: "pill info" }, `${voci.length} prodotti`), el("span", { class: "pill " + (conEan ? "ok" : "neutral") }, `${conEan} con EAN`),
      el("span", { class: "pill " + (collegati === voci.length ? "ok" : "warn"), title: "Nome riconosciuto nell'anagrafica prodotti: serve per riconoscere il prodotto quando manca l'EAN" }, `${collegati} collegati all'anagrafica`),
      el("span", { class: "small muted" }, [agg ? "aggiornato il " + agg : null, listino.origine ? "da " + listino.origine : null].filter(Boolean).join(" · "))),
    el("div", { class: "row" }, ...bottoni.filter(Boolean),
      modifica && listinoPrec?.voci ? el("button", { class: "ghost", onclick: ripristinaPrecedente }, "Ripristina il precedente") : null,
      !modifica ? null : lsElimina ? el("span", { class: "row" }, el("span", { class: "small" }, "Togliere tutto il listino?"), el("button", { class: "danger", onclick: async () => { lsElimina = false; if (await salvaListino([], null, true)) { toast("Listino tolto", { label: "Annulla", fn: ripristinaPrecedente }); render(); } } }, "Sì, togli"), el("button", { onclick: () => { lsElimina = false; render(); } }, "No"))
        : el("button", { class: "ghost danger", onclick: () => { lsElimina = true; render(); } }, "Togli listino"))));

  const per = PERIODI.find(p => p[0] === lsPer) || PERIODI[2], rils = inPeriod(lsPer), pos = posizionamento(rils);
  const trovati = pos.prodotti.size;
  const tile = (n, l, c) => el("div", { class: "kpi" + (c ? " " + c : "") }, el("b", null, n), el("span", { class: "small muted" }, l));
  out.push(el("section", { class: "panel", "aria-labelledby": "lsp-h" },
    el("div", { class: "row" }, el("h2", { id: "lsp-h" }, "Margini e posizionamento"),
      el("label", { class: "row small", style: "gap:8px;margin-left:auto" }, "Periodo", el("select", { style: "width:auto", onchange: e => { lsPer = e.target.value; lsSet("lsPer", lsPer); render(); } }, ...PERIODI.map(([v, l]) => el("option", { value: v, selected: v === lsPer }, l))))),
    el("div", { class: "kpis" },
      tile(`${trovati}/${voci.length}`, "prodotti del listino trovati a scaffale"),
      tile(pos.marg == null ? "–" : pct(pos.marg), "margine medio delle insegne"),
      tile(idxTesto(pos.idx), "prezzo rispetto ai concorrenti", pos.idx == null ? null : pos.idx > 105 ? "bad" : pos.idx < 95 ? "ok" : null),
      tile(pos.sotto, "prezzi sotto il margine ipotetico", pos.sotto ? "warn" : "ok")),
    el("p", { class: "small muted", style: "margin:0" }, "Margine insegna = (prezzo a scaffale senza IVA − costo del listino) / prezzo senza IVA. Il confronto usa il €/kg degli stessi prodotti di altri produttori nella stessa rilevazione (promo escluse); per ogni prodotto conta l'ultima rilevazione in ogni insegna."),
    trovati ? el("div", { class: "row" }, el("button", { class: "soft", onclick: () => save(`Posizionamento listino ${todayISO()}.xlsx`, xlsxPosizionamento(pos, per[1])) }, "Scarica l'analisi in Excel")) : el("div", { class: "note" }, "Nessun prodotto del listino trovato nelle rilevazioni del periodo. Prova un periodo più lungo, o collega i nomi all'anagrafica e aggiungi gli EAN.")));
  if (pos.perCatena.length) {
    const conIdx = pos.perCatena.filter(x => x.indice != null);
    out.push(conIdx.length >= 2 ? chartBox("Prezzo dei prodotti del listino rispetto ai concorrenti, per insegna", "100 = stesso €/kg della media dei concorrenti sullo stesso scaffale. Sopra 100 i prodotti del cliente costano di più.", 46 + conIdx.length * 30,
      cv => indexChart(cv, conIdx.map(x => ({ catena: x.catena, indice: x.indice, n: x.n }))), null) : null);
    out.push(el("section", { class: "panel", "aria-labelledby": "lsc-h" }, el("h2", { id: "lsc-h" }, "Per insegna"),
      el("div", { class: "tbl" }, el("table", null,
        el("thead", null, el("tr", null, ...["Insegna", "Prodotti", "Margine medio", "Margine net net", "Rispetto ai concorrenti", "Sotto margine ipotetico"].map((h, i) => el("th", { class: i ? "num" : null }, h)))),
        el("tbody", null, ...pos.perCatena.map(x => el("tr", null, el("td", null, x.catena), el("td", { class: "num" }, String(x.prodotti)), el("td", { class: "num" }, x.margM == null ? "–" : pct(x.margM)),
          el("td", { class: "num" }, x.margNNM == null ? "–" : pct(x.margNNM)), el("td", { class: "num" }, el("span", { class: "pill " + idxClasse(x.indice) }, idxTesto(x.indice))), el("td", { class: "num" }, x.sotto ? el("span", { class: "pill warn" }, String(x.sotto)) : "0"))))))));
  }
  out.push(elencoListino(voci, pos));
  return out;
}

function elencoListino(voci, pos) {
  const words = nz(lsQ).split(" ").filter(Boolean);
  let lista = voci.filter(v => !words.length || words.every(w => nz([v.prodotto, v.nome_std, v.produttore, v.marchio, v.codice, v.ean].join(" ")).includes(w)));
  const g = v => pos.prodotti.get(v);
  const ord = {
    pos: (a, b) => (g(b)?.idx ?? -1) - (g(a)?.idx ?? -1),
    marg: (a, b) => (g(a)?.marg ?? 9) - (g(b)?.marg ?? 9),
    nome: () => 0,
  }[lsOrd];
  lista = lista.sort((a, b) => ord(a, b) || (a.nome_std || a.prodotto).localeCompare(b.nome_std || b.prodotto, "it"));
  const cerca = el("input", { id: "lsq", type: "search", value: lsQ, placeholder: "Cerca prodotto, produttore, codice o EAN…", "aria-label": "Cerca nel listino", autocomplete: "off",
    oninput: e => { lsQ = e.target.value; clearTimeout(elencoListino.t); elencoListino.t = setTimeout(() => { render(); const i = $("#lsq"); i?.focus(); i?.setSelectionRange(lsQ.length, lsQ.length); }, 250); } });
  const scan = el("button", { class: "soft", onclick: () => Codici.apriScanner({ titolo: "Cerca nel listino", aiuto: "Inquadra il codice a barre del prodotto",
    scheda: (k, riprendi, chiudi) => {
      const li = listinoPerEan(k);
      if (li) { lsQ = ""; lsAperto = li.id; chiudi(); render(); setTimeout(() => document.getElementById("ls-" + li.id)?.scrollIntoView({ block: "center" }), 60); return null; }
      return el("div", { class: "bc-card" }, el("div", { class: "bc-k" }, k), el("strong", null, "Questo codice non è nel listino"),
        el("span", { class: "small" }, Codici.info(k).desc || "Non è nemmeno nell'anagrafica"), el("div", { class: "row" }, el("button", { class: "cam-fine", onclick: riprendi }, "Continua")));
    } }) }, icona("codice", "btn-ic"), "Cerca con il codice");
  const max = lsTutti || words.length ? 300 : 40;
  return el("section", { class: "panel", "aria-labelledby": "lsl-h" },
    el("div", { class: "row" }, el("h2", { id: "lsl-h" }, "Prodotti del listino"),
      el("div", { style: "margin-left:auto" }, seg([["pos", "Più cari"], ["marg", "Margine più basso"], ["nome", "Nome"]], lsOrd, v => { lsOrd = v; render(); }, "Ordina"))),
    el("div", { class: "row" }, cerca, scan),
    el("datalist", { id: "ls-nomi" }, ...(nomi.voci || []).map(v => el("option", { value: v.nome }))),
    lista.length ? el("div", { class: "ls-list" }, ...lista.slice(0, max).map(v => rigaListino(v, g(v)))) : el("p", { class: "small muted", style: "margin:0" }, `Nessun prodotto per "${lsQ}".`),
    lista.length > max ? el("div", null, el("button", { class: "soft", onclick: () => { lsTutti = true; render(); } }, `Mostra tutti i ${lista.length} prodotti`)) : null);
}

function rigaListino(v, g) {
  const nome = v.nome_std || v.prodotto, aperto = lsAperto === v.id;
  const sub = [num(v.peso) ? (num(v.peso) === 1000 ? "al kg" : num(v.peso) + " g") : null, v.produttore, v.marchio && v.marchio !== v.produttore ? v.marchio : null, v.codice ? "cod. " + v.codice : null].filter(Boolean).join(" · ");
  const pills = g ? [el("span", { class: "pill neutral" }, `${g.ultime.length} ${g.ultime.length === 1 ? "insegna" : "insegne"}`),
    g.marg != null ? el("span", { class: "pill " + (g.sotto ? "warn" : "info"), title: "Margine medio delle insegne" }, "margine " + pct(g.marg)) : null,
    g.idx != null ? el("span", { class: "pill " + idxClasse(g.idx), title: "€/kg rispetto alla media dei concorrenti sullo stesso scaffale" }, idxTesto(g.idx)) : null]
    : [el("span", { class: "pill neutral" }, "mai trovato")];
  const d = el("details", { class: "ls-p", id: "ls-" + v.id, open: aperto, ontoggle: e => { if (e.target.open) lsAperto = v.id; else if (lsAperto === v.id) lsAperto = null; } },
    el("summary", null, el("span", { class: "it-main" }, el("span", { class: "t" }, nome), el("span", { class: "small muted" }, [sub, num(v.costo) != null ? "costo " + fmt(num(v.costo)) + " €" : "costo mancante"].filter(Boolean).join(" · "))),
      el("span", { class: "r" }, ...pills.filter(Boolean), el("span", { class: "chev", "aria-hidden": "true" }, "›"))));
  if (aperto) d.append(corpoListino(v, g));
  else d.addEventListener("toggle", () => { if (d.open && !d.querySelector(".ls-body")) d.append(corpoListino(v, g)); }, { once: true });
  return d;
}
function corpoListino(v, g) {
  const campo = (k, label, tipo) => {
    const val = v[k] == null ? "" : tipo === "pct" ? String(+(v[k] * 100).toFixed(2)).replace(".", ",") : tipo === "eur" ? num(v[k]).toFixed(2).replace(".", ",") : String(v[k]);
    return el("label", { class: "f" }, label, el("input", { value: val, inputmode: tipo === "eur" || tipo === "pct" || tipo === "g" ? "decimal" : tipo === "ean" ? "numeric" : null, autocomplete: "off", list: k === "nome_std" ? "ls-nomi" : null,
      onchange: e => {
        const s = e.target.value.trim();
        if (k === "nome_std") { const std = s && findStd(s); if (s && !std) { toast(`"${s}" non è nell'anagrafica prodotti`); e.target.value = v.nome_std || ""; return; } if (std) { v.nome_std = std; e.target.value = std; } else delete v.nome_std; }
        else if (k === "ean") { const c = s ? Codici.normalizza(s) || eanOf(s) : null; if (s && !c) { toast("EAN non valido"); return; } if (c) v.ean = c; else delete v.ean; }
        else if (tipo === "eur" || tipo === "g") { const n = tipo === "g" ? pesoDa(s) : numIt(s); if (n == null) delete v[k]; else v[k] = n; }
        else if (tipo === "pct") { const n = pctDa(s.includes("%") ? s : s ? s + "%" : ""); if (n == null) delete v[k]; else v[k] = n; }
        else { if (s) v[k] = s; else delete v[k]; }
        salvaVoceDopo();
      } }));
  };
  const sola = !puoModificareLs();
  const body = el("div", { class: "ls-body" + (sola ? " ls-ro" : "") },
    el("div", { class: "ls-ed" },
      campo("prodotto", "Nome nel listino"), campo("nome_std", "Nome in anagrafica"), campo("ean", "EAN", "ean"), campo("codice", "Codice"),
      campo("peso", "Peso (g)", "g"), campo("produttore", "Produttore"), campo("marchio", "Marchio"),
      campo("costo", "Costo €", "eur"), campo("costo_netnet", "Costo net net €", "eur"), campo("sconto_promo", "Sconto promo %", "pct"), campo("margine_ipotetico", "Margine ipotetico %", "pct"), campo("prezzo_consigliato", "Prezzo consigliato €", "eur")),
    !v.nome_std && !findStd(v.prodotto) && suggestName(v.prodotto) ? el("div", { class: "row small" }, el("span", { class: "muted" }, "Nell'anagrafica forse è"),
      el("button", { class: "pill info pbtn", onclick: () => { v.nome_std = suggestName(v.prodotto); salvaVoceDopo(); render(); } }, suggestName(v.prodotto) + " ✓")) : null);
  if (g?.obs.length) body.append(el("div", { class: "tbl" }, el("table", null,
    el("thead", null, el("tr", null, ...["Data", "Insegna", "Luogo", "Prezzo", "Promo", "€/kg", "Margine", "Concorrenti", "Più economico", "Rispetto ai concorrenti"].map((h, i) => el("th", { class: i >= 3 && i !== 8 ? "num" : null }, h)))),
    el("tbody", null, ...g.obs.slice(0, 60).map(o => el("tr", null,
      el("td", { class: "mono" }, el("button", { class: "linkbtn", style: "min-height:0", onclick: () => { openId = o.a.id; location.hash = "archivio"; } }, itDate(o.a.data))), el("td", null, o.a.catena), el("td", null, o.a.luogo),
      el("td", { class: "num" }, fmt(o.p)), el("td", { class: "num" }, fmt(o.promo)), el("td", { class: "num" }, fmt(o.kg)),
      el("td", { class: "num" }, o.marg == null ? "–" : el("span", { class: o.sotto ? "pill warn" : null, title: o.sotto ? "Sotto il margine ipotetico (" + pct(o.ipot) + ")" : null }, pct(o.marg))),
      el("td", { class: "num" }, o.n ? `${o.n} · media ${fmt(o.media)} €/kg` : "nessuno"),
      el("td", null, o.min ? `${prodLabel(o.min.r)} · ${fmt(o.min.kg)} €/kg` : "–"),
      el("td", { class: "num" }, el("span", { class: "pill " + idxClasse(o.idx) }, idxTesto(o.idx)))))))));
  else body.append(el("p", { class: "small muted", style: "margin:0" }, "Non ancora trovato nelle rilevazioni del periodo. Se è a scaffale, controlla che nome in anagrafica, peso e produttore coincidano con quelli delle rilevazioni, oppure aggiungi l'EAN."));
  if (sola) { body.querySelectorAll("input").forEach(i => i.disabled = true); body.querySelectorAll(".pbtn").forEach(b => b.remove()); return body; }
  body.append(el("div", { class: "row" }, el("button", { class: "ghost danger", onclick: () => { const i = listino.voci.indexOf(v); if (i < 0) return; listino.voci.splice(i, 1); salvaVoceDopo(); render();
    toast(`"${v.nome_std || v.prodotto}" tolto dal listino`, { label: "Annulla", fn: () => { listino.voci.splice(i, 0, v); salvaVoceDopo(); render(); } }); } }, "Togli dal listino")));
  return body;
}

function pannelloImport() {
  const imp = lsImp, voci = imp.voci || [];
  const intest = imp.aoa ? (imp.aoa[imp.riga] || []) : [];
  const colNome = j => `${XLSX.utils.encode_col(j)} · ${tidy(intest[j] ?? "") || "(senza titolo)"}`;
  const mappa = imp.aoa ? el("div", { style: "display:grid;gap:8px" }, el("h3", null, "Colonne riconosciute"),
    el("p", { class: "small muted", style: "margin:0" }, "Controlla che ogni dato prenda la colonna giusta del file."),
    el("div", { class: "ls-map" }, ...CAMPI_LS.map(([k, l]) => el("label", { class: "f" }, l, el("select", { onchange: e => { if (e.target.value === "") delete imp.map[k]; else imp.map[k] = +e.target.value; ricalcolaImp(); render(); } },
      el("option", { value: "", selected: imp.map[k] == null }, "— non presente —"), ...intest.map((_, j) => el("option", { value: j, selected: imp.map[k] === j }, colNome(j)))))))) : null;
  const conCosto = voci.filter(v => num(v.costo) != null || num(v.costo_netnet) != null).length, conEan = voci.filter(v => v.ean).length, coll = voci.filter(v => v.nome_std).length;
  const campiVis = [["prodotto", "Prodotto"], ["peso", "Peso"], ["produttore", "Produttore"], ["marchio", "Marchio"], ["ean", "EAN"], ["costo", "Costo"], ["costo_netnet", "Net net"], ["nome_std", "In anagrafica"]];
  const haPrec = (listino.voci || []).length;
  return el("section", { class: "panel", "aria-labelledby": "imp-h" },
    el("div", { style: "display:grid;gap:4px" }, el("h2", { id: "imp-h" }, "Importa listino"), el("span", { class: "small muted" }, "Da " + imp.origine)),
    mappa,
    el("div", { class: "ls-sum" }, el("span", { class: "pill info" }, `${voci.length} prodotti`), imp.righe != null && imp.righe > voci.length ? el("span", { class: "pill neutral" }, `${imp.righe - voci.length} righe doppie unite (tengo la più recente)`) : null,
      el("span", { class: "pill " + (conCosto === voci.length ? "ok" : "warn") }, `${conCosto} con costo`), el("span", { class: "pill " + (conEan ? "ok" : "neutral") }, `${conEan} con EAN`), el("span", { class: "pill " + (coll === voci.length ? "ok" : "warn") }, `${coll} collegati all'anagrafica`)),
    imp.aoa && imp.map.costo == null && imp.map.costo_netnet == null ? el("div", { class: "note warn" }, "Manca la colonna del costo: senza costo l'app non può calcolare i margini. Scegli la colonna giusta qui sopra.") : null,
    coll < voci.length ? el("p", { class: "small muted", style: "margin:0" }, "I prodotti non collegati all'anagrafica vengono riconosciuti solo con l'EAN. Dopo l'import puoi collegarli uno per uno, oppure aggiungere il nome del listino come eccezione nella pagina Prodotti.") : null,
    voci.length ? el("div", { class: "tbl" }, el("table", null, el("thead", null, el("tr", null, ...campiVis.map(([, l]) => el("th", null, l)))),
      el("tbody", null, ...voci.slice(0, 12).map(v => el("tr", null, ...campiVis.map(([k]) => el("td", { class: ["peso", "costo", "costo_netnet"].includes(k) ? "num" : null },
        v[k] == null ? "" : ["costo", "costo_netnet"].includes(k) ? fmt(num(v[k])) : String(v[k])))))))) : el("div", { class: "note warn" }, "Nessun prodotto letto: controlla le colonne."),
    voci.length > 12 ? el("span", { class: "small muted" }, `…e altri ${voci.length - 12}`) : null,
    haPrec ? el("div", { style: "display:grid;gap:6px" }, el("span", { class: "lbl" }, `Il listino attuale ha ${haPrec} prodotti`),
      seg([["aggiorna", "Aggiorna e aggiungi"], ["sostituisci", "Sostituisci tutto"]], imp.modo, m => { imp.modo = m; render(); }, "Come importare"),
      el("span", { class: "small muted" }, imp.modo === "aggiorna" ? "I prodotti già presenti (stesso EAN, codice o nome) prendono i nuovi valori, quelli nuovi si aggiungono, gli altri restano." : "Il listino attuale viene sostituito. Resta salvato come versione precedente e puoi ripristinarlo.")) : null,
    el("div", { class: "row end" }, el("button", { onclick: () => { lsImp = null; render(); } }, "Annulla"),
      el("button", { class: "primary", disabled: !voci.length, onclick: confermaImport }, `Importa ${voci.length} prodotti`)));
}
