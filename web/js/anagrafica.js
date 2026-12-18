"use strict";
/* ---------- anagrafica prodotti, negozi, codici EAN (archivio condiviso) ---------- */
let nomi = { voci: [] }, negozi = { voci: [] }, eanMap = {};
const nz = s => String(s ?? "").trim().replace(/\s+/g, " ").toLowerCase();
const tidy = s => String(s ?? "").trim().replace(/\s+/g, " ");
const tokKey = s => [...new Set(nz(s).match(/[a-z0-9%àèéìòù]+/g) || [])].sort().join(" ");
let aliasIdx = new Map(), tokIdx = new Map();
function buildNameIdx() {
  aliasIdx = new Map(); tokIdx = new Map();
  for (const v of nomi.voci || []) {
    aliasIdx.set(nz(v.nome), v.nome); if (!tokIdx.has(tokKey(v.nome))) tokIdx.set(tokKey(v.nome), v.nome);
    for (const a of v.alias || []) aliasIdx.set(nz(a), v.nome);
  }
}
const findStd = name => name ? (aliasIdx.get(nz(name)) || tokIdx.get(tokKey(name)) || null) : null;
const canon = name => findStd(name) || tidy(name);
const refKey = r => [nz(canon(r.prodotto)), num(r.peso) ?? "", nz(r.produttore), nz(r.marchio) === nz(r.produttore) ? "" : nz(r.marchio)].join("|");
const chainDisp = new Map();
const chainOf = c => { const k = nz(c); if (!chainDisp.has(k)) chainDisp.set(k, tidy(c)); return chainDisp.get(k); };
const storeKey = (c, l) => nz(c) + "|" + nz(l);
const eanOf = v => { const d = String(v ?? "").replace(/\D/g, ""); return d.length >= 8 && d.length <= 14 ? d : null; };

function suggestName(name) {
  const t = tokKey(name).split(" ").filter(Boolean); if (!t.length) return null;
  let best = null, bs = 0;
  for (const v of nomi.voci || []) {
    const u = new Set(tokKey(v.nome).split(" ")); let i = 0; for (const x of t) if (u.has(x)) i++;
    const s = i / (t.length + u.size - i); if (s > bs) { bs = s; best = v.nome; }
  }
  return bs >= 0.5 ? best : null;
}
function matchName(r) {
  const c = findStd(r.prodotto);
  if (c) { r.prodotto = c; if (r.match !== "ean") r.match = "nome"; delete r.forse; return; }
  r.match = "nuovo"; const s = r.prodotto && suggestName(r.prodotto); if (s) r.forse = s; else delete r.forse;
}
function matchRow(r) {
  const e = eanOf(r.ean), hit = e && (eanMap[e] || listinoPerEan(e));
  if (hit) { for (const k of ["prodotto", "peso", "produttore", "marchio"]) if (hit[k] != null && hit[k] !== "") r[k] = hit[k]; r.match = "ean"; delete r.forse; return; }
  if (r.match === "ean") delete r.match;
  matchName(r);
}
function matchPills(r, onApply) { return [...matchPills0(r, onApply), pillListino(r)].filter(Boolean); }
function matchPills0(r, onApply) {
  if (!r.match) return [];
  if (r.match === "ean") return [el("span", { class: "pill ok", text: "EAN riconosciuto" })];
  if (r.match === "nome") return [];
  if (r.forse) return [el("button", { class: "pill info pbtn", title: "Usa il nome standard e ricorda l'eccezione", onclick: () => { addAlias(r.forse, r.prodotto); r.prodotto = r.forse; r.match = "nome"; delete r.forse; onApply(); } }, "Forse: " + r.forse + " ✓")];
  return [el("span", { class: "pill warn", text: "Nome nuovo" })];
}
async function saveNomi() {
  await ready; nomi.voci.sort((a, b) => a.nome.localeCompare(b.nome, "it")); buildNameIdx();
  if (!caps.db) return;
  try { await caps.db.collection("config").doc("nomi").set(JSON.parse(JSON.stringify({ voci: nomi.voci, aggiornato: new Date().toISOString() }))); }
  catch { toast("Anagrafica non salvata, riprova"); }
}
function addAlias(std, alias) {
  const v = nomi.voci.find(x => x.nome === std); if (!v || !alias || nz(alias) === nz(std)) return;
  v.alias = [...new Set([...(v.alias || []), tidy(alias)])]; saveNomi(); toast(`Ricorderò "${tidy(alias)}" come ${std}`);
}
function ricordaPosizione(catena, luogo, pos) {
  const v = negozi.voci || (negozi.voci = []), k = storeKey(catena, luogo);
  let c = v.find(x => storeKey(x.catena, x.luogo) === k);
  if (c && c.lat != null) return;
  if (!c) v.push(c = { catena: tidy(catena), luogo: tidy(luogo) });
  c.lat = pos.lat; c.lon = pos.lon; saveNegozi();
}
async function saveNegozi() {
  await ready; if (!caps.db) return;
  try { await caps.db.collection("config").doc("negozi").set(JSON.parse(JSON.stringify({ voci: negozi.voci, aggiornato: new Date().toISOString() }))); }
  catch { toast("Calendario non salvato, riprova"); }
}
/* alla conferma di una rilevazione: nomi nuovi in anagrafica, EAN letti in archivio */
async function learnFrom(ril) {
  let changed = false;
  for (const r of ril.righe) {
    if (r.prodotto && !findStd(r.prodotto)) { nomi.voci.push({ nome: tidy(r.prodotto), alias: [], ...(num(r.iva) != null ? { iva: num(r.iva) } : {}) }); buildNameIdx(); changed = true; }
  }
  if (changed) await saveNomi();
  for (const r of ril.righe) {
    const e = eanOf(r.ean); if (!e || !caps.db) continue;
    const rec = { prodotto: canon(r.prodotto), peso: num(r.peso), produttore: r.produttore || null, marchio: r.marchio || null, aggiornato: new Date().toISOString() };
    const old = eanMap[e]; if (old && old.prodotto === rec.prodotto && old.peso === rec.peso && old.produttore === rec.produttore && old.marchio === rec.marchio) continue;
    try { await caps.db.collection("ean").doc(e).set(rec); } catch { toast("Codice EAN non aggiornato. Controlla l’anagrafica."); }
  }
}
async function subscribeConfig() {
  await ready; if (!caps.db) return;
  caps.db.collection("config").onSnapshot(snap => {
    for (const d of snap.docs) { if (d.id === "nomi") nomi = { voci: [], ...d.data() }; if (d.id === "negozi") negozi = { voci: [], ...d.data() }; if (d.id === "listino") { listino = { voci: [], ...d.data() }; diffCache.clear(); } if (d.id === "listino-precedente") listinoPrec = d.data(); }
    buildNameIdx(); renderSafe();
  }, () => {});
  caps.db.collection("ean").onSnapshot(snap => { eanMap = {}; for (const d of snap.docs) eanMap[d.id] = d.data(); }, () => {});
}
