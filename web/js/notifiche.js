/* Rilevazioni Scaffale - notifiche dentro l'app (al posto delle email, in pausa).
   La campanella in alto raccoglie:
   - promemoria delle visite (giri in programma e punti vendita da rilevare),
   - report settimanale e mensile pronti, con PDF ed Excel nel formato di Rilevazioni.xlsx,
   - avvisi quando un prezzo cambia oltre la soglia rispetto alla visita precedente.
   Le notifiche si calcolano dai dati già sincronizzati: nessun server in più.
   Impostazioni condivise in config/notifiche; "già lette" e "già mostrate" restano sul dispositivo.
   Se l'utente le attiva, compaiono anche come notifiche del sistema (Mac/Windows/browser) mentre l'app è aperta.
   Usa funzioni dell'app e di giri.js: va caricato dopo di loro (defer). */

const NT_DEF = { promemoria: "giorno", ora: 7, reportSettimanale: true, giornoReport: 1, reportMensile: true, formatoPdf: true, formatoXlsx: true, avvisi: true, soglia: 5, avvisiPromo: true, filtro: "", escludi: "" };
const NT_GIORNI_AVVISI = 30; // gli avvisi prezzi riguardano le rilevazioni degli ultimi 30 giorni
let ntCfg = null, ntAperto = false;
const ntLette = new Set();
const ntMostrate = new Set();
const ntSalvaSet = (k, set) => lsSet(k, [...set].slice(-400));
const ntImp = () => ({ ...NT_DEF, ...(ntCfg || {}) });
const ntGiorno = iso => ["lunedì", "martedì", "mercoledì", "giovedì", "venerdì", "sabato", "domenica"][(new Date(iso + "T12:00:00Z").getUTCDay() + 6) % 7];
const ntOggiGiorno = () => (new Date().getDay() + 6) % 7 + 1; // 1 = lunedì

(() => {
  const st = document.createElement("style");
  st.textContent = `
.nt-bell{position:relative;border:0;background:none;padding:0;margin-left:auto}
.nt-bell+.gear{margin-left:0}
.nt-bell .badge{position:absolute;top:3px;right:2px}
.nt-velo{position:fixed;inset:0;background:rgba(10,20,30,.35);z-index:30}
.nt-pan{position:fixed;top:0;right:0;bottom:0;width:min(420px,100%);background:var(--bg);border-left:1px solid var(--line);z-index:31;display:grid;grid-template-rows:auto 1fr auto;box-shadow:-8px 0 24px rgba(0,0,0,.12)}
.nt-head{display:flex;align-items:center;gap:8px;padding:calc(12px + env(safe-area-inset-top,0px)) 14px 12px;border-bottom:1px solid var(--line);background:var(--surface)}
.nt-head h2{margin:0;font-size:1.1rem;flex:1}
.nt-list{overflow:auto;padding:12px;display:grid;gap:10px;align-content:start}
.nt-foot{padding:10px 14px calc(10px + env(safe-area-inset-bottom,0px));border-top:1px solid var(--line);background:var(--surface);display:flex;gap:8px;flex-wrap:wrap}
.nt-card{background:var(--surface);border:1px solid var(--line);border-radius:10px;padding:12px;display:grid;gap:6px;position:relative}
.nt-card.nuova{border-color:var(--accent);box-shadow:inset 3px 0 0 var(--accent)}
.nt-card h3{margin:0;font-size:.98rem;display:flex;gap:8px;align-items:baseline}
.nt-card h3 .ic{flex:none}
.nt-card .quando{font-size:.75rem;color:var(--muted)}
.nt-card ul{margin:0;padding-left:18px;display:grid;gap:3px;font-size:.88rem}
.nt-card .row button{padding:6px 12px}
.nt-vuoto{color:var(--muted);text-align:center;padding:30px 10px}`;
  document.head.append(st);
})();

/* ---------- calcolo delle notifiche ---------- */
function ntReportSett(s) {
  if (!s.reportSettimanale) return null;
  const oggi = todayISO(), oraOk = new Date().getHours() >= s.ora;
  // ultimo giorno di invio scelto (oggi solo dopo l'ora scelta)
  let back = (ntOggiGiorno() - (+s.giornoReport) + 7) % 7;
  if (back === 0 && !oraOk) back = 7;
  const giorno = addDays(oggi, -back), da = addDays(giorno, -7), a = addDays(giorno, -1);
  const vis = archive.filter(x => (x.data || "") >= da && (x.data || "") <= a);
  if (!vis.length) return null;
  return { id: `report-sett-${giorno}`, tipo: "report", quando: giorno, ic: "📊",
    titolo: "Report della settimana pronto", testo: `Dal ${itDate(da)} al ${itDate(a)}: ${vis.length} ${vis.length === 1 ? "rilevazione" : "rilevazioni"}.`,
    azioni: ntAzioniReport(s, a.slice(0, 7), { da, a, etichetta: `Dal ${itDate(da)} al ${itDate(a)}` }, vis, `${da} - ${a}`) };
}
function ntReportMese(s) {
  if (!s.reportMensile) return null;
  const oggi = todayISO();
  if (oggi.slice(8) === "01" && new Date().getHours() < s.ora) return null;
  const ym = monthAdd(oggi.slice(0, 7), -1), vis = archive.filter(x => (x.data || "").startsWith(ym));
  if (!vis.length) return null;
  return { id: `report-mese-${ym}`, tipo: "report", quando: ym + "-28", ic: "📊",
    titolo: `Report di ${monthLabel(ym)} pronto`, testo: `${vis.length} ${vis.length === 1 ? "rilevazione" : "rilevazioni"} nel mese.`,
    azioni: ntAzioniReport(s, ym, null, vis, ym) };
}
function ntAzioniReport(s, ym, per, vis, nome) {
  return [
    s.formatoPdf ? { l: "Scarica PDF", fn: async () => { const b = await buildReportPdf(ym, per); if (b) save(`Report rilevazioni ${nome}.pdf`, b); } } : null,
    s.formatoXlsx ? { l: "Scarica Excel", fn: () => save(`Rilevazioni ${nome}.xlsx`, buildXlsx([...vis].sort((x, y) => x.data.localeCompare(y.data)))) } : null,
  ].filter(Boolean);
}
function ntVisite(s) {
  if (s.promemoria === "no" || new Date().getHours() < s.ora) return null;
  const oggi = todayISO(), settimana = s.promemoria === "settimana" || (s.promemoria === "entrambi" && ntOggiGiorno() === 1);
  const fine = settimana ? addDays(oggi, 6) : oggi;
  const gg = (typeof giri !== "undefined" ? giri.voci || [] : []).filter(g => g.data >= oggi && g.data <= fine).sort((a, b) => a.data.localeCompare(b.data));
  const inGiro = new Set(gg.flatMap(g => g.tappe.map(t => storeKey(t.catena, t.luogo))));
  const sciolti = storeList().filter(x => x.due && x.due <= fine && !inGiro.has(x.k)).sort((a, b) => a.due.localeCompare(b.due));
  if (!gg.length && !sciolti.length) return null;
  const n = gg.reduce((t, g) => t + g.tappe.length, 0) + sciolti.length;
  const righe = [
    ...gg.map(g => `${g.data === oggi ? "Oggi" : ntGiorno(g.data).replace(/^./, c => c.toUpperCase()) + " " + itDate(g.data)}: ${g.nome || "giro"} con ${g.tappe.length} ${g.tappe.length === 1 ? "tappa" : "tappe"}`),
    ...sciolti.slice(0, 6).map(x => `${x.catena} · ${x.luogo}: ${dueText(x.due).t.toLowerCase()}`),
    ...(sciolti.length > 6 ? [`…e altri ${sciolti.length - 6}`] : []),
  ];
  const giroOggi = gg.find(g => g.data === oggi);
  return { id: `visite-${settimana ? "sett" : "giorno"}-${oggi}`, tipo: "visite", quando: oggi, ic: "📍",
    titolo: settimana ? `Visite della settimana: ${n}` : `Visite di oggi: ${n}`, righe,
    azioni: [giroOggi && typeof linkPercorso === "function" ? { l: "Apri il percorso", fn: () => apriLink(linkPercorso(giroOggi.tappe)) } : null,
      { l: "Punti vendita", fn: () => { ntChiudi(); location.hash = "negozi"; } }].filter(Boolean) };
}
function ntPrezzi(s) {
  if (!s.avvisi) return [];
  const dal = addDays(todayISO(), -NT_GIORNI_AVVISI), soglia = Math.max(0, num(s.soglia) ?? 5) / 100;
  const parole = String(s.filtro || "").split(",").map(nz).filter(Boolean), escluse = String(s.escludi || "").split(",").map(nz).filter(Boolean);
  const passa = r => !parole.length || parole.some(w => nz([canon(r.prodotto), r.produttore, r.marchio].join(" ")).includes(w));
  const out = [];
  for (const a of archive) {
    if ((a.data || "") < dal || escluse.some(e => nz(a.catena).includes(e))) continue;
    const d = diffVisit(a); if (!d) continue;
    const voci = [
      ...[...d.su, ...d.giu].filter(x => Math.abs(x.d) >= soglia && passa(x.r)).map(x => ({ t: `${x.d > 0 ? "▲" : "▼"} ${prodLabel(x.r)}: ${fmt(num(x.o.prezzo))} → ${fmt(num(x.r.prezzo))} € (${pctS(x.d)})`, f: refKey(x.r) + num(x.r.prezzo) })),
      ...(s.avvisiPromo ? d.promoNuove.filter(x => passa(x.r)).map(x => ({ t: `% ${prodLabel(x.r)}: promo ${fmt(num(x.r.prezzo_promo))} €${x.r.promo_testo ? " · " + x.r.promo_testo : ""}`, f: refKey(x.r) + "p" + num(x.r.prezzo_promo) })) : []),
    ];
    if (!voci.length) continue;
    // l'id cambia se cambiano i prezzi: una rilevazione corretta dopo torna "nuova"
    let h = 0; for (const c of voci.map(v => v.f).join("|")) h = (h * 31 + c.charCodeAt(0)) | 0;
    const su = d.su.filter(x => Math.abs(x.d) >= soglia && passa(x.r)).length, giu = d.giu.filter(x => Math.abs(x.d) >= soglia && passa(x.r)).length, pr = voci.length - su - giu;
    out.push({ id: `prezzi-${a.id}-${(h >>> 0).toString(36)}`, tipo: "prezzi", quando: a.data, ic: "💶",
      titolo: `Prezzi cambiati: ${a.catena} · ${a.luogo}`,
      testo: `Visita del ${itDate(a.data)} rispetto al ${itDate(d.prev.data)}: ${[su ? `${su} ${su === 1 ? "aumento" : "aumenti"}` : "", giu ? `${giu} ${giu === 1 ? "calo" : "cali"}` : "", pr ? `${pr} ${pr === 1 ? "nuova promo" : "nuove promo"}` : ""].filter(Boolean).join(", ")}.`,
      righe: voci.slice(0, 8).map(v => v.t).concat(voci.length > 8 ? [`…e altri ${voci.length - 8}`] : []),
      azioni: [{ l: "Apri la rilevazione", fn: () => { ntChiudi(); openId = a.id; location.hash = "archivio"; render(); } }] });
  }
  return out;
}
function ntCalcola() {
  if (!Array.isArray(archive) || !archive.length && !(typeof giri !== "undefined" && giri.voci?.length)) return [];
  const s = ntImp();
  let tutte = [];
  try { tutte = [ntVisite(s), ntReportSett(s), ntReportMese(s), ...ntPrezzi(s)].filter(Boolean); }
  catch (e) { console.error("Notifiche non calcolate", e); return []; }
  return tutte.sort((a, b) => (ntLette.has(a.id) - ntLette.has(b.id)) || b.quando.localeCompare(a.quando));
}

/* ---------- campanella e pannello ---------- */
function ntCampanella() {
  let b = document.getElementById("nt-bell");
  const gear = document.getElementById("gear");
  if (!b && gear) {
    b = el("button", { id: "nt-bell", class: "gear nt-bell", "aria-label": "Notifiche", title: "Notifiche", onclick: () => ntApri() });
    b.innerHTML = `<svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M18 8a6 6 0 1 0-12 0c0 7-3 9-3 9h18s-3-2-3-9"/><path d="M13.7 21a2 2 0 0 1-3.4 0"/></svg>`;
    b.append(el("span", { class: "badge", id: "nt-badge", hidden: true }));
    gear.before(b);
  }
  return b;
}
function ntAggiornaBadge(lista) {
  const b = ntCampanella(); if (!b) return;
  const n = lista.filter(x => !ntLette.has(x.id)).length, bd = document.getElementById("nt-badge");
  bd.hidden = !n; bd.textContent = n > 9 ? "9+" : n;
  b.setAttribute("aria-label", n ? `Notifiche: ${n} da leggere` : "Notifiche");
}
function ntLeggi(id) { if (!ntLette.has(id)) { ntLette.add(id); ntSalvaSet("ril-notifiche-lette", ntLette); } }
function ntChiudi() { ntAperto = false; document.getElementById("nt-pan")?.remove(); document.getElementById("nt-velo")?.remove(); ntAggiorna(); }
function ntApri() { ntAperto = true; ntDisegna(); }
function ntDisegna() {
  const lista = ntCalcola();
  ntAggiornaBadge(lista);
  if (!ntAperto) return;
  document.getElementById("nt-pan")?.remove();
  if (!document.getElementById("nt-velo")) document.body.append(el("div", { id: "nt-velo", class: "nt-velo", onclick: ntChiudi }));
  const card = x => {
    const nuova = !ntLette.has(x.id);
    return el("article", { class: "nt-card" + (nuova ? " nuova" : ""), onclick: () => { if (nuova) { ntLeggi(x.id); ntDisegna(); } } },
      el("h3", null, el("span", { class: "ic", "aria-hidden": "true" }, x.ic), el("span", null, x.titolo)),
      nuova ? el("span", { class: "pill info", style: "position:absolute;top:10px;right:10px", text: "Nuova" }) : null,
      x.testo ? el("div", { class: "small" }, x.testo) : null,
      x.righe?.length ? el("ul", null, ...x.righe.map(r => el("li", null, r))) : null,
      x.azioni?.length ? el("div", { class: "row" }, ...x.azioni.map(a => el("button", { class: "soft", onclick: e => { e.stopPropagation(); ntLeggi(x.id); a.fn(); if (ntAperto) ntDisegna(); } }, a.l))) : null);
  };
  const daLeggere = lista.filter(x => !ntLette.has(x.id)).length;
  const pan = el("aside", { id: "nt-pan", class: "nt-pan", role: "dialog", "aria-modal": "true", "aria-labelledby": "nt-h" },
    el("div", { class: "nt-head" }, el("h2", { id: "nt-h" }, "Notifiche"),
      daLeggere ? el("button", { class: "ghost", onclick: () => { lista.forEach(x => ntLette.add(x.id)); ntSalvaSet("ril-notifiche-lette", ntLette); ntDisegna(); } }, "Segna tutte come lette") : null,
      el("button", { class: "icon", "aria-label": "Chiudi", onclick: ntChiudi }, "✕")),
    el("div", { class: "nt-list" }, ...(lista.length ? lista.map(card) : [el("div", { class: "nt-vuoto" }, "Nessuna notifica. Qui arrivano i promemoria delle visite, i report pronti e i prezzi cambiati.")])),
    el("div", { class: "nt-foot" }, el("button", { class: "ghost", onclick: () => { ntChiudi(); location.hash = "account"; setTimeout(() => document.getElementById("nt-imp-h")?.scrollIntoView({ block: "start" }), 300); } }, "Impostazioni notifiche")));
  document.body.append(pan);
  pan.querySelector(".nt-head button.icon").focus();
}
addEventListener("keydown", e => { if (e.key === "Escape" && ntAperto) ntChiudi(); });

/* ---------- notifiche del sistema (Mac/Windows/browser), mentre l'app è aperta ---------- */
const ntTauri = () => window.__TAURI__?.notification || null;
async function ntPermesso() {
  const t = ntTauri();
  if (t) { try { return await t.isPermissionGranted(); } catch { return false; } }
  return "Notification" in window && Notification.permission === "granted";
}
const ntSistemaDisponibile = () => !!ntTauri() || "Notification" in window;
async function ntChiediPermesso() {
  const t = ntTauri();
  if (t) { try { return (await t.requestPermission()) === "granted"; } catch { return false; } }
  if (!("Notification" in window)) return false;
  return (await Notification.requestPermission()) === "granted";
}
async function ntSistema(titolo, testo) {
  const t = ntTauri();
  if (t) { t.sendNotification({ title: titolo, body: testo }); return; }
  const reg = await navigator.serviceWorker?.getRegistration?.().catch(() => null);
  if (reg?.showNotification) await reg.showNotification(titolo, { body: testo, icon: "icons/icon-192.png", tag: titolo });
  else new Notification(titolo, { body: testo, icon: "icons/icon-192.png" });
}
async function ntAvvisaSistema(lista) {
  const nuove = lista.filter(x => !ntLette.has(x.id) && !ntMostrate.has(x.id));
  if (!nuove.length || lsGet("ril-notifiche-sistema") !== true || !(await ntPermesso())) return;
  nuove.forEach(x => ntMostrate.add(x.id)); ntSalvaSet("ril-notifiche-mostrate", ntMostrate);
  try {
    if (nuove.length <= 3) for (const x of nuove) await ntSistema(x.titolo, x.testo || (x.righe || []).slice(0, 3).join("\n"));
    else await ntSistema(`${nuove.length} notifiche nuove`, nuove.slice(0, 3).map(x => x.titolo).join("\n"));
  } catch (e) { console.error("Notifica di sistema non mostrata", e); }
}

let ntTimer = null;
function ntAggiorna() {
  clearTimeout(ntTimer);
  ntTimer = setTimeout(() => { const l = ntCalcola(); ntAggiornaBadge(l); if (ntAperto) ntDisegna(); ntAvvisaSistema(l); }, 200);
}

/* ---------- impostazioni (pagina Impostazioni) ---------- */
function pannelloNotifiche() {
  const s = ntImp();
  const puo = typeof Backend.puo === "function" ? Backend.puo("salvare") : true;
  const salva = patch => {
    ntCfg = { ...s, ...patch, aggiornato: new Date().toISOString() };
    caps.db?.collection("config").doc("notifiche").set(JSON.parse(JSON.stringify(ntCfg))).catch(() => toast("Impostazioni notifiche non salvate, riprova"));
    render();
  };
  const ck = (label, val, onch) => el("label", { class: "ck" }, el("input", { type: "checkbox", checked: !!val, disabled: !puo, onchange: e => onch(e.target.checked) }), label);
  const sel = (label, val, opts, onch) => el("label", { class: "f" }, label, el("select", { disabled: !puo, onchange: e => onch(e.target.value) }, ...opts.map(([v, l]) => el("option", { value: v, selected: String(val) === String(v) }, l))));
  const txt = (label, val, ph, onch) => el("label", { class: "f" }, label, el("input", { value: val, placeholder: ph, disabled: !puo, onchange: e => onch(tidy(e.target.value)) }));
  const GG = ["Lunedì", "Martedì", "Mercoledì", "Giovedì", "Venerdì", "Sabato", "Domenica"];
  const sistemaOn = lsGet("ril-notifiche-sistema") === true;
  const iphone = /iPad|iPhone|iPod/.test(navigator.userAgent) && !window.__TAURI__;
  return el("section", { class: "panel", "aria-labelledby": "nt-imp-h" },
    el("div", { class: "row" }, el("h2", { id: "nt-imp-h" }, "Notifiche"),
      el("button", { class: "soft", style: "margin-left:auto", onclick: ntApri }, "Apri le notifiche")),
    el("p", { class: "small muted", style: "margin:0" }, "Le notifiche arrivano nella campanella in alto, su computer e telefono. Le impostazioni valgono per tutti gli utenti di questo archivio."),
    !puo ? el("div", { class: "note small" }, "Il tuo ruolo è di sola lettura: puoi vedere le notifiche ma non cambiare queste impostazioni.") : null,
    el("div", { class: "em-grid" },
      el("div", { class: "em-box" }, el("h3", null, "Promemoria visite"),
        sel("Quando avvisare", s.promemoria, [["no", "Mai"], ["giorno", "Ogni giorno, se ci sono visite"], ["settimana", "Per i prossimi 7 giorni"], ["entrambi", "Lunedì la settimana, poi ogni giorno"]], v => salva({ promemoria: v })),
        sel("Dalle ore", s.ora, Array.from({ length: 16 }, (_, i) => [i + 5, `${i + 5}:00`]), v => salva({ ora: +v })),
        el("span", { class: "small muted" }, "Giri in programma e punti vendita da rilevare secondo la frequenza scelta.")),
      el("div", { class: "em-box" }, el("h3", null, "Report pronti"),
        ck("Ogni settimana", s.reportSettimanale, v => salva({ reportSettimanale: v })),
        s.reportSettimanale ? sel("Giorno (per la settimana appena finita)", s.giornoReport, GG.map((g, i) => [i + 1, g]), v => salva({ giornoReport: +v })) : null,
        ck("Ogni mese (dal giorno 1, per il mese finito)", s.reportMensile, v => salva({ reportMensile: v })),
        el("div", { class: "row" }, ck("PDF", s.formatoPdf, v => salva({ formatoPdf: v })), ck("Excel", s.formatoXlsx, v => salva({ formatoXlsx: v }))),
        el("span", { class: "small muted" }, "L'Excel ha il formato di Rilevazioni.xlsx.")),
      el("div", { class: "em-box" }, el("h3", null, "Prezzi cambiati"),
        ck("Avvisami quando un prezzo cambia", s.avvisi, v => salva({ avvisi: v })),
        s.avvisi ? el("div", { style: "display:grid;gap:10px" },
          sel("Solo variazioni di almeno", s.soglia, [[0, "Qualsiasi variazione"], [1, "1%"], [3, "3%"], [5, "5%"], [10, "10%"], [20, "20%"]], v => salva({ soglia: +v })),
          ck("Anche le nuove promo", s.avvisiPromo, v => salva({ avvisiPromo: v })),
          txt("Solo per questi prodotti, produttori o marchi", s.filtro, "Vuoto = tutti. Es.: gorgonzola, Galbani", v => salva({ filtro: v })),
          txt("Ignora queste insegne", s.escludi, "Es. la vostra insegna", v => salva({ escludi: v }))) : null,
        el("span", { class: "small muted" }, `Confronta le rilevazioni degli ultimi ${NT_GIORNI_AVVISI} giorni con la visita precedente nello stesso punto vendita.`))),
    el("div", { class: "row" },
      ntSistemaDisponibile()
        ? ck("Mostra anche come notifiche del sistema", sistemaOn, async v => {
          if (v && !(await ntChiediPermesso())) { toast("Permesso negato: abilitale nelle impostazioni del sistema"); render(); return; }
          lsSet("ril-notifiche-sistema", v);
          if (v) { ntCalcola().forEach(x => ntMostrate.add(x.id)); ntSalvaSet("ril-notifiche-mostrate", ntMostrate); toast("Da ora le notifiche nuove compaiono anche sullo schermo"); }
          render(); })
        : null,
      el("span", { class: "small muted" }, iphone
        ? "Su iPhone le notifiche si vedono aprendo l'app (campanella)."
        : "Le notifiche del sistema compaiono mentre l'app è aperta, anche in secondo piano. Ogni dispositivo si attiva a parte.")));
}

/* ---------- aggancio all'app ---------- */
{
  const vAcc = viewAccount, rnd = render;
  viewAccount = function () {
    const out = vAcc(), i = out.findIndex(n => n?.classList?.contains("acc-grid"));
    out.splice(i < 0 ? out.length : i + 1, 0, pannelloNotifiche());
    return out;
  };
  render = function () { rnd(); ntCampanella(); ntAggiorna(); };
}
(async () => {
  await ready; if (!caps.db) return;
  for (const id of lsGet("ril-notifiche-lette") || []) ntLette.add(id);
  for (const id of lsGet("ril-notifiche-mostrate") || []) ntMostrate.add(id);
  caps.db.collection("config").onSnapshot(snap => { for (const d of snap.docs) if (d.id === "notifiche") ntCfg = d.data(); ntAggiorna(); }, () => {});
  ntCampanella(); ntAggiorna();
  setInterval(ntAggiorna, 10 * 60 * 1000); // nuovo giorno, ora del promemoria, report del lunedì
  document.addEventListener("visibilitychange", () => { if (document.visibilityState === "visible") ntAggiorna(); });
})();
