/* Rilevazioni Scaffale - giri di visita pianificati ed email automatiche.
   - Giri (pagina Punti vendita): un giorno + l'elenco ordinato dei punti vendita da visitare,
     con percorso su Google Maps e evento per il calendario del telefono. Salvati in config/giri.
     Le tappe diventano la "prossima visita" del punto vendita: calendario, promemoria e badge le vedono.
   - Email automatiche (Impostazioni): promemoria, report PDF/Excel, avvisi prezzi. Le invia la funzione
     server "automatismi" in base al documento config/automatismi.
   Usa le funzioni dell'app (el, render, storeList, negozi, archive, ...): va caricato dopo lo script principale. */

const EMAIL_ATTIVE = false;
let giri = { voci: [] }, automatismi = null, giroEd = null, giroDel = null, giroAperto = null, statoEmail = null, provaInCorso = null;
const AUTO_DEF = { destinatari: [], ora: 7, promemoria: "no", reportSettimanale: false, giornoReport: 1, reportMensile: false, formati: ["pdf", "xlsx"], avvisi: false, soglia: 5, avvisiPromo: true, filtro: "", escludi: "" };
const GG = ["lunedì", "martedì", "mercoledì", "giovedì", "venerdì", "sabato", "domenica"];
const giornoDi = iso => GG[(new Date(iso + "T12:00:00Z").getUTCDay() + 6) % 7];

(() => {
  const st = document.createElement("style");
  st.textContent = `
.giro{border:1px solid var(--line);border-radius:8px;padding:10px 12px;display:grid;gap:8px}
.giro.past{opacity:.7}
.giro ol{margin:0;padding-left:22px;display:grid;gap:6px}
.giro ol li{padding-left:2px}
.tappa{display:flex;gap:8px;align-items:center;flex-wrap:wrap}
.tappa .t{flex:1;min-width:140px}
.tappe-ed{display:grid;gap:6px;margin:0;padding:0;list-style:none;counter-reset:t;text-transform:none;letter-spacing:0;font-weight:400;font-size:.95rem;color:var(--fg)}
.tappe-ed li{display:flex;gap:6px;align-items:center;border:1px solid var(--line);border-radius:8px;padding:6px 6px 6px 10px;counter-increment:t}
.tappe-ed li::before{content:counter(t);font-weight:700;color:var(--accent);min-width:1.2em}
.tappe-ed li .t{flex:1;min-width:0}
.tappe-ed button{padding:4px 9px;min-height:36px}
.ck{display:flex;gap:8px;align-items:center;font-size:.95rem;color:var(--fg);text-transform:none;letter-spacing:0;font-weight:400}
.ck input{width:auto;min-height:0;margin:0}
.em-grid{display:grid;gap:14px;grid-template-columns:repeat(auto-fit,minmax(260px,1fr));align-items:start}
.em-add input{flex:1;min-width:200px;width:auto}
.em-ora{max-width:280px}
.em-box{display:grid;gap:10px;align-content:start;border:1px solid var(--line);border-radius:8px;padding:12px}
.em-box h3{margin:0;font-size:1rem}`;
  document.head.append(st);
})();

/* ---------- dati ---------- */
(async () => {
  await ready; if (!caps.db) return;
  caps.db.collection("config").onSnapshot(snap => {
    for (const d of snap.docs) { if (d.id === "giri") giri = { voci: [], ...d.data() }; if (d.id === "automatismi") automatismi = d.data(); }
    renderSafe();
  }, () => {});
  render();
})();
async function saveGiri() {
  await ready; if (!caps.db) return;
  giri.voci.sort((a, b) => a.data.localeCompare(b.data));
  try { await caps.db.collection("config").doc("giri").set(JSON.parse(JSON.stringify({ voci: giri.voci, aggiornato: new Date().toISOString() }))); }
  catch { toast("Giro non salvato, riprova"); }
}
const cfgNegozio = t => (negozi.voci || []).find(c => storeKey(c.catena, c.luogo) === storeKey(t.catena, t.luogo)) || null;
const coord = t => { const c = cfgNegozio(t); return c && c.lat != null && c.lon != null ? { lat: c.lat, lon: c.lon } : null; };
const tappaFatta = (g, t) => archive.some(a => storeKey(a.catena, a.luogo) === storeKey(t.catena, t.luogo) && (a.data || "") >= g.data);

/* la tappa diventa la prossima visita del punto vendita (e la si toglie se il giro cambia) */
function aggiornaProssime(vecchio, nuovo) {
  const v = negozi.voci || (negozi.voci = []);
  for (const t of vecchio?.tappe || []) {
    const c = cfgNegozio(t);
    if (c && c.prossima === vecchio.data && !(nuovo && nuovo.data === vecchio.data && nuovo.tappe.some(x => storeKey(x.catena, x.luogo) === storeKey(t.catena, t.luogo)))) delete c.prossima;
  }
  for (const t of nuovo?.tappe || []) {
    let c = cfgNegozio(t);
    if (!c) v.push(c = { catena: tidy(t.catena), luogo: tidy(t.luogo) });
    c.prossima = nuovo.data;
  }
  saveNegozi();
}

/* ---------- percorso, distanze, calendario ---------- */
function linkPercorso(tappe) {
  const p = tappe.map(t => { const c = coord(t); return c ? `${c.lat},${c.lon}` : `${tidy(t.catena)} ${tidy(t.luogo)}`; });
  if (!p.length) return null;
  const e = encodeURIComponent;
  return `https://www.google.com/maps/dir/?api=1&travelmode=driving&destination=${e(p[p.length - 1])}` + (p.length > 1 ? `&waypoints=${e(p.slice(0, -1).join("|"))}` : "");
}
/* nell'app per computer i link si aprono nel browser predefinito */
function apriLink(url) {
  const op = window.__TAURI__?.opener;
  if (op?.openUrl) op.openUrl(url).catch(() => window.open(url, "_blank", "noopener")); else window.open(url, "_blank", "noopener");
}
function kmLinea(tappe) {
  let m = 0, prev = null;
  for (const t of tappe) { const c = coord(t); if (!c) return null; if (prev) m += distM(prev, c); prev = c; }
  return m / 1000;
}
/* ordina le tappe: ogni volta la più vicina alla precedente. Senza coordinate restano in fondo. */
function ordinaTappe(tappe, partenza) {
  const conC = tappe.filter(coord), senza = tappe.filter(t => !coord(t));
  if (conC.length < 2) return { tappe, senza: senza.length };
  const out = []; let cur = partenza || coord(conC[0]); const resto = [...conC];
  while (resto.length) {
    let bi = 0, bd = Infinity;
    resto.forEach((t, i) => { const d = distM(cur, coord(t)); if (d < bd) { bd = d; bi = i; } });
    const t = resto.splice(bi, 1)[0]; out.push(t); cur = coord(t);
  }
  return { tappe: [...out, ...senza], senza: senza.length };
}
function icsGiro(g) {
  const d = g.data.replace(/-/g, ""), d2 = addDays(g.data, 1).replace(/-/g, "");
  const esc = s => String(s).replace(/\\/g, "\\\\").replace(/[,;]/g, m => "\\" + m).replace(/\n/g, "\\n");
  const desc = g.tappe.map((t, i) => `${i + 1}. ${tidy(t.catena)} · ${tidy(t.luogo)}`).join("\n") + (g.note ? "\n\n" + g.note : "");
  const url = linkPercorso(g.tappe);
  const fold = l => { const out = []; while (l.length > 74) { out.push(l.slice(0, 74)); l = " " + l.slice(74); } out.push(l); return out.join("\r\n"); };
  return ["BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//Rilevazioni Scaffale//IT", "CALSCALE:GREGORIAN", "BEGIN:VEVENT",
    `UID:giro-${g.id}@rilevazioni-scaffale`, `DTSTAMP:${new Date().toISOString().replace(/[-:]/g, "").slice(0, 15)}Z`,
    `DTSTART;VALUE=DATE:${d}`, `DTEND;VALUE=DATE:${d2}`, `SUMMARY:${esc((g.nome || "Giro di visita") + ` (${g.tappe.length} tappe)`)}`,
    `DESCRIPTION:${esc(desc + (url ? "\n\nPercorso: " + url : ""))}`, url ? `URL:${url}` : null,
    "BEGIN:VALARM", "ACTION:DISPLAY", "DESCRIPTION:Giro di visita", "TRIGGER:-PT15H", "END:VALARM",
    "END:VEVENT", "END:VCALENDAR"].filter(Boolean).map(fold).join("\r\n") + "\r\n";
}

/* ---------- pannello Giri (pagina Punti vendita) ---------- */
function pannelloGiri(list) {
  const oggi = todayISO();
  const prossimi = (giri.voci || []).filter(g => g.data >= addDays(oggi, -7)).sort((a, b) => a.data.localeCompare(b.data));
  const sec = el("section", { class: "panel", "aria-labelledby": "giri-h" },
    el("div", { class: "row" }, el("h2", { id: "giri-h" }, "Giri di visita"),
      !giroEd ? el("button", { class: "primary", style: "margin-left:auto", onclick: () => { giroEd = { id: null, data: addDays(oggi, 1), nome: "", note: "", tappe: [] }; render(); } }, "Pianifica un giro") : null));
  if (giroEd) { sec.append(editorGiro(list)); return sec; }
  if (!prossimi.length) {
    sec.append(el("p", { class: "small muted", style: "margin:0" }, "Organizza in anticipo le visite di una giornata: scegli i punti vendita, l'app li mette nell'ordine più comodo e ti prepara il percorso e il promemoria."));
    return sec;
  }
  for (const g of prossimi) {
    const fatte = g.tappe.filter(t => tappaFatta(g, t)).length, passato = g.data < oggi, aperto = giroAperto === g.id || (giroAperto == null && g === prossimi.find(x => x.data >= oggi));
    const km = kmLinea(g.tappe), url = linkPercorso(g.tappe);
    const stato = fatte === g.tappe.length ? el("span", { class: "pill ok", text: "Completato" }) : passato ? el("span", { class: "pill warn", text: `${g.tappe.length - fatte} non fatte` }) : g.data === oggi ? el("span", { class: "pill warn", text: "Oggi" }) : el("span", { class: "pill info", text: g.data === addDays(oggi, 1) ? "Domani" : `Tra ${daysBetween(oggi, g.data)} gg` });
    sec.append(el("div", { class: "giro" + (passato ? " past" : "") },
      el("button", { class: "item", style: "padding:0;border:0;background:none;text-align:left", "aria-expanded": aperto ? "true" : "false", onclick: () => { giroAperto = aperto ? "" : g.id; render(); } },
        el("span", { class: "it-main" }, el("span", { class: "t" }, `${giornoDi(g.data).replace(/^./, c => c.toUpperCase())} ${itDate(g.data)}${g.nome ? " · " + g.nome : ""}`),
          el("span", { class: "small muted" }, `${g.tappe.length} ${g.tappe.length === 1 ? "tappa" : "tappe"} · ${fatte} ${fatte === 1 ? "fatta" : "fatte"}${km ? ` · circa ${Math.round(km)} km in linea d'aria` : ""}`)),
        el("span", { class: "r" }, stato, el("span", { class: "chev", "aria-hidden": "true" }, aperto ? "▾" : "›"))),
      aperto ? el("ol", null, ...g.tappe.map(t => {
        const s = list.find(x => x.k === storeKey(t.catena, t.luogo)) || { catena: t.catena, luogo: t.luogo, k: storeKey(t.catena, t.luogo) }, ok = tappaFatta(g, t);
        return el("li", null, el("div", { class: "tappa" }, el("span", { class: "t" }, `${tidy(t.catena)} · ${tidy(t.luogo)}`),
          ok ? el("span", { class: "pill ok", text: "Fatta" }) : !passato ? el("button", { class: "soft", onclick: () => startAt(s) }, "Inizia") : null));
      })) : null,
      aperto && g.note ? el("div", { class: "small muted" }, g.note) : null,
      aperto ? el("div", { class: "row" },
        url ? el("button", { class: "soft", onclick: () => apriLink(url) }, "Apri il percorso") : null,
        el("button", { class: "ghost", onclick: () => save(`Giro ${g.data}.ics`, new Blob([icsGiro(g)], { type: "text/calendar" })) }, "Aggiungi al calendario"),
        el("button", { class: "ghost", onclick: () => { giroEd = JSON.parse(JSON.stringify(g)); render(); } }, "Modifica"),
        giroDel === g.id
          ? el("span", { class: "row" }, el("span", { class: "small" }, "Eliminare il giro?"), el("button", { class: "danger", onclick: () => { giri.voci = giri.voci.filter(x => x.id !== g.id); aggiornaProssime(g, null); giroDel = null; saveGiri(); toast("Giro eliminato"); render(); } }, "Sì, elimina"), el("button", { onclick: () => { giroDel = null; render(); } }, "No"))
          : el("button", { class: "ghost danger", onclick: () => { giroDel = g.id; render(); } }, "Elimina")) : null));
  }
  return sec;
}

function editorGiro(list) {
  const g = giroEd, scelti = new Set(g.tappe.map(t => storeKey(t.catena, t.luogo)));
  const daFare = list.filter(s => s.due && s.due <= g.data && !scelti.has(s.k)).sort((a, b) => a.due.localeCompare(b.due));
  const altri = list.filter(s => !scelti.has(s.k)).sort((a, b) => (a.due || "9").localeCompare(b.due || "9") || a.catena.localeCompare(b.catena));
  const add = s => { g.tappe.push({ catena: s.catena, luogo: s.luogo }); render(); };
  const sposta = (i, d) => { const t = g.tappe.splice(i, 1)[0]; g.tappe.splice(i + d, 0, t); render(); };
  const km = kmLinea(g.tappe), senzaC = g.tappe.filter(t => !coord(t)).length;
  const ordina = async daQui => {
    let p = null;
    if (daQui) { toast("Cerco la tua posizione…"); try { p = await conTimeout(posizione(), 10000); } catch { toast("Posizione non disponibile: parto dalla prima tappa"); } }
    const r = ordinaTappe(g.tappe, p); g.tappe = r.tappe; render();
    if (g.tappe.length > 1) toast(r.senza ? `Ordinate le tappe con posizione nota; ${r.senza} in fondo da sistemare a mano` : "Tappe in ordine di percorso");
  };
  return el("div", { style: "display:grid;gap:12px" },
    el("div", { class: "g2" },
      el("label", { class: "f" }, "Giorno", el("input", { type: "date", value: g.data, min: todayISO(), onchange: e => { g.data = e.target.value || g.data; render(); } })),
      el("label", { class: "f" }, "Nome (facoltativo)", el("input", { value: g.nome || "", placeholder: "Es. Torino ovest", oninput: e => { g.nome = e.target.value; } })),
      el("label", { class: "f full" }, "Note (facoltative)", el("input", { value: g.note || "", placeholder: "Es. al Carrefour chiedere del responsabile", oninput: e => { g.note = e.target.value; } }))),
    el("div", { class: "f" }, `Tappe (${g.tappe.length})`,
      g.tappe.length ? el("ol", { class: "tappe-ed" }, ...g.tappe.map((t, i) => el("li", null,
        el("span", { class: "t" }, `${tidy(t.catena)} · ${tidy(t.luogo)}`, !coord(t) ? el("span", { class: "small muted" }, " · posizione non nota") : null),
        el("button", { "aria-label": "Sposta su", disabled: i === 0, onclick: () => sposta(i, -1) }, "↑"),
        el("button", { "aria-label": "Sposta giù", disabled: i === g.tappe.length - 1, onclick: () => sposta(i, 1) }, "↓"),
        el("button", { "aria-label": "Togli dal giro", onclick: () => { g.tappe.splice(i, 1); render(); } }, "✕"))))
        : el("span", { class: "small muted", style: "text-transform:none;letter-spacing:0;font-weight:400" }, "Nessuna tappa: aggiungi i punti vendita qui sotto.")),
    el("div", { class: "row" },
      el("select", { "aria-label": "Aggiungi un punto vendita", style: "flex:1;min-width:200px", onchange: e => { const s = altri.find(x => x.k === e.target.value); if (s) add(s); } },
        el("option", { value: "" }, "Aggiungi un punto vendita…"),
        ...altri.map(s => el("option", { value: s.k }, `${s.catena} · ${s.luogo}${s.due ? " — " + (s.due < todayISO() ? "in ritardo" : "da rilevare il " + itDate(s.due)) : ""}`))),
      daFare.length ? el("button", { class: "soft", onclick: () => { for (const s of daFare) g.tappe.push({ catena: s.catena, luogo: s.luogo }); render(); } }, `+ ${daFare.length} da rilevare entro il ${itDate(g.data)}`) : null),
    g.tappe.length > 1 ? el("div", { class: "row" },
      el("button", { class: "soft", onclick: () => ordina(false) }, "Ordina per percorso"),
      navigator.geolocation ? el("button", { class: "ghost", onclick: () => ordina(true) }, "Ordina partendo da dove sono") : null,
      el("span", { class: "small muted" }, km ? `Circa ${Math.round(km)} km in linea d'aria tra le tappe` : senzaC ? `${senzaC} ${senzaC === 1 ? "tappa" : "tappe"} senza posizione: l'app la impara alla prima rilevazione fatta sul posto` : "")) : null,
    el("div", { class: "row end" },
      el("button", { onclick: () => { giroEd = null; render(); } }, "Annulla"),
      el("button", { class: "primary", disabled: !g.tappe.length, onclick: () => {
        const vecchio = g.id ? giri.voci.find(x => x.id === g.id) : null;
        const nuovo = { id: g.id || Date.now().toString(36), data: g.data, nome: tidy(g.nome), note: tidy(g.note), tappe: g.tappe };
        if (!nuovo.nome) delete nuovo.nome; if (!nuovo.note) delete nuovo.note;
        giri.voci = [...(giri.voci || []).filter(x => x.id !== nuovo.id), nuovo];
        aggiornaProssime(vecchio, nuovo); saveGiri(); giroEd = null; giroAperto = nuovo.id;
        toast(`Giro del ${itDate(nuovo.data)} salvato`); render();
      } }, g.id ? "Salva modifiche" : "Salva giro")));
}

/* ---------- pannello Email automatiche (Impostazioni) ---------- */
/* chiama la funzione server con il login in corso (sessione salvata da backend.js con la chiave "ril-auth") */
async function chiamaAutomatismi(body) {
  const cfg = window.RILEVAZIONI_CONFIG || {};
  let token = null; try { token = JSON.parse(localStorage.getItem("ril-auth"))?.access_token; } catch {}
  if (!token) throw new Error("Accesso scaduto: esci e rientra");
  const cliente = typeof Backend.cliente === "function" ? Backend.cliente() : null;
  let r;
  try {
    r = await fetch(cfg.supabaseUrl.replace(/\/$/, "") + "/functions/v1/automatismi", {
      method: "POST", headers: { "Content-Type": "application/json", Authorization: "Bearer " + token, apikey: cfg.supabaseAnonKey },
      body: JSON.stringify({ ...body, cliente_id: cliente?.id ?? null }),
    });
  } catch { throw new Error("Serve la connessione"); }
  let out = null; try { out = await r.json(); } catch {}
  if (!r.ok) throw new Error(out?.messaggio || (r.status === 404 ? "Funzione non ancora attiva sul server" : "Servizio non disponibile"));
  return out;
}

/* i pannelli si aggiungono alle pagine dell'app senza modificarle */
{
  const vNeg = viewNegozi, vAcc = viewAccount;
  viewNegozi = function () {
    const out = vNeg();
    if (archiveState === "nodb") return out;
    const i = out.findIndex(n => n?.getAttribute?.("aria-labelledby") === "cal-h");
    out.splice(i < 0 ? out.length : i, 0, pannelloGiri(storeList()));
    return out;
  };
  // email automatiche in pausa (dicembre 2026): al loro posto le notifiche dell'app (js/notifiche.js).
  // Per riattivarle: EMAIL_ATTIVE = true e configurare il server come in docs/GIRI-EMAIL.md.
  viewAccount = function () { return EMAIL_ATTIVE ? [...vAcc(), pannelloEmail()] : vAcc(); };
}
function pannelloEmail() {
  const s = { ...AUTO_DEF, ...(automatismi || {}) };
  // le cambia solo un responsabile (o un amministratore) del cliente in uso
  const puo = typeof Backend.puo === "function" ? Backend.puo("eliminare") : true;
  if (statoEmail === null) { statoEmail = false; chiamaAutomatismi({ azione: "stato" }).then(r => { statoEmail = r; render(); }).catch(e => { statoEmail = { errore: e?.message || "x" }; render(); }); }
  const salva = patch => {
    Object.assign(s, patch); automatismi = { ...s, appUrl: (window.RILEVAZIONI_CONFIG || {}).webAppUrl || "", aggiornato: new Date().toISOString() };
    caps.db?.collection("config").doc("automatismi").set(JSON.parse(JSON.stringify(automatismi))).catch(() => toast("Impostazioni email non salvate, riprova"));
    render();
  };
  const ck = (label, val, onch) => el("label", { class: "ck" }, el("input", { type: "checkbox", checked: !!val, disabled: !puo, onchange: e => onch(e.target.checked) }), label);
  const sel = (label, val, opts, onch) => el("label", { class: "f" }, label, el("select", { disabled: !puo, onchange: e => onch(e.target.value) }, ...opts.map(([v, l]) => el("option", { value: v, selected: String(val) === String(v) }, l))));
  const txt = (label, val, ph, onch) => el("label", { class: "f" }, label, el("input", { value: val, placeholder: ph, disabled: !puo, onchange: e => onch(tidy(e.target.value)) }));
  const nuova = el("input", { type: "email", placeholder: "nome@esempio.it", inputmode: "email", "aria-label": "Nuovo destinatario", disabled: !puo });
  const aggiungi = () => { const v = tidy(nuova.value).toLowerCase(); if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(v)) return toast("Scrivi un indirizzo email valido"); if (!s.destinatari.includes(v)) salva({ destinatari: [...s.destinatari, v] }); };
  const mia = (profilo && profilo.email) || accountEmail || "";
  const st = statoEmail;
  const esclusi = st && st.esclusi || [];
  const prova = async cosa => {
    provaInCorso = cosa; render();
    try { const r = await chiamaAutomatismi({ azione: "prova", cosa, impostazioni: s }); toast(r.inviata ? `Email di prova inviata a ${r.inviata}` : (r.messaggio || "Niente da inviare")); statoEmail = null; }
    catch (e) { toast(e?.message || "Prova non riuscita"); }
    provaInCorso = null; render();
  };
  const attivo = s.destinatari.length && (s.promemoria !== "no" || s.reportSettimanale || s.reportMensile || s.avvisi);
  return el("section", { class: "panel", "aria-labelledby": "em-h" },
    el("div", { class: "row" }, el("h2", { id: "em-h" }, "Email automatiche"),
      el("span", { class: "pill " + (st && st.configurato === false ? "warn" : attivo ? "ok" : "neutral"), style: "margin-left:auto", text: st && st.configurato === false ? "Servizio email da attivare" : attivo ? "Attive" : "Spente" })),
    el("p", { class: "small muted", style: "margin:0" }, "Il server manda da solo promemoria delle visite, report e avvisi sui prezzi, anche con l'app chiusa. Arrivano solo agli indirizzi qui sotto che sono anche utenti abilitati dell'app."),
    !puo ? el("div", { class: "note small" }, "Solo un responsabile può cambiare queste impostazioni.") : null,
    st && st.errore ? el("div", { class: "note warn small" }, "Non riesco a contattare il servizio delle email automatiche: la funzione \"automatismi\" non è ancora attiva sul server (vedi la guida, sezione Email automatiche).") : null,
    el("div", { class: "f" }, "Destinatari",
      el("div", { class: "chips" }, ...s.destinatari.map(a => el("span", { class: "chip" }, a, esclusi.includes(a) ? el("span", { class: "pill warn", title: "Non è un utente abilitato: non riceverà nulla" }, "non abilitato") : null,
        puo ? el("button", { class: "x", "aria-label": "Togli " + a, onclick: () => salva({ destinatari: s.destinatari.filter(x => x !== a) }) }, "✕") : null)),
        !s.destinatari.length ? el("span", { class: "small muted" }, "Nessuno") : null)),
    puo ? el("div", { class: "row em-add" }, nuova, el("button", { onclick: aggiungi }, "Aggiungi"),
      mia && !s.destinatari.includes(mia.toLowerCase()) ? el("button", { class: "soft", onclick: () => salva({ destinatari: [...s.destinatari, mia.toLowerCase()] }) }, "Aggiungi la mia email") : null) : null,
    el("div", { class: "em-grid" },
      el("div", { class: "em-box" }, el("h3", null, "Promemoria visite"),
        sel("Quando", s.promemoria, [["no", "Mai"], ["giorno", "Ogni mattina, se ci sono visite"], ["settimana", "Il lunedì, per tutta la settimana"], ["entrambi", "Lunedì la settimana, poi ogni mattina"]], v => salva({ promemoria: v })),
        el("span", { class: "small muted" }, "Elenca i giri in programma (con il percorso) e i punti vendita da rilevare secondo la frequenza scelta.")),
      el("div", { class: "em-box" }, el("h3", null, "Report"),
        ck("Ogni settimana", s.reportSettimanale, v => salva({ reportSettimanale: v })),
        s.reportSettimanale ? sel("Giorno di invio (settimana appena finita)", s.giornoReport, GG.map((g, i) => [i + 1, g.replace(/^./, c => c.toUpperCase())]), v => salva({ giornoReport: +v })) : null,
        ck("Ogni mese (il giorno 1, per il mese finito)", s.reportMensile, v => salva({ reportMensile: v })),
        el("div", { class: "row" }, ck("PDF", s.formati.includes("pdf"), v => salva({ formati: v ? [...new Set([...s.formati, "pdf"])] : s.formati.filter(x => x !== "pdf") })),
          ck("Excel", s.formati.includes("xlsx"), v => salva({ formati: v ? [...new Set([...s.formati, "xlsx"])] : s.formati.filter(x => x !== "xlsx") })))),
      el("div", { class: "em-box" }, el("h3", null, "Avvisi prezzi"),
        ck("Avvisami quando un prezzo cambia", s.avvisi, v => salva({ avvisi: v })),
        s.avvisi ? el("div", { style: "display:grid;gap:10px" },
          sel("Solo variazioni di almeno", s.soglia, [[0, "Qualsiasi variazione"], [1, "1%"], [3, "3%"], [5, "5%"], [10, "10%"], [20, "20%"]], v => salva({ soglia: +v })),
          ck("Anche le nuove promo", s.avvisiPromo, v => salva({ avvisiPromo: v })),
          txt("Solo per questi prodotti, produttori o marchi", s.filtro, "Vuoto = tutti. Es.: gorgonzola, Galbani", v => salva({ filtro: v })),
          txt("Ignora queste insegne", s.escludi, "Es. la vostra insegna", v => salva({ escludi: v }))) : null,
        el("span", { class: "small muted" }, "Confronta ogni nuova rilevazione con la visita precedente nello stesso punto vendita. Controllo ogni ora."))),
    el("div", { class: "em-ora" }, sel("Ora di invio di promemoria e report", s.ora, Array.from({ length: 16 }, (_, i) => [i + 6, `Alle ${i + 6}:00`]), v => salva({ ora: +v }))),
    el("div", { class: "row" }, el("span", { class: "small muted" }, "Prova: ricevi subito un esempio al tuo indirizzo."),
      ...[["promemoria", "Promemoria"], ["report", "Report"], ["avvisi", "Avvisi"]].map(([k, l]) => el("button", { class: "soft", disabled: !!provaInCorso, onclick: () => prova(k) }, provaInCorso === k ? "Invio…" : l))),
    st && st.invii && st.invii.length ? el("details", null, el("summary", { class: "small muted" }, "Ultimi invii"),
      el("ul", { class: "obs small" }, ...st.invii.map(x => el("li", null, `${new Date(x.quando).toLocaleString("it-IT", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" })} · ${x.tipo} · ${x.esito}`)))) : null);
}
