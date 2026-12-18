"use strict";
/* ---------- helpers ---------- */
const $ = (s, r = document) => r.querySelector(s);
function el(tag, attrs, ...kids) {
  const n = document.createElement(tag);
  if (attrs) for (const [k, v] of Object.entries(attrs)) {
    if (v == null || v === false) continue;
    if (k === "class") n.className = v;
    else if (k.startsWith("on")) n.addEventListener(k.slice(2), v);
    else if (k === "text") n.textContent = v;
    else n.setAttribute(k, v === true ? "" : v);
  }
  for (const k of kids.flat()) if (k != null && k !== false) n.append(k.nodeType ? k : String(k));
  return n;
}
const num = v => { if (v == null || v === "") return null; const n = typeof v === "number" ? v : parseFloat(String(v).replace(/\s/g, "").replace(",", ".")); return isFinite(n) ? n : null; };
const fmt = (v, d = 2) => v == null ? "" : v.toLocaleString("it-IT", { minimumFractionDigits: d, maximumFractionDigits: d });
const todayISO = () => { const d = new Date(); return new Date(d - d.getTimezoneOffset() * 6e4).toISOString().slice(0, 10); };
const itDate = iso => iso ? iso.split("-").reverse().join("/") : "";
const daysBetween = (a, b) => Math.round((Date.parse(b) - Date.parse(a)) / 864e5);
const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
function toast(msg, action) {
  const t = $("#toast"); t.replaceChildren(el("span", null, msg));
  if (action) t.append(el("button", { class: "tbtn", onclick: () => { t.hidden = true; action.fn(); } }, action.label));
  t.hidden = false; clearTimeout(toast.h); toast.h = setTimeout(() => t.hidden = true, action ? 7000 : 3000);
}
function lsGet(k) { if (k.startsWith("ril-notifiche")) k = Backend.scope() + ":" + k; try { return JSON.parse(localStorage.getItem(k)); } catch { return null; } }
function lsSet(k, v) { if (k.startsWith("ril-notifiche")) k = Backend.scope() + ":" + k; try { localStorage.setItem(k, JSON.stringify(v)); } catch {} }

/* ---------- capabilities ---------- */
const caps = { sample: null, db: null, downloads: null, limits: null };
const ready = (async () => {
  if (!(await Backend.ready)) return;
  const [s, d, dl] = [Backend.use("sample"), Backend.use("db"), Backend.use("downloads")];
  caps.sample = s; caps.db = d; caps.downloads = dl;
  if (s) caps.limits = await s.limits().catch(() => null);
})();

/* ---------- state ---------- */
const FIELDS = ["prodotto","peso","produttore","marchio","prezzo","prezzo_promo","reparto","iva","scadenza","tipo_scadenza","prezzo_kg_cartellino","promo_testo","lotto","ean","codice","data_cartellino","note"];
let draft = newDraft(), saving = false, initialized = false;
let photos = [];            // {file, url, done}
let archive = [];           // rilevazioni da db
let archiveState = "loading";
let openId = null;          // rilevazione aperta in archivio
let busy = null;            // AbortController durante l'analisi

function newDraft() { return { id: null, data: todayISO(), catena: "", luogo: "", reparto: "LS", righe: [], osservazioni: [], foto: 0 }; }
function recovery(msg) {
  toast(msg, {label:"Scarica copia", fn: () => save("bozza.json", new Blob([JSON.stringify(draft)], {type:"application/json"}))});
}
function saveDraft() {
  if (!initialized) return;
  try { localStorage.setItem(Backend.scope() + ":draft", JSON.stringify(draft)); }
  catch { recovery("Bozza non salvata sul dispositivo. Tieni aperta la pagina."); }
}
