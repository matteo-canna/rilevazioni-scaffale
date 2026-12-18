/* Nuova interfaccia: Home (Rilevazione / Archivio) e pagina Rilevazione.
   Caricato prima dello script principale di index.html: qui ci sono solo funzioni,
   che usano lo stato (draft, archive, photos, negozi...) definito nello script principale. */
"use strict";

/* ---------- versione e orario in alto a destra ---------- */
const infoVersione = { version: null, data: null };
(async () => {
  try { Object.assign(infoVersione, await fetch("version.json", { cache: "no-store" }).then(r => r.json())); } catch {}
  try { if (window.__TAURI__) infoVersione.version = await __TAURI__.app.getVersion(); } catch {}
  window.Monitor?.imposta({ versione: infoVersione.version });
  const v = document.getElementById("ver"); if (!v || !infoVersione.version) return;
  let t = "Versione " + infoVersione.version;
  if (infoVersione.data) {
    const d = new Date(infoVersione.data);
    if (!isNaN(d)) t += ", pubblicata il " + d.toLocaleDateString("it-IT", { day: "2-digit", month: "2-digit", year: "numeric" }) + " alle " + d.toLocaleTimeString("it-IT", { hour: "2-digit", minute: "2-digit" });
  }
  v.textContent = "v" + infoVersione.version; v.title = t;
})();

/* ---------- Home ---------- */
const ICONA = {
  foto: '<svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><path d="M4 8h3l2-3h6l2 3h3v11H4z"/><circle cx="12" cy="13" r="3.5"/></svg>',
  galleria: '<svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="4" width="18" height="16" rx="2"/><circle cx="9" cy="10" r="2"/><path d="M21 16l-5-5-9 9"/></svg>',
  codice: '<svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><path d="M4 6v12M7 6v12M10 6v9M13 6v12M16 6v9M19 6v12M3 4h3M18 4h3M3 20h3M18 20h3"/></svg>',
  archivio: '<svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="4" width="18" height="4" rx="1"/><path d="M5 8v11h14V8M10 12h4"/></svg>',
};
function icona(k, cls) { const s = el("span", { class: cls || "hb-ic", "aria-hidden": "true" }); s.innerHTML = ICONA[k]; if (cls) s.firstChild.style.cssText = "width:100%;height:100%;display:block"; return s; }

function viewHome() {
  const inCorso = draft.righe.length || photos.length;
  const subRil = inCorso
    ? `In corso: ${[draft.catena, draft.luogo].filter(Boolean).join(" · ") || "punto vendita da indicare"}${draft.righe.length ? ` · ${draft.righe.length} referenze` : ` · ${photos.length} foto`}`
    : "Riconosco il punto vendita e confronto con l'ultima visita";
  const n = archive.length;
  const subArc = archiveState === "loading" ? "Carico l'archivio…" : n ? `${n} ${n === 1 ? "rilevazione salvata" : "rilevazioni salvate"}` : "Nessuna rilevazione salvata";
  return [
    el("h1", { class: "vh" }, "Rilevazioni Scaffale"),
    Backend.clienti().length > 1 && Backend.cliente() ? el("p", { class: "small muted", style: "margin:0 0 8px" }, "Cliente: ", el("strong", null, Backend.cliente().nome)) : null,
    el("div", { class: "home" },
      Backend.puo("salvare") ? el("a", { class: "hbtn primary", href: "#rileva" }, icona("foto"), el("span", { class: "hb-t" }, "Rilevazione"), el("span", { class: "hb-s" }, subRil)) : null,
      el("a", { class: "hbtn" + (Backend.puo("salvare") ? "" : " primary"), href: "#archivio" }, icona("archivio"), el("span", { class: "hb-t" }, "Archivio"), el("span", { class: "hb-s" }, subArc)))
  ];
}

/* sottomenu della pagina Archivio */
function navArchivio(v) {
  const voci = [["archivio", "Rilevazioni"], ["analisi", "Analisi"], ["negozi", "Punti vendita"], ["impostazioni", "Prodotti"], ["listino", "Listino"]];
  const nd = archive.length ? dueList().length : 0;
  return el("nav", { class: "arcnav", "aria-label": "Sezioni dell'archivio" }, ...voci.map(([k, t]) => el("a", { href: "#" + k, "aria-current": k === v ? "page" : null }, t,
    k === "negozi" && nd ? el("b", { class: "badge", "aria-label": nd + " da rilevare" }, nd) : null)));
}

/* ---------- riconoscimento automatico del punto vendita ---------- */
const geo = { stato: "idle", info: null, provato: false };
function distM(a, b) {
  const R = 6371e3, r = x => x * Math.PI / 180;
  const dLat = r(b.lat - a.lat), dLon = r(b.lon - a.lon);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(r(a.lat)) * Math.cos(r(b.lat)) * Math.sin(dLon / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
}
function posizione() {
  return new Promise((ok, ko) => {
    if (!navigator.geolocation) return ko(Object.assign(new Error("nogeo"), { code: "nogeo" }));
    navigator.geolocation.getCurrentPosition(p => ok({ lat: p.coords.latitude, lon: p.coords.longitude, acc: p.coords.accuracy }),
      e => ko(Object.assign(new Error("geo"), { code: e.code === 1 ? "negato" : "nogeo" })), { enableHighAccuracy: true, timeout: 15000, maximumAge: 60000 });
  });
}
async function conTimeout(p, ms) { let t; try { return await Promise.race([p, new Promise((_, ko) => t = setTimeout(() => ko(new Error("timeout")), ms))]); } finally { clearTimeout(t); } }
async function negoziVicini(pos) {
  const q = `[out:json][timeout:10];nwr(around:300,${pos.lat},${pos.lon})[shop~"^(supermarket|convenience|wholesale|department_store|deli|cheese)$"];out center tags;`;
  const r = await conTimeout(fetch("https://overpass-api.de/api/interpreter", { method: "POST", body: new URLSearchParams({ data: q }) }), 12000);
  if (!r.ok) throw new Error("overpass " + r.status);
  const j = await r.json();
  return (j.elements || []).map(e => {
    const c = e.center || e, t = e.tags || {};
    return { nome: t.brand || t.name || "", insegna: t.name || "", via: [t["addr:street"], t["addr:housenumber"]].filter(Boolean).join(" "), citta: t["addr:city"] || "", lat: c.lat, lon: c.lon, dist: distM(pos, { lat: c.lat, lon: c.lon }) };
  }).filter(x => x.nome && x.lat != null).sort((a, b) => a.dist - b.dist);
}
async function indirizzo(pos) {
  const u = `https://nominatim.openstreetmap.org/reverse?format=jsonv2&zoom=18&addressdetails=1&accept-language=it&lat=${pos.lat}&lon=${pos.lon}`;
  const r = await conTimeout(fetch(u), 10000); if (!r.ok) throw new Error("nominatim " + r.status);
  const a = (await r.json()).address || {};
  return { citta: a.city || a.town || a.village || a.municipality || a.hamlet || "", via: [a.road, a.house_number].filter(Boolean).join(" ") };
}
/* riporta il nome trovato sulla mappa ai nomi già usati in archivio (es. "Carrefour Market" -> "Carrefour", "Coop" -> "Coop Nord Ovest") */
function catenaDaMappa(nome) {
  const n = nz(nome); if (!n) return "";
  const conta = new Map(); for (const a of archive) { const k = nz(a.catena); if (k) conta.set(k, (conta.get(k) || 0) + 1); }
  const primo = n.split(" ")[0];
  let best = null, bs = 0;
  for (const [k, c] of conta) {
    const ok = n === k || n.startsWith(k + " ") || k.startsWith(n + " ") || (primo.length >= 3 && k.split(" ")[0] === primo);
    if (!ok) continue;
    const s = (n === k ? 1e6 : 0) + (n.startsWith(k) ? 1e3 * k.length : 0) + c;
    if (s > bs) { bs = s; best = k; }
  }
  return best ? chainOf(archive.find(a => nz(a.catena) === best).catena) : tidy(nome).replace(/\b\w/g, m => m.toUpperCase());
}
/* sceglie tra i luoghi già usati per quella catena (es. "Rivoli Corso Francia") */
function luogoDaMappa(catena, citta, via) {
  const c = nz(citta); if (!c) return "";
  const usati = [...new Set(archive.filter(a => nz(a.catena) === nz(catena)).map(a => tidy(a.luogo)))];
  const conCitta = usati.filter(l => nz(l) === c || nz(l).startsWith(c + " "));
  const v = nz(via);
  const conVia = conCitta.find(l => { const extra = nz(l).slice(c.length).trim(); return extra && v && (v.includes(extra) || extra.split(" ").filter(w => w.length > 3).some(w => v.includes(w))); });
  return conVia || conCitta.find(l => nz(l) === c) || tidy(citta);
}
async function riconosciLuogo(forza) {
  if (geo.stato === "cerco") return;
  if (!forza && (draft.catena || draft.luogo)) return;
  geo.stato = "cerco"; geo.provato = true; geo.info = null; rendiLuogo();
  try {
    const pos = await posizione();
    draft.geo = { lat: +pos.lat.toFixed(6), lon: +pos.lon.toFixed(6), acc: Math.round(pos.acc) };
    // 1. punto vendita già noto (coordinate salvate nelle visite precedenti)
    let noto = null;
    for (const s of negozi.voci || []) if (s.lat != null && s.lon != null) { const d = distM(pos, s); if (d < 250 && (!noto || d < noto.d)) noto = { s, d }; }
    if (noto) {
      draft.catena = noto.s.catena; draft.luogo = noto.s.luogo;
      geo.info = { fonte: "noto", dist: noto.d };
    } else {
      // 2. supermercato più vicino sulla mappa + città dall'indirizzo
      const [vicini, ind] = await Promise.all([negoziVicini(pos).catch(() => []), indirizzo(pos).catch(() => null)]);
      const n = vicini[0];
      if (n && n.dist <= 200) {
        draft.catena = catenaDaMappa(n.nome);
        draft.luogo = luogoDaMappa(draft.catena, n.citta || ind?.citta, n.via || ind?.via);
        geo.info = { fonte: "mappa", dist: n.dist, nome: n.insegna, via: n.via || ind?.via, altri: vicini.slice(1, 4).filter(x => x.dist <= 300) };
      } else if (ind?.citta) {
        draft.luogo = draft.luogo || ind.citta;
        geo.info = { fonte: "citta", via: ind.via, altri: vicini.slice(0, 4) };
      } else throw Object.assign(new Error("nessuno"), { code: "nessuno" });
    }
    geo.stato = "ok"; saveDraft();
  } catch (e) {
    geo.stato = "errore"; geo.info = { code: e?.code || "rete" };
    if (geo.info.code !== "negato" && geo.info.code !== "nogeo") geo.info.code = draft.geo ? "rete" : geo.info.code;
    luogoAperto = true;
  }
  render();
}
let luogoAperto = false;
function rendiLuogo() { const b = $("#luogo-box"); if (b) b.replaceWith(boxLuogo()); }
function scegliNegozio(n) {
  draft.catena = catenaDaMappa(n.nome); draft.luogo = luogoDaMappa(draft.catena, n.citta || draft.luogo, n.via);
  geo.info = { ...geo.info, fonte: "mappa", dist: n.dist, nome: n.insegna, via: n.via, altri: (geo.info?.altri || []).filter(x => x !== n) };
  saveDraft(); render();
}
function boxLuogo() {
  const nome = [draft.catena, draft.luogo].filter(Boolean).join(" · ");
  const i = geo.info || {};
  let stato;
  if (geo.stato === "cerco") stato = el("div", { class: "geo-s", role: "status" }, el("span", { class: "spin", "aria-hidden": "true" }), "Cerco il punto vendita in cui ti trovi…");
  else if (geo.stato === "errore") stato = el("div", { class: "note warn small" }, {
    negato: "La posizione non è autorizzata: consenti l'accesso alla posizione per questa app, oppure inserisci il punto vendita.",
    nogeo: "Posizione non disponibile su questo dispositivo: inserisci il punto vendita.",
    nessuno: "Non trovo supermercati vicino a te: inserisci il punto vendita.",
    rete: "Non riesco a consultare la mappa (serve la connessione): inserisci il punto vendita.",
  }[i.code] || "Posizione non disponibile: inserisci il punto vendita.");
  else if (geo.stato === "ok" && i.fonte) stato = el("div", { class: "small muted" },
    i.fonte === "noto" ? `Riconosciuto dalla posizione: punto vendita già visitato (a ${Math.round(i.dist)} m).`
      : i.fonte === "mappa" ? `Trovato sulla mappa${i.nome ? ": " + i.nome : ""}${i.via ? ", " + i.via : ""} (a ${Math.round(i.dist)} m).`
      : `Nessun supermercato sulla mappa qui vicino. Città: ${draft.luogo}${i.via ? ", " + i.via : ""}. Indica l'insegna.`);
  const altri = geo.stato === "ok" && i.altri?.length ? el("div", { class: "row small" }, el("span", { class: "muted" }, "Non è questo?"),
    ...i.altri.map(n => el("button", { class: "pill info pbtn", onclick: () => scegliNegozio(n) }, `${n.insegna || n.nome} · ${Math.round(n.dist)} m`))) : null;
  const campi = luogoAperto ? el("div", { class: "luogo-ed" }, headerFields(draft, () => saveDraft(), missing),
    el("div", { class: "row end" }, el("button", { class: "primary", onclick: () => { luogoAperto = false; geo.info = geo.info?.fonte ? { ...geo.info, fonte: "manuale" } : geo.info; saveDraft(); render(); } }, "Fatto"))) : null;
  return el("section", { id: "luogo-box", class: "panel luogo", "aria-labelledby": "luogo-h" },
    el("div", { class: "lb-top" },
      el("div", { style: "display:grid;gap:2px;min-width:0" }, el("span", { id: "luogo-h", class: "lbl" }, "Punto vendita"),
        el("strong", { class: "lb-nome" }, nome || (geo.stato === "cerco" ? "…" : "Da indicare")),
        el("span", { class: "small muted" }, itDate(draft.data) + (draft.data === todayISO() ? " · oggi" : ""))),
      el("div", { class: "row", style: "margin-left:auto" },
        !luogoAperto ? el("button", { class: "soft", onclick: () => { luogoAperto = true; render(); setTimeout(() => $("#h-catena")?.focus(), 0); } }, "Modifica") : null,
        el("button", { class: "ghost", disabled: geo.stato === "cerco", title: "Rileva di nuovo la posizione", onclick: () => riconosciLuogo(true) }, "Rileva posizione"))),
    stato, altri, campi);
}

/* ---------- storico del punto vendita ---------- */
function visiteQui() {
  if (!draft.catena || !draft.luogo) return [];
  const k = storeKey(draft.catena, draft.luogo);
  return archive.filter(a => a.id !== draft.id && storeKey(a.catena, a.luogo) === k).sort((a, b) => (b.data || "").localeCompare(a.data || ""));
}
const contaRep = rows => { const c = { LS: 0, BT: 0, TA: 0, "TA/BT": 0 }; for (const r of rows || []) c[repNorm(r.reparto)]++; return c; };
const repTesto = c => Object.entries(c).filter(([, n]) => n).map(([k, n]) => `${n} ${repCorto(k)}`).join(" · ");
function boxStorico(visite) {
  const box = el("section", { class: "panel storico", "aria-labelledby": "st-h" }, el("span", { id: "st-h", class: "lbl" }, "Rilevazioni precedenti qui"));
  if (!draft.catena || !draft.luogo) { box.append(el("p", { class: "small muted", style: "margin:0" }, "Appena il punto vendita è indicato, qui vedi le visite precedenti.")); return box; }
  if (archiveState === "loading") { box.append(el("p", { class: "small muted", style: "margin:0" }, "Carico l'archivio…")); return box; }
  if (!visite.length) { box.append(el("p", { class: "small", style: "margin:0" }, "Nessuna rilevazione precedente: è la prima visita in questo punto vendita.")); return box; }
  const ult = visite[0], gg = daysBetween(ult.data, todayISO());
  const d = diffVisit(ult);
  box.append(...[
    el("div", { class: "st-kpi" },
      el("div", null, el("b", null, visite.length), el("span", { class: "small muted" }, visite.length === 1 ? " visita" : " visite")),
      el("div", null, el("b", null, gg === 0 ? "oggi" : gg + " gg"), el("span", { class: "small muted" }, gg === 0 ? "" : " dall'ultima")),
      visite.length > 1 ? el("div", null, el("b", null, itDate(visite[visite.length - 1].data)), el("span", { class: "small muted" }, " la prima")) : null),
    d ? el("div", { class: "small" }, `All'ultima visita rispetto alla precedente: `,
      el("span", { class: "pill bad" }, "▲ " + d.su.length), " ", el("span", { class: "pill ok" }, "▼ " + d.giu.length), " ", el("span", { class: "pill info" }, d.promoNuove.length + " nuove promo")) : null,
    el("ul", { class: "st-list" }, ...visite.slice(0, 5).map(v => { const s = summary(v), rp = contaRep(v.righe); return el("li", null,
      el("button", { class: "linkbtn", onclick: () => { openId = v.id; location.hash = "archivio"; } }, itDate(v.data)),
      el("span", { class: "small muted" }, ` · ${s.righe} referenze${rp.LS !== v.righe?.length ? ` (${repTesto(rp)})` : ""}${s.promo ? ` · ${s.promo} promo` : ""}`)); }),
      visite.length > 5 ? el("li", { class: "small muted" }, `…e altre ${visite.length - 5}`) : null)].filter(Boolean));
  return box;
}

/* ---------- recap ultima rilevazione ---------- */
function boxUltima(ult, compatto) {
  if (!ult) return null;
  if (compatto) {
    const s = summary(ult);
    return el("details", { class: "panel ult-c" },
      el("summary", null, el("span", { class: "t" }, `Ultima rilevazione qui · ${itDate(ult.data)}`),
        el("span", { class: "small muted" }, [`${s.righe} referenze`, s.promo ? `${s.promo} promo` : null, s.scaduti ? `${s.scaduti} scaduti` : null].filter(Boolean).join(" · "))),
      ...[...boxUltima(ult, false).childNodes].slice(1),
      el("div", null, el("button", { class: "ghost", onclick: () => { openId = ult.id; location.hash = "archivio"; } }, "Apri nell'archivio")));
  }
  const s = summary(ult), rp = contaRep(ult.righe);
  const righe = [...(ult.righe || [])].sort((a, b) => (a.reparto || "").localeCompare(b.reparto || "") || canon(a.prodotto).localeCompare(canon(b.prodotto), "it"));
  const k = (n, l, c) => el("div", { class: "kpi" + (c ? " " + c : "") }, el("b", null, n), el("span", { class: "small muted" }, l));
  return el("section", { class: "panel", "aria-labelledby": "ult-h" },
    el("div", { class: "row" }, el("h2", { id: "ult-h" }, `Ultima rilevazione qui · ${itDate(ult.data)}`),
      el("button", { class: "ghost", style: "margin-left:auto", onclick: () => { openId = ult.id; location.hash = "archivio"; } }, "Apri nell'archivio")),
    el("div", { class: "kpis" }, k(s.righe, `referenze (${repTesto(rp)})`), k(s.promo, "in promo"), k(s.scaduti, "scaduti a scaffale", s.scaduti ? "bad" : null), k(ult.foto || "–", "foto")),
    ult.osservazioni?.length ? el("ul", { class: "obs small" }, ...ult.osservazioni.slice(0, 5).map(o => el("li", null, o))) : null,
    el("details", { class: "tview" }, el("summary", null, `Vedi le ${righe.length} referenze`),
      el("div", { class: "tbl" }, el("table", null,
        el("thead", null, el("tr", null, el("th", null, "Reparto"), el("th", null, "Prodotto"), el("th", null, "Produttore / marchio"), el("th", { class: "num" }, "Prezzo"), el("th", { class: "num" }, "Promo"))),
        el("tbody", null, ...righe.map(r => el("tr", null, el("td", null, repLabel(r.reparto)), el("td", null, [canon(r.prodotto), r.peso ? r.peso + " g" : null].filter(Boolean).join(" · ")),
          el("td", null, [r.produttore, r.marchio && r.marchio !== r.produttore ? r.marchio : null].filter(Boolean).join(" · ")),
          el("td", { class: "num" }, fmt(num(r.prezzo))), el("td", { class: "num" }, fmt(num(r.prezzo_promo))))))))));
}

/* ---------- confronto ultima rilevazione / rilevazione attuale ---------- */
const prezzoS = v => v == null ? "–" : fmt(v) + " €";
function confronto(ult) {
  const prev = new Map(); for (const r of ult.righe || []) { const k = refKey(r); if (!prev.has(k)) prev.set(k, r); }
  const visti = new Set(), out = [];
  for (const r of draft.righe) {
    const k = refKey(r), o = prev.get(k);
    if (!o) { out.push({ r, tipo: "nuovo", diff: {} }); continue; }
    visti.add(k);
    const p0 = num(o.prezzo), p1 = num(r.prezzo), q0 = num(o.prezzo_promo), q1 = num(r.prezzo_promo);
    const diff = {
      prezzo: p0 != null && p1 != null && Math.abs(p1 - p0) >= 0.005,
      promo: (q0 == null) !== (q1 == null) || (q0 != null && q1 != null && Math.abs(q1 - q0) >= 0.005),
      reparto: !repStesso(o.reparto, r.reparto),
    };
    const tipo = diff.prezzo ? (p1 > p0 ? "su" : "giu") : diff.promo ? "promo" : diff.reparto ? "altro" : "uguale";
    out.push({ r, o, tipo, diff, d: diff.prezzo ? (p1 - p0) / p0 : null });
  }
  const mancanti = [...prev].filter(([k]) => !visti.has(k)).map(([, o]) => o);
  const ord = { su: 0, giu: 1, promo: 2, altro: 3, nuovo: 4, uguale: 5 };
  out.sort((a, b) => ord[a.tipo] - ord[b.tipo] || (Math.abs(b.d || 0) - Math.abs(a.d || 0)) || canon(a.r.prodotto).localeCompare(canon(b.r.prodotto), "it"));
  return { righe: out, mancanti };
}
function boxConfronto(ult) {
  if (!ult) return null;
  const box = el("section", { class: "panel", "aria-labelledby": "cf-h" },
    el("div", { style: "display:grid;gap:4px" }, el("h2", { id: "cf-h" }, "Confronto con l'ultima rilevazione"),
      el("span", { class: "small muted" }, `${itDate(ult.data)} → oggi. In evidenza i dati che sono cambiati.`)));
  if (!draft.righe.length) { box.append(el("p", { class: "small muted", style: "margin:0" }, "Analizza le foto: qui compaiono i prezzi di oggi accanto a quelli dell'ultima volta.")); return box; }
  const c = confronto(ult), n = t => c.righe.filter(x => x.tipo === t).length;
  box.append(el("div", { class: "kc" },
    el("span", { class: "pill bad" }, `▲ ${n("su")} aumentati`), el("span", { class: "pill ok" }, `▼ ${n("giu")} diminuiti`),
    el("span", { class: "pill info" }, `${n("promo")} promo cambiate`), el("span", { class: "pill info" }, `+ ${n("nuovo")} nuovi`),
    el("span", { class: "pill neutral" }, `${n("uguale")} uguali`), c.mancanti.length ? el("span", { class: "pill warn" }, `${c.mancanti.length} non ancora trovati`) : null));
  const cella = (v, cls) => el("span", { class: "cf-v" + (cls ? " " + cls : "") }, v);
  const riga = x => {
    const { r, o, diff } = x;
    const tag = { su: ["bad", "▲ " + pctS(x.d)], giu: ["ok", "▼ " + pctS(x.d)], promo: ["info", "Promo cambiata"], altro: ["warn", "Reparto cambiato"], nuovo: ["info", "Nuovo"], uguale: ["neutral", "Uguale"] }[x.tipo];
    const pv = o ? [cella(prezzoS(num(o.prezzo)), diff.prezzo ? "chg" : ""), num(o.prezzo_promo) != null || diff.promo ? cella("promo " + prezzoS(num(o.prezzo_promo)), diff.promo ? "chg" : "") : null] : [cella("–", "muted")];
    const pn = [cella(prezzoS(num(r.prezzo)), diff.prezzo ? "chg " + x.tipo : x.tipo === "nuovo" ? "chg nuovo" : ""), num(r.prezzo_promo) != null || diff.promo ? cella("promo " + prezzoS(num(r.prezzo_promo)) + (r.promo_testo ? " · " + r.promo_testo : ""), diff.promo ? "chg promo" : "") : null];
    return el("div", { class: "cf-r t-" + x.tipo, role: "row" },
      el("div", { class: "cf-p", role: "cell" }, el("span", { class: "t" }, prodLabel(r) || "Senza nome"), el("span", { class: "small muted" }, repLabel(r.reparto) + (diff.reparto ? ` (prima ${repLabel(o.reparto).toLowerCase()})` : ""))),
      el("div", { class: "cf-c", role: "cell" }, el("span", { class: "cf-l" }, itDate(ult.data)), ...pv),
      el("div", { class: "cf-c", role: "cell" }, el("span", { class: "cf-l" }, "Oggi"), ...pn),
      el("div", { class: "cf-d", role: "cell" }, el("span", { class: "pill " + tag[0] }, tag[1])));
  };
  box.append(el("div", { class: "cf", role: "table", "aria-label": "Confronto prezzi" },
    el("div", { class: "cf-h", role: "row" }, el("span", { role: "columnheader" }, "Prodotto"), el("span", { role: "columnheader" }, itDate(ult.data)), el("span", { role: "columnheader" }, "Oggi"), el("span", { role: "columnheader" }, "Differenza")),
    ...c.righe.map(riga)));
  if (c.mancanti.length) box.append(el("details", { class: "tview" }, el("summary", null, `${c.mancanti.length} prodotti dell'ultima volta non ancora trovati oggi`),
    el("ul", { class: "obs small" }, ...c.mancanti.map(o => el("li", null, `${prodLabel(o)} · ${prezzoS(num(o.prezzo))}`)))));
  return box;
}

/* ---------- pagina Rilevazione ---------- */
/* reparti: LS libero servizio, BT banco taglio, TA take away. "TA/BT" e' il valore unico usato nelle rilevazioni storiche. */
const REPARTI = [["LS", "Libero servizio", "frigo con confezioni"], ["BT", "Banco taglio", "tagliato e servito al banco"], ["TA", "Take away", "confezioni pronte da banco"]];
function repNorm(v) { const s = String(v || "LS").toUpperCase().replace(/\s/g, ""); return s === "BT" || s === "TA" || s === "LS" ? s : /TA|BT/.test(s) ? "TA/BT" : "LS"; }
function repValido(v) { const n = repNorm(v); return n === "TA/BT" ? "BT" : n; }
function repLabel(v) { const n = repNorm(v); return n === "TA/BT" ? "Banco taglio / take away" : REPARTI.find(x => x[0] === n)[1]; }
function repCorto(v) { const n = repNorm(v); return n === "TA/BT" ? "BT/TA" : n; }
function repStesso(a, b) { const x = repNorm(a), y = repNorm(b); return x === y || (x === "TA/BT" && y !== "LS") || (y === "TA/BT" && x !== "LS"); }
function viewRileva() {
  if (!Backend.puo("salvare")) return [el("h1", null, "Rilevazione"), el("p", { class: "muted" }, "Il tuo ruolo è di sola lettura: puoi consultare ed esportare l'archivio, ma non fare nuove rilevazioni."), el("a", { href: "#archivio" }, "Vai all'archivio")];
  if (!geo.provato && !draft.catena && !draft.luogo && !draft.righe.length) setTimeout(() => riconosciLuogo(false), 0);
  const visite = visiteQui(), ult = visite[0] || null;
  const fileIn = el("input", { type: "file", accept: "image/*", multiple: true, hidden: true, onchange: e => { addFiles(e.target.files); e.target.value = ""; } });
  const camIn = el("input", { type: "file", accept: "image/*", capture: "environment", hidden: true, onchange: e => { addFiles(e.target.files); e.target.value = ""; } });
  const pending = photos.filter(p => !p.done).length;
  const rep = repValido(draft.reparto);
  const repBtn = (v, t, s) => el("button", { class: "rep", "aria-pressed": String(rep === v), disabled: !!busy, onclick: () => { draft.reparto = v; saveDraft(); render(); } }, el("span", { class: "t" }, t), el("span", { class: "small" }, s));
  const status = el("div", { id: "status", class: "statusbox", "aria-live": "polite" }); paintStatus(status);
  const started = draft.righe.length || photos.length;

  const foto = el("section", { class: "panel", "aria-label": "Reparto e foto" },
    el("div", { class: "reps", role: "group", "aria-label": "Reparto delle prossime foto" }, ...REPARTI.map(([v, t, s]) => repBtn(v, t, s))),
    el("div", { class: "row fotobtn" },
      el("button", { class: "primary big", disabled: !!busy, onclick: () => navigator.mediaDevices?.getUserMedia && !camKO ? apriFotocamera(() => camIn.click()) : camIn.click() }, icona("foto", "btn-ic"), "Scatta foto"),
      el("button", { class: "soft big", disabled: !!busy, onclick: () => fileIn.click() }, icona("galleria", "btn-ic"), "Scegli foto"),
      el("button", { class: "soft big", disabled: !!busy, onclick: () => Codici.scansionaReferenze() }, icona("codice", "btn-ic"), "Codice a barre")),
    fileIn, camIn,
    el("p", { class: "small muted", style: "margin:0" }, `Le foto che aggiungi ora vanno nel reparto ${repLabel(rep)}. Fotografa il cartellino da vicino e subito dopo il retro della stessa confezione. I codici a barre inquadrati si leggono da soli; con "Codice a barre" scansioni il prodotto e scrivi solo il prezzo.`),
    photos.length ? el("div", { class: "small", text: pending ? `${photos.length} foto · ${pending} da analizzare` : `${photos.length} foto analizzate` }) : null,
    photos.length ? el("div", { class: "thumbs" }, ...photos.map((p, i) => el("figure", { class: p.done ? "done" : null },
      el("img", { src: p.url, alt: "Foto " + (i + 1) + (p.done ? ", analizzata" : "") }),
      el("figcaption", { class: "rp" }, repCorto(p.reparto)),
      p.codici?.length ? el("span", { class: "bc-tag", title: "Codici a barre letti: " + p.codici.join(", ") }, "▮▮ " + (p.codici.length === 1 ? "EAN" : p.codici.length + " EAN")) : null,
      !busy && el("button", { class: "x", "aria-label": "Togli foto " + (i + 1), onclick: () => { URL.revokeObjectURL(p.url); photos.splice(i, 1); render(); } }, "✕")))) : null,
    status);

  const refs = draft.righe.length ? el("section", { class: "panel", "aria-labelledby": "ref-h" },
    el("div", { style: "display:grid;gap:4px" }, el("h2", { id: "ref-h" }, `Referenze di oggi (${draft.righe.length})`), el("span", { class: "small muted" }, "Correggi direttamente i campi. Quelli in giallo sono stati letti con dubbio.")),
    rowsEditor(draft, full => { saveDraft(); if (full) render(); }),
    el("div", { class: "row" }, el("button", { class: "ghost", onclick: () => { draft.righe.push({ id: "m" + uid(), prodotto: "", reparto: draft.reparto, iva: 0.04, incerti: [] }); saveDraft(); render(); } }, "+ Aggiungi referenza a mano")),
    draft.osservazioni.length ? el("div", { style: "display:grid;gap:6px" }, el("h3", null, "Osservazioni"), el("ul", { class: "obs" }, ...draft.osservazioni.map((o, i) => el("li", null, el("span", null, o), el("button", { class: "icon danger", "aria-label": "Togli osservazione", onclick: () => { draft.osservazioni.splice(i, 1); saveDraft(); render(); } }, "✕"))))) : null) : null;

  const action = busy ? [el("button", { class: "primary", disabled: true }, "Analisi in corso…"), el("button", { onclick: () => busy?.abort() }, "Interrompi")]
    : pending ? [el("button", { class: "primary", onclick: apriScelta }, `Scegli e analizza ${pending} foto`)]
    : draft.righe.length ? [el("button", { class: "primary", onclick: saveRil }, `Salva rilevazione · ${draft.righe.length} referenze`)]
    : null;

  return [
    el("div", { class: "row" }, el("h1", null, draft.id ? "Modifica rilevazione" : "Rilevazione"),
      started && !busy ? (confirmReset
        ? el("span", { class: "row", style: "margin-left:auto" }, el("span", { class: "small" }, "Cancellare foto e referenze?"), el("button", { class: "danger", onclick: () => { draft = newDraft(); photos.forEach(p => URL.revokeObjectURL(p.url)); photos = []; statusMsg = null; missing = false; confirmReset = false; geo.stato = "idle"; geo.info = null; geo.provato = false; saveDraft(); render(); } }, "Sì, ricomincia"), el("button", { onclick: () => { confirmReset = false; render(); } }, "No"))
        : el("button", { class: "ghost", style: "margin-left:auto", onclick: () => { confirmReset = true; render(); } }, "Ricomincia")) : null),
    el("div", { class: "top2" }, boxLuogo(), boxStorico(visite)),
    el("p", {class:"small muted"}, "La ricerca del negozio usa le coordinate con Overpass e Nominatim. Puoi inserire il luogo a mano. Per l’analisi le foto sono inviate a Gemini o Claude secondo la configurazione del server. Evita volti e documenti."),
    foto,
    ...(draft.righe.length
      ? [refs, boxConfronto(ult), boxUltima(ult, true)]   // dopo l'analisi: prima le referenze da controllare
      : [boxUltima(ult), boxConfronto(ult)]),
    action ? el("div", { class: "actionbar" }, ...action) : null,
  ];
}

/* ---------- foto della rilevazione in corso salvate sul dispositivo ----------
   Le foto non ancora analizzate restano nella memoria del browser (IndexedDB): se iPhone chiude
   Safari in background o la pagina si ricarica, alla riapertura sono ancora li'. */
const fotoDB = (() => {
  let dbp = null;
  const open = () => dbp || (dbp = new Promise((ok, ko) => {
    if (!window.indexedDB) return ko(new Error("noidb"));
    const r = indexedDB.open(Backend.scope() + ":foto", 1);
    r.onupgradeneeded = () => r.result.createObjectStore("foto", { keyPath: "id" });
    r.onsuccess = () => ok(r.result); r.onerror = () => ko(r.error);
  }));
  const tx = async (mode, fn) => { const db = await open(); return new Promise((ok, ko) => { const t = db.transaction("foto", mode); const out = fn(t.objectStore("foto")); t.oncomplete = () => ok(out?.result); t.onerror = t.onabort = () => ko(t.error); }); };
  return {
    put: v => tx("readwrite", s => s.put(v)),
    del: id => tx("readwrite", s => s.delete(id)),
    all: () => tx("readonly", s => s.getAll()),
  };
})();
const fotoSalvate = new Map(); // id -> done
let photoWrites = Promise.resolve();
const photoSignature = (p,i) => JSON.stringify([!!p.done,p.reparto,p.codici || [],i]);
function fotoSalva() {
  if (!initialized) return;
  const snapshot = photos.map((p,i) => ({
    id: p.id ||= uid(), ord:i, file:p.file, done:!!p.done, reparto:p.reparto, codici:p.codici || null
  }));
  photoWrites = photoWrites.then(async () => {
    const ids = new Set(snapshot.map(p => p.id));
    for (const id of fotoSalvate.keys()) if (!ids.has(id)) {
      await fotoDB.del(id); fotoSalvate.delete(id);
    }
    for (const p of snapshot) {
      const sig = photoSignature(p,p.ord);
      if (fotoSalvate.get(p.id) === sig) continue;
      await fotoDB.put(p);
      fotoSalvate.set(p.id,sig);
    }
  }).catch(() => toast("Foto non salvate sul dispositivo. Tieni aperta la pagina e conserva gli originali.", {label:"Riprova",fn:fotoSalva}));
}
async function restorePhotos() {
  try {
    const salvate = (await fotoDB.all()).sort((a, b) => a.ord - b.ord);
    if (!salvate.length) return;
    // Una bozza persa per spazio insufficiente non deve comportare la cancellazione delle foto.
    if (!draft.righe.length) for (const f of salvate) f.done = false;
    for (const f of salvate) { fotoSalvate.set(f.id, photoSignature(f,f.ord)); photos.push({ id: f.id, file: f.file, url: URL.createObjectURL(f.file), done: f.done, reparto: f.reparto, codici: f.codici || undefined }); }
    render();
    const n = salvate.filter(f => !f.done).length;
    if (n) toast(n === 1 ? "Ho ritrovato 1 foto non ancora analizzata" : `Ho ritrovato ${n} foto non ancora analizzate`);
  } catch { toast("Archivio foto locale non disponibile"); }
}

// Le schermate vengono ricostruite alla chiusura: ritrova il comando anche se è cambiato il nodo.
function openOverlay(box, dismiss) {
  const trigger = document.activeElement;
  const label = trigger?.textContent;
  document.body.append(box);
  document.body.classList.add("cam-open");
  const controls = () => [...(box.querySelector(".cam-conf") || box).querySelectorAll("button:not(:disabled),input:not(:disabled),[tabindex='0']")].filter(x => x.getClientRects().length);
  box.addEventListener("keydown", e => {
    if (e.key === "Escape") {
      e.preventDefault();
      const cancel = box.querySelector(".cam-conf button");
      if (cancel) cancel.click(); else dismiss();
    }
    if (e.key === "Tab") {
      const nodes = controls();
      const first = nodes[0], last = nodes.at(-1);
      if (!nodes.includes(document.activeElement) || document.activeElement === (e.shiftKey ? first : last)) {
        e.preventDefault(); (e.shiftKey ? last : first)?.focus();
      }
    }
  });
  const background = [...document.body.children].filter(x => x !== box && !x.inert);
  background.forEach(x => x.inert = true);
  controls()[0]?.focus();
  const observer = new MutationObserver(() => {
    if (box.isConnected) { if (!box.contains(document.activeElement)) controls()[0]?.focus(); return; }
    observer.disconnect();
    background.forEach(x => x.inert = false);
    const target = trigger?.isConnected && trigger !== document.body ? trigger : [...document.querySelectorAll("#main button")].find(x => x.textContent === label);
    (target || document.querySelector("#main button"))?.focus();
  });
  observer.observe(document.body,{childList:true});
  observer.observe(box,{childList:true});
}

/* ---------- fotocamera nell'app: più scatti di fila ---------- */
let camKO = false;
function apriFotocamera(ripiego) {
  let stream = null, chiuso = false, scatti = 0;
  const video = el("video", { class: "cam-v", autoplay: true, playsinline: true, muted: true });
  video.muted = true; video.setAttribute("playsinline", "");
  const flash = el("div", { class: "cam-flash" });
  const conta = el("span", { class: "cam-n" }, "0 foto");
  const ult = el("div", { class: "cam-ult" });
  /* codici a barre letti dal vivo: compaiono in alto e vanno sulla foto scattata mentre sono inquadrati */
  let fermaCodici = null; const visti = new Map(); // codice -> ultima volta
  const bcBanner = el("div", { class: "cam-bc", hidden: true, role: "status" });
  let bcT = null;
  const codiceVisto = k => {
    visti.set(k, Date.now());
    const x = Codici.info(k);
    bcBanner.replaceChildren(...[el("b", null, "▮▮ " + k), el("span", null, x.desc || "codice nuovo"), x.li ? el("span", { class: "pill ok" }, "Listino") : null].filter(Boolean));
    bcBanner.hidden = false; clearTimeout(bcT); bcT = setTimeout(() => bcBanner.hidden = true, 2500);
  };
  const repBtn = () => el("button", { class: "cam-rep", onclick: () => { const i = REPARTI.findIndex(x => x[0] === repValido(draft.reparto)); draft.reparto = REPARTI[(i + 1) % REPARTI.length][0]; saveDraft(); repSlot.replaceChildren(repBtn()); } }, "Reparto: " + repLabel(repValido(draft.reparto)));
  const repSlot = el("span", null, repBtn());
  const torcia = el("button", { class: "cam-tool", hidden: true, "aria-pressed": "false", onclick: async () => {
    const t = stream?.getVideoTracks()[0]; const on = torcia.getAttribute("aria-pressed") !== "true";
    try { await t.applyConstraints({ advanced: [{ torch: on }] }); torcia.setAttribute("aria-pressed", String(on)); } catch {}
  } }, "⚡ Luce");
  const scatta = el("button", { class: "cam-shot", "aria-label": "Scatta", onclick: async () => {
    if (!video.videoWidth) return;
    const c = document.createElement("canvas"); c.width = video.videoWidth; c.height = video.videoHeight;
    c.getContext("2d").drawImage(video, 0, 0);
    flash.classList.remove("on"); void flash.offsetWidth; flash.classList.add("on");
    navigator.vibrate?.(30);
    const blob = await new Promise(r => c.toBlob(r, "image/jpeg", 0.92)); if (!blob) return;
    scatti++;
    const f = new File([blob], `foto-${Date.now()}.jpg`, { type: "image/jpeg" });
    const url = URL.createObjectURL(f);
    const ora = Date.now(), inquadrati = [...visti].filter(([, t]) => ora - t < 1200).map(([k]) => k);
    const foto = { file: f, url, done: false, reparto: repValido(draft.reparto), nuova: true, codici: inquadrati.length ? inquadrati : undefined };
    photos.push(foto);
    fotoSalva();
    Codici.leggiFoto(blob).then(cs => { const tutti = [...new Set([...(foto.codici || []), ...cs])]; if (tutti.length !== (foto.codici || []).length) { foto.codici = tutti; fotoSalva(); } else if (!foto.codici) foto.codici = []; });
    conta.textContent = scatti === 1 ? "1 foto" : scatti + " foto";
    ult.replaceChildren(el("img", { src: url, alt: "Ultima foto" }));
  } });
  const chiudi = () => {
    if (chiuso) return; chiuso = true;
    fermaCodici?.(); clearTimeout(bcT);
    stream?.getTracks().forEach(t => t.stop()); box.remove(); document.body.classList.remove("cam-open");
    document.removeEventListener("visibilitychange", vis);
    render();
    if (scatti) apriScelta();
  };
  const vis = () => { if (document.hidden) chiudi(); };
  const scarta = () => { scatti = 0; photos = photos.filter(p => { if (p.nuova) { URL.revokeObjectURL(p.url); return false; } return true; }); chiudi(); };
  const conferma = () => {
    const d = el("div", { class: "cam-conf", role: "alertdialog", "aria-label": "Scartare le foto?" },
      el("p", null, scatti === 1 ? "Scartare la foto appena scattata?" : `Scartare le ${scatti} foto appena scattate?`),
      el("div", { class: "row" }, el("button", { class: "cam-tool", onclick: () => d.remove() }, "Continua a scattare"), el("button", { class: "cam-del", onclick: scarta }, scatti === 1 ? "Scarta la foto" : `Scarta ${scatti} foto`)));
    queueMicrotask(() => d.querySelector("button")?.focus());
    return d;
  };
  const box = el("div", { class: "cam", role: "dialog", "aria-modal": "true", "aria-label": "Fotocamera" },
    video, flash, bcBanner,
    el("div", { class: "cam-top" }, el("button", { class: "cam-tool", onclick: () => scatti ? box.append(conferma()) : chiudi() }, "Annulla"), repSlot, torcia),
    el("div", { class: "cam-bot" }, el("div", { class: "cam-l" }, ult, conta), scatta, el("button", { class: "cam-fine", onclick: chiudi }, "Fine")));
  openOverlay(box, () => box.querySelector(".cam-top button").click());
  document.addEventListener("visibilitychange", vis);
  photos.forEach(p => delete p.nuova);
  navigator.mediaDevices.getUserMedia({ audio: false, video: { facingMode: { ideal: "environment" }, width: { ideal: 3840 }, height: { ideal: 2160 } } })
    .then(s => {
      if (chiuso) { s.getTracks().forEach(t => t.stop()); return; }
      stream = s; video.srcObject = s; video.play().catch(() => {});
      try { if (s.getVideoTracks()[0].getCapabilities?.().torch) torcia.hidden = false; } catch {}
      fermaCodici = Codici.scansione(video, codiceVisto, 350);
    })
    .catch(e => { chiuso = true; camKO = true; box.remove(); document.body.classList.remove("cam-open"); document.removeEventListener("visibilitychange", vis);
      toast(e?.name === "NotAllowedError" ? "Fotocamera non autorizzata: premi di nuovo Scatta foto per usare quella del telefono" : "Fotocamera non disponibile: premi di nuovo Scatta foto per usare quella del sistema");
      ripiego?.(); });
}

/* ---------- scelta delle foto da analizzare ---------- */
function apriScelta() {
  const daFare = photos.filter(p => !p.done);
  if (!daFare.length) return;
  const sel = new Set(daFare);
  const titolo = el("h2", null);
  const vai = el("button", { class: "primary big" });
  const agg = () => {
    titolo.textContent = `${sel.size} di ${daFare.length} foto selezionate`;
    vai.textContent = sel.size ? `Analizza ${sel.size} foto${daFare.length - sel.size ? ` · scarta ${daFare.length - sel.size}` : ""}` : `Scarta ${daFare.length} foto`;
  };
  const griglia = el("div", { class: "sc-g" }, ...daFare.map((p, i) => {
    const b = el("button", { class: "sc-f", "aria-pressed": "true", "aria-label": `Foto ${i + 1}, ${repLabel(p.reparto).toLowerCase()}` },
      el("img", { src: p.url, alt: "" }), el("span", { class: "sc-ck", "aria-hidden": "true" }, "✓"), el("span", { class: "rp" }, repCorto(p.reparto)));
    b.addEventListener("click", () => { sel.has(p) ? sel.delete(p) : sel.add(p); b.setAttribute("aria-pressed", String(sel.has(p))); agg(); });
    return b;
  }));
  const chiudi = () => { box.remove(); document.body.classList.remove("cam-open"); render(); };
  vai.addEventListener("click", () => {
    const via = daFare.filter(p => !sel.has(p));
    via.forEach(p => URL.revokeObjectURL(p.url));
    photos = photos.filter(p => !via.includes(p));
    box.remove(); document.body.classList.remove("cam-open"); render();
    if (via.length) toast(via.length === 1 ? "1 foto scartata" : via.length + " foto scartate");
    if (sel.size) analyze();
  });
  const box = el("div", { class: "scelta", role: "dialog", "aria-modal": "true", "aria-label": "Scegli le foto da analizzare" },
    el("div", { class: "sc-top" }, titolo,
      el("div", { class: "row" },
        el("button", { class: "ghost", onclick: () => { daFare.forEach(p => sel.add(p)); griglia.querySelectorAll(".sc-f").forEach(b => b.setAttribute("aria-pressed", "true")); agg(); } }, "Tutte"),
        el("button", { class: "ghost", onclick: () => { sel.clear(); griglia.querySelectorAll(".sc-f").forEach(b => b.setAttribute("aria-pressed", "false")); agg(); } }, "Nessuna"))),
    el("p", { class: "small muted", style: "margin:0" }, "Tocca una foto per toglierla. Quelle senza spunta vengono scartate e non analizzate."),
    griglia,
    el("div", { class: "sc-bot" }, el("button", { onclick: chiudi }, "Indietro"), vai));
  agg();
  openOverlay(box, chiudi);
}

/* ---------- Impostazioni (pulsante in alto a destra) ---------- */
try { const t = localStorage.getItem("ril-tema"); if (t) document.documentElement.dataset.theme = t; } catch {}
let profilo = null, pwAperta = false, esciConferma = false;
function viewAccount() {
  if (profilo === null) { profilo = false; Backend.user().then(u => { profilo = u || { email: "" }; render(); }).catch(() => {}); }
  const u = profilo || {}, nome = u.user_metadata?.nome || "";
  const iniz = (nome || u.email || "?").trim().split(/[\s@.]+/).filter(Boolean).slice(0, 2).map(w => w[0].toUpperCase()).join("");
  const nomeIn = el("input", { id: "acc-nome", value: nome, placeholder: "Come ti chiami", autocomplete: "name" });

  const prof = el("section", { class: "panel", "aria-labelledby": "pr-h" },
    el("h2", { id: "pr-h" }, "Profilo"),
    el("div", { class: "prof" }, el("span", { class: "avatar", "aria-hidden": "true" }, iniz || "?"),
      el("div", { style: "display:grid;gap:2px;min-width:0" }, el("strong", null, nome || "Nome non impostato"), el("span", { class: "small muted", style: "overflow-wrap:anywhere" }, u.email || "…"))),
    el("label", { class: "f" }, "Nome", nomeIn),
    el("div", { class: "row end" }, el("button", { class: "primary", onclick: async () => {
      try { profilo = await Backend.updateProfile({ nome: tidy(nomeIn.value) }); toast("Profilo aggiornato"); render(); }
      catch { toast("Profilo non salvato: serve la connessione"); } } }, "Salva nome")));

  const p1 = el("input", { type: "password", autocomplete: "new-password", minlength: 8 }), p2 = el("input", { type: "password", autocomplete: "new-password" });
  const pw = el("section", { class: "panel", "aria-labelledby": "pw-h" },
    el("div", { class: "row" }, el("h2", { id: "pw-h" }, "Password"),
      !pwAperta ? el("button", { class: "soft", style: "margin-left:auto", onclick: () => { pwAperta = true; render(); } }, "Cambia password") : null),
    pwAperta ? el("div", { style: "display:grid;gap:10px" },
      el("label", { class: "f" }, "Nuova password (almeno 8 caratteri)", p1), el("label", { class: "f" }, "Ripeti la nuova password", p2),
      el("div", { class: "row end" }, el("button", { onclick: () => { pwAperta = false; render(); } }, "Annulla"),
        el("button", { class: "primary", onclick: async () => {
          if (p1.value.length < 8) return toast("La password deve avere almeno 8 caratteri");
          if (p1.value !== p2.value) return toast("Le due password non coincidono");
          try { await Backend.changePassword(p1.value); pwAperta = false; toast("Password cambiata"); render(); }
          catch (e) { toast(/same|different/i.test(e?.message || "") ? "La nuova password deve essere diversa da quella attuale" : "Password non cambiata: riprova con la connessione attiva"); } } }, "Salva password")))
      : el("p", { class: "small muted", style: "margin:0" }, "Se l'hai dimenticata: esci e usa \"Password dimenticata\" nella schermata di accesso."));

  const conto = el("section", { class: "panel", "aria-labelledby": "ac-h" },
    el("h2", { id: "ac-h" }, "Account"),
    el("p", { class: "small muted", style: "margin:0" }, "Per entrare con un altro account esci da questo: si apre la schermata di accesso. La cache viene rimossa. Bozze, foto e modifiche in attesa restano associate al tuo account e cliente."),
    el("p", {class:"small"}, "Modifiche locali in attesa per questo cliente: " + Backend.pendingCount()),
    esciConferma
      ? el("div", { class: "row" }, el("span", { class: "small" }, (draft.righe.length || photos.length) ? "Hai una rilevazione non salvata su questo dispositivo: uscendo resta qui, ma non verrà salvata finché non rientri. Uscire?" : "Uscire da questo account?"),
          el("button", { class: "danger", onclick: () => Backend.logout() }, "Sì, esci"), el("button", { onclick: () => { esciConferma = false; render(); } }, "No"))
      : el("div", { class: "row" }, el("button", { class: "soft", onclick: () => { esciConferma = true; render(); } }, "Cambia account"), el("button", { class: "ghost danger", onclick: () => { esciConferma = true; render(); } }, "Esci")));

  const tema = document.documentElement.dataset.theme || "";
  const aspetto = el("section", { class: "panel", "aria-labelledby": "as-h" },
    el("h2", { id: "as-h" }, "Aspetto"),
    seg([["", "Automatico"], ["light", "Chiaro"], ["dark", "Scuro"]], tema, v => {
      if (v) document.documentElement.dataset.theme = v; else delete document.documentElement.dataset.theme;
      try { v ? localStorage.setItem("ril-tema", v) : localStorage.removeItem("ril-tema"); } catch {}
      render(); }, "Tema"));

  const file = el("input", { type: "file", accept: "application/json,.json", hidden: true, onchange: async e => {
    const f = e.target.files?.[0]; e.target.value = ""; if (!f) return;
    let docs; try { docs = JSON.parse(await f.text()); } catch { return toast("File non valido: serve un backup .json di questa app"); }
    if (docs?.formato === "rilevazioni-scaffale") {
      if (docs.versione !== 1) return toast("Versione del backup non supportata");
      docs = docs.documenti;
    }
    if (!Array.isArray(docs) || !docs.length) return toast("Il file non contiene documenti");
    if (Backend.pendingCount()) return toast("Risolvi le modifiche in attesa prima di importare");
    if (docs.some(d => !d?.data || (d.collection === "rilevazioni" && typeof d.data.data !== "string"))) return toast("Backup non valido");
    const ril = docs.filter(d => d?.collection === "rilevazioni"), date = ril.map(d => d.data?.data).filter(Boolean).sort();
    const presenti = new Set(archive.map(a => a.id)), uguali = ril.filter(d => presenti.has(String(d.id))).length;
    const testo = `Destinazione: ${Backend.cliente()?.nome || new URL(Backend.server()).host}. Il backup contiene ${ril.length} rilevazioni${date.length ? ` (dal ${itDate(date[0])} al ${itDate(date[date.length - 1])})` : ""} e ${docs.length - ril.length === 1 ? "1 altro documento" : (docs.length - ril.length) + " altri documenti"} (anagrafica prodotti, punti vendita, codici EAN).`
      + (uguali ? `\n\n${uguali} rilevazioni sono già nell'archivio: verranno sostituite dalla versione del backup, anche se quella attuale è più recente.` : "")
      + (docs.some(d => d?.collection === "config") ? `\n\nAnagrafica prodotti e punti vendita verranno sostituiti da quelli del backup.` : "")
      + `\n\nImportare il backup?`;
    if (!confirm(testo)) return;
    try { const n = await Backend.importAll(docs); toast(`Importati ${n} documenti`); } catch (e) { toast(e.code === "invalid_backup" ? "Backup non valido o duplicato" : "Importazione non confermata. Verifica l’archivio prima di riprovare"); }
  } });
  const dati = el("section", { class: "panel", "aria-labelledby": "dt-h" },
    el("h2", { id: "dt-h" }, "Dati e backup"),
    draft.righe.length ? el("button", {onclick: () => save("bozza.json",new Blob([JSON.stringify(draft)],{type:"application/json"}))}, "Scarica bozza senza foto") : null,
    el("p", { class: "small muted", style: "margin:0" }, `Il backup comprende i documenti sincronizzati su ${new URL(Backend.server()).host}. Esclude bozze, foto locali e modifiche in attesa (${Backend.pendingCount()}).`),
    el("div", { class: "row" },
      el("button", { class: "soft", onclick: async () => {
        try { const docs = await Backend.exportAll(); await caps.downloads.save({ filename: `backup-rilevazioni-${todayISO()}.json`, data: new Blob([JSON.stringify({formato:"rilevazioni-scaffale",versione:1,documenti:docs})], { type: "application/json" }) }); }
        catch { toast("Backup non riuscito: serve la connessione"); } } }, "Scarica backup archivio sincronizzato"),
      Backend.puo("importare") ? el("button", { class: "soft", onclick: () => file.click() }, "Importa backup…") : null, file));

  const pubbl = infoVersione.data ? new Date(infoVersione.data).toLocaleString("it-IT", { day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit" }) : null;
  const app = el("section", { class: "panel", "aria-labelledby": "ap-h" },
    el("h2", { id: "ap-h" }, "App"),
    el("p", { class: "small", style: "margin:0" }, `Versione ${infoVersione.version || "…"}${pubbl ? `, pubblicata il ${pubbl}` : ""}. ${window.__TAURI__ ? "App per computer" : "Web app"}: gli aggiornamenti si installano da soli all'apertura.`),
    statoAggiornamento(),
    el("div", { class: "row" }, el("button", { class: "soft", onclick: () => { toast("Controllo gli aggiornamenti…"); setTimeout(() => location.reload(), 300); } }, "Controlla aggiornamenti"),
      window.__TAURI__ ? el("button", { class: "ghost", onclick: () => apriLink("https://github.com/matteo-canna/rilevazioni-scaffale/releases/latest") }, "Scarica l'ultima versione") : null));

  return [
    el("h1", null, "Impostazioni"),
    el("div", { class: "acc-grid" }, el("div", { style: "display:grid;gap:20px" }, prof, pw, conto), el("div", { style: "display:grid;gap:20px" }, aspetto, dati, app)),
    typeof pannelloRegistro === "function" && window.Backend?.puo?.("utenti") !== false ? pannelloRegistro() : null,
  ];
}

function apriLink(url) { const op = window.__TAURI__?.opener; if (op?.openUrl) op.openUrl(url).catch(() => window.open(url, "_blank", "noopener")); else window.open(url, "_blank", "noopener"); }
function statoAggiornamento() {
  if (!window.__TAURI__) return null;
  let a = null; try { a = JSON.parse(localStorage.getItem("ril-aggiornamento")); } catch {}
  if (!a) return null;
  const q = new Date(a.quando).toLocaleString("it-IT", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" });
  const t = { "aggiornata": `Ultimo controllo ${q}: è l'ultima versione.`,
    "installata": `${q}: installata la versione ${a.nuova}.`,
    "controllo non riuscito": `Ultimo controllo ${q} non riuscito: ${a.errore || "nessuna risposta"}.`,
    "installazione non riuscita": `${q}: la versione ${a.nuova} non si è installata (${a.errore || "errore sconosciuto"}). Scaricala e installala a mano.`,
    "app fuori da Applicazioni": `${q}: c'è la versione ${a.nuova}, ma l'app non è nella cartella Applicazioni e non può aggiornarsi da sola. Trascinala in Applicazioni.`,
    "non disponibile": "Aggiornamento automatico non disponibile in questa installazione." }[a.esito] || "";
  const ok = a.esito === "aggiornata" || a.esito === "installata";
  return t ? el("p", { class: "small " + (ok ? "muted" : "note warn"), style: "margin:0" }, t) : null;
}
