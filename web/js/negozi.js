"use strict";
/* ---------- vista Punti vendita ---------- */
const FREQ = [["", "Nessuna"], ["7", "Ogni settimana"], ["14", "Ogni 2 settimane"], ["30", "Ogni mese"], ["60", "Ogni 2 mesi"], ["90", "Ogni 3 mesi"]];
let calMonth = todayISO().slice(0, 7), calDay = null, negQ = "";
const addDays = (iso, n) => { const d = new Date(Date.parse(iso) + n * 864e5); return d.toISOString().slice(0, 10); };
function storeList() {
  const m = new Map();
  for (const a of archive) { const k = storeKey(a.catena, a.luogo); let s = m.get(k); if (!s) m.set(k, s = { k, catena: chainOf(a.catena), luogo: tidy(a.luogo), visite: [] }); s.visite.push(a); }
  for (const c of negozi.voci || []) { const k = storeKey(c.catena, c.luogo); if (!m.has(k)) m.set(k, { k, catena: tidy(c.catena), luogo: tidy(c.luogo), visite: [] }); }
  for (const s of m.values()) {
    s.visite.sort((a, b) => (b.data || "").localeCompare(a.data || ""));
    s.ultima = s.visite[0]?.data || null;
    s.cfg = (negozi.voci || []).find(c => storeKey(c.catena, c.luogo) === s.k) || null;
    const ogni = num(s.cfg?.ogni), pross = s.cfg?.prossima || null;
    s.due = pross && (!s.ultima || pross > s.ultima) ? pross : ogni && s.ultima ? addDays(s.ultima, ogni) : ogni && !s.ultima ? todayISO() : null;
  }
  return [...m.values()].sort((a, b) => a.catena.localeCompare(b.catena) || a.luogo.localeCompare(b.luogo));
}
function dueList() { const lim = addDays(todayISO(), 7); return storeList().filter(s => s.due && s.due <= lim).sort((a, b) => a.due.localeCompare(b.due)); }
function dueText(due) {
  const d = daysBetween(todayISO(), due);
  return d < 0 ? { c: "bad", t: `In ritardo di ${-d} gg` } : d === 0 ? { c: "warn", t: "Da fare oggi" } : { c: "info", t: d === 1 ? "Domani" : `Tra ${d} gg · ${itDate(due)}` };
}
function setStoreCfg(s, patch) {
  const v = negozi.voci || (negozi.voci = []);
  let c = v.find(x => storeKey(x.catena, x.luogo) === s.k);
  if (!c) v.push(c = { catena: s.catena, luogo: s.luogo });
  Object.assign(c, patch); for (const k of Object.keys(c)) if (c[k] === null || c[k] === "") delete c[k];
  saveNegozi(); render();
}
function startAt(s) {
  if ((draft.righe.length || photos.length) && (nz(draft.catena) !== nz(s.catena) || nz(draft.luogo) !== nz(s.luogo))) { toast("Hai già una rilevazione in corso: salvala o ricomincia prima"); location.hash = "rileva"; return; }
  draft.catena = s.catena; draft.luogo = s.luogo; draft.data = todayISO(); saveDraft(); location.hash = "rileva";
}
function viewNegozi() {
  if (archiveState === "nodb") return [el("h1", null, "Punti vendita"), el("div", { class: "note warn", text: "L'archivio non è disponibile: controlla di aver fatto l'accesso." })];
  const list = storeList(), due = dueList();
  const out = [el("div", { style: "display:grid;gap:4px" }, el("h1", null, "Punti vendita"), el("span", { class: "small muted" }, `${list.length} punti vendita rilevati. Imposta ogni quanto visitarli per avere i promemoria.`))];
  out.push(el("section", { class: "panel", "aria-labelledby": "due-h" }, el("h2", { id: "due-h" }, "Da rilevare nei prossimi 7 giorni"),
    due.length ? el("div", { class: "list", role: "list" }, ...due.map(s => { const t = dueText(s.due); return el("div", { class: "item static", role: "listitem" },
      el("span", { class: "it-main" }, el("span", { class: "t" }, `${s.catena} · ${s.luogo}`), el("span", { class: "small muted" }, s.ultima ? "Ultima visita " + itDate(s.ultima) : "Mai visitato")),
      el("span", { class: "r" }, el("span", { class: "pill " + t.c, text: t.t }), el("button", { class: "soft", onclick: () => startAt(s) }, "Inizia"))); }))
      : el("p", { class: "small muted", style: "margin:0" }, (negozi.voci || []).some(c => c.ogni || c.prossima) ? "Nessun punto vendita da rilevare questa settimana." : "Nessun promemoria ancora: scegli una frequenza o una data di prossima visita nell'elenco qui sotto.")));
  out.push(calendar(list));
  const words = negQ.toLowerCase().split(/\s+/).filter(Boolean);
  const shown = list.filter(s => words.every(w => (s.catena + " " + s.luogo).toLowerCase().includes(w)));
  const search = el("input", { id: "negq", type: "search", placeholder: "Cerca insegna o città…", "aria-label": "Cerca punto vendita", value: negQ,
    oninput: e => { negQ = e.target.value; clearTimeout(viewNegozi.t); viewNegozi.t = setTimeout(() => { render(); const i = $("#negq"); i.focus(); i.setSelectionRange(negQ.length, negQ.length); }, 250); } });
  out.push(el("section", { class: "panel", "aria-labelledby": "all-h" }, el("div", { class: "row" }, el("h2", { id: "all-h" }, "Tutti i punti vendita")), search,
    el("div", { class: "stores" }, ...shown.map(s => { const k = storeKey(s.catena, s.luogo), fq = FREQ.find(([v]) => v && String(s.cfg?.ogni || "") === v); return el("details", { class: "store", open: negAperti.has(k), ontoggle: e => { e.target.open ? negAperti.add(k) : negAperti.delete(k); } },
      el("summary", { class: "st-h" }, el("span", { class: "it-main" }, el("span", { class: "t" }, `${s.catena} · ${s.luogo}`),
        el("span", { class: "small muted" }, [s.visite.length ? `${s.visite.length} ${s.visite.length === 1 ? "visita" : "visite"} · ultima ${itDate(s.ultima)}` : "nessuna visita", fq ? fq[1].toLowerCase() : null, s.cfg?.prossima ? "prossima " + itDate(s.cfg.prossima) : null].filter(Boolean).join(" · "))),
        el("span", { class: "r" }, s.due ? el("span", { class: "pill " + dueText(s.due).c, text: dueText(s.due).t }) : null, el("span", { class: "chev", "aria-hidden": "true" }, "›"))),
      el("div", { class: "st-f" },
        el("label", { class: "f" }, "Frequenza", el("select", { onchange: e => setStoreCfg(s, { ogni: e.target.value ? +e.target.value : null }) }, ...FREQ.map(([v, l]) => el("option", { value: v, selected: String(s.cfg?.ogni || "") === v }, l)))),
        el("label", { class: "f" }, "Prossima visita", el("input", { type: "date", value: s.cfg?.prossima || "", onchange: e => setStoreCfg(s, { prossima: e.target.value || null }) })),
        el("div", { class: "st-b" }, el("button", { class: "soft", onclick: () => startAt(s) }, "Inizia"),
          s.visite.length ? el("button", { class: "ghost", onclick: () => { openId = s.visite[0].id; location.hash = "archivio"; } }, "Apri l'ultima") : null))); }))));
  return out;
}
const negAperti = new Set();
function calendar(list) {
  const [y, m] = calMonth.split("-").map(Number), first = new Date(Date.UTC(y, m - 1, 1)), days = new Date(Date.UTC(y, m, 0)).getUTCDate();
  const lead = (first.getUTCDay() + 6) % 7, today = todayISO();
  const ev = new Map(), add = (d, e) => { if (!d || !d.startsWith(calMonth)) return; if (!ev.has(d)) ev.set(d, []); ev.get(d).push(e); };
  for (const s of list) { for (const v of s.visite) add(v.data, { kind: "done", s, v }); if (s.due) add(s.due < today ? today : s.due, { kind: "plan", s, late: s.due < today }); }
  const cells = [];
  for (let i = 0; i < lead; i++) cells.push(el("div", { class: "cd empty", "aria-hidden": "true" }));
  for (let d = 1; d <= days; d++) {
    const iso = `${calMonth}-${String(d).padStart(2, "0")}`, es = ev.get(iso) || [], done = es.filter(e => e.kind === "done"), plan = es.filter(e => e.kind === "plan");
    const lab = `${d} ${monthLabel(calMonth)}: ${done.length} visite fatte, ${plan.length} da fare`;
    cells.push(el("button", { class: "cd" + (iso === today ? " today" : "") + (iso === calDay ? " sel" : ""), "aria-label": lab, onclick: () => { calDay = calDay === iso ? null : iso; render(); } },
      el("span", { class: "dn" }, d),
      el("span", { class: "evs" }, ...done.slice(0, 2).map(e => el("span", { class: "ev done" }, e.s.catena.split(" ")[0] + " " + e.s.luogo)), ...plan.slice(0, 2).map(e => el("span", { class: "ev plan" + (e.late ? " late" : "") }, e.s.catena.split(" ")[0] + " " + e.s.luogo)),
        es.length > 4 ? el("span", { class: "ev more" }, "+" + (es.length - 4)) : null),
      el("span", { class: "dots", "aria-hidden": "true" }, ...done.slice(0, 3).map(() => el("i", { class: "done" })), ...plan.slice(0, 3).map(e => el("i", { class: "plan" + (e.late ? " late" : "") })))));
  }
  const selEv = calDay && calDay.startsWith(calMonth) ? (ev.get(calDay) || []) : null;
  return el("section", { class: "panel", "aria-labelledby": "cal-h" },
    el("div", { class: "row" }, el("h2", { id: "cal-h" }, "Calendario visite"),
      el("div", { class: "row", style: "margin-left:auto;gap:4px" },
        el("button", { class: "icon", "aria-label": "Mese precedente", onclick: () => { calMonth = monthAdd(calMonth, -1); calDay = null; render(); } }, "‹"),
        el("span", { class: "calm" }, monthLabel(calMonth)),
        el("button", { class: "icon", "aria-label": "Mese successivo", onclick: () => { calMonth = monthAdd(calMonth, 1); calDay = null; render(); } }, "›"),
        calMonth !== today.slice(0, 7) ? el("button", { class: "ghost", onclick: () => { calMonth = today.slice(0, 7); calDay = null; render(); } }, "Oggi") : null)),
    el("div", { class: "cal" }, ...["lun", "mar", "mer", "gio", "ven", "sab", "dom"].map(d => el("div", { class: "cw" }, d)), ...cells),
    el("div", { class: "row small muted", style: "gap:14px" }, el("span", null, el("i", { class: "lg done" }), " visita fatta"), el("span", null, el("i", { class: "lg plan" }), " da fare"), el("span", null, el("i", { class: "lg plan late" }), " in ritardo")),
    selEv ? el("div", { class: "list" }, el("h3", null, itDate(calDay)), ...(selEv.length ? selEv.map(e => e.kind === "done"
      ? el("button", { class: "item", onclick: () => { openId = e.v.id; location.hash = "archivio"; } }, el("span", { class: "it-main" }, el("span", { class: "t" }, `${e.s.catena} · ${e.s.luogo}`), el("span", { class: "small muted" }, `Visita fatta · ${(e.v.righe || []).length} referenze`)), el("span", { class: "chev", "aria-hidden": "true" }, "›"))
      : el("div", { class: "item static" }, el("span", { class: "it-main" }, el("span", { class: "t" }, `${e.s.catena} · ${e.s.luogo}`), el("span", { class: "small muted" }, e.late ? dueText(e.s.due).t : "Visita da fare")), el("span", { class: "r" }, el("button", { class: "soft", onclick: () => startAt(e.s) }, "Inizia"))))
      : [el("div", { class: "small muted" }, "Niente in questo giorno.")])) : null);
}

/* ---------- vista Impostazioni: anagrafica prodotti ---------- */
let prodQ = "", prodOpen = null;
function usage() { const m = new Map(); for (const a of archive) for (const r of a.righe || []) { const c = canon(r.prodotto); m.set(c, (m.get(c) || 0) + 1); } return m; }
function viewImpostazioni() {
  const use = usage(), voci = nomi.voci || [];
  const unmapped = [...new Set(archive.flatMap(a => (a.righe || []).map(r => tidy(r.prodotto))).filter(n => n && !findStd(n)))].sort((a, b) => a.localeCompare(b, "it"));
  const words = prodQ.toLowerCase().split(/\s+/).filter(Boolean);
  const shown = voci.filter(v => words.every(w => (v.nome + " " + (v.alias || []).join(" ")).toLowerCase().includes(w)));
  const search = el("input", { id: "prodq", type: "search", placeholder: "Cerca un nome o un'eccezione…", "aria-label": "Cerca in anagrafica", value: prodQ,
    oninput: e => { prodQ = e.target.value; clearTimeout(viewImpostazioni.t); viewImpostazioni.t = setTimeout(() => { render(); const i = $("#prodq"); i.focus(); i.setSelectionRange(prodQ.length, prodQ.length); }, 250); } });
  const nEcc = voci.reduce((s, v) => s + (v.alias || []).length, 0);
  const out = [el("div", { style: "display:grid;gap:4px" }, el("h1", null, "Prodotti"), el("span", { class: "small muted" }, "Anagrafica prodotti condivisa: vale per tutte le rilevazioni, su PC e telefono."))];
  if (unmapped.length) out.push(el("section", { class: "panel" }, el("h2", null, `Nomi da sistemare (${unmapped.length})`),
    el("p", { class: "small muted", style: "margin:0" }, "Compaiono nelle rilevazioni ma non sono in anagrafica. Aggiungili come nuovi oppure collegali a un nome standard: diventano un'eccezione."),
    el("div", { class: "list" }, ...unmapped.slice(0, 50).map(n => el("div", { class: "item static" }, el("span", { class: "t" }, n),
      el("span", { class: "r" }, el("button", { class: "soft", onclick: () => { nomi.voci.push({ nome: n, alias: [] }); saveNomi(); render(); } }, "Aggiungi"),
        el("select", { "aria-label": "Collega " + n + " a", style: "width:auto;max-width:220px", onchange: e => { if (e.target.value) { addAlias(e.target.value, n); render(); } } },
          el("option", { value: "" }, "Collega a…"), ...(suggestName(n) ? [el("option", { value: suggestName(n) }, "★ " + suggestName(n))] : []), ...voci.map(v => el("option", { value: v.nome }, v.nome)))))))));
  const dop = doppioni(voci, use);
  if (dop.length) out.push(el("details", { class: "panel dop", open: dopAperto, ontoggle: e => { dopAperto = e.target.open; } },
    el("summary", null, el("h2", null, `Possibili doppioni (${dop.length})`), el("span", { class: "small muted" }, "Nomi quasi uguali: uniscili e il secondo diventa un'eccezione del primo.")),
    el("div", { class: "list" }, ...dop.slice(0, 40).map(([a, b]) => el("div", { class: "item static" },
      el("span", { class: "it-main" }, el("span", { class: "t" }, a.nome), el("span", { class: "small muted" }, `e "${b.nome}" (${use.get(b.nome) || 0} prezzi)`)),
      el("span", { class: "r" }, el("button", { class: "soft", onclick: () => { a.alias = [...new Set([...(a.alias || []), b.nome, ...(b.alias || [])])]; nomi.voci = voci.filter(x => x !== b); saveNomi(); toast(`"${b.nome}" ora è un'eccezione di ${a.nome}`, { label: "Annulla", fn: () => { a.alias = a.alias.filter(x => x !== b.nome && !(b.alias || []).includes(x)); nomi.voci.push(b); saveNomi(); render(); } }); render(); } }, "Unisci"),
        el("button", { class: "ghost", onclick: () => { dopIgnora.add(a.nome + "|" + b.nome); lsSet("dopIgnora", [...dopIgnora]); render(); } }, "Sono diversi")))))));
  const tutti = prodTutti || words.length;
  const elenco = tutti ? shown : [...shown].sort((x, y) => (use.get(y.nome) || 0) - (use.get(x.nome) || 0) || x.nome.localeCompare(y.nome, "it")).slice(0, 30);
  out.push(el("section", { class: "panel", "aria-labelledby": "an-h" },
    el("div", { style: "display:grid;gap:4px" }, el("h2", { id: "an-h" }, "Anagrafica"),
      el("span", { class: "small muted" }, `${voci.length} nomi standard · ${nEcc} eccezioni · ${Object.keys(eanMap).length} codici EAN. Le eccezioni sono i modi diversi in cui lo stesso prodotto è stato scritto: l'app li riporta al nome standard in analisi e nelle nuove rilevazioni.`)),
    el("div", { class: "row" }, search, tidy(prodQ) && !findStd(prodQ) ? el("button", { class: "soft", onclick: () => { const n = tidy(prodQ); nomi.voci.push({ nome: n, alias: [] }); prodOpen = n; prodQ = ""; saveNomi(); render(); } }, `+ Aggiungi "${tidy(prodQ)}"`) : null),
    !tutti ? el("h3", null, "I 30 più rilevati") : null,
    el("div", { class: "plist" }, ...elenco.slice(0, 200).map(v => prodRow(v, use, voci))),
    !tutti && shown.length > 30 ? el("div", null, el("button", { class: "soft", onclick: () => { prodTutti = true; render(); } }, `Mostra tutti i ${shown.length} nomi in ordine alfabetico`)) : null,
    tutti && elenco.length > 200 ? el("div", { class: "small muted" }, `Mostrati 200 nomi su ${elenco.length}: affina la ricerca.`) : null));
  return out;
}
let prodTutti = false, dopAperto = false;
const dopIgnora = new Set(lsGet("dopIgnora") || []);
/* nomi quasi uguali: stesse parole a meno di articoli, preposizioni e finale singolare/plurale (arancina / arancini al ...) */
function doppioni(voci, use) {
  const VUOTE = new Set(["al", "alla", "allo", "ai", "agli", "alle", "e", "di", "del", "della", "dei", "con", "in", "a", "il", "la", "lo"]);
  const chiave = n => nz(n).replace(/[^a-z0-9àèéìòù% ]/g, " ").split(" ").filter(w => w && !VUOTE.has(w)).map(w => w.length > 3 ? w.replace(/[aeiou]$/, "") : w).sort().join(" ");
  const gruppi = new Map();
  for (const v of voci) { const k = chiave(v.nome); if (!k) continue; if (!gruppi.has(k)) gruppi.set(k, []); gruppi.get(k).push(v); }
  const out = [];
  for (const g of gruppi.values()) if (g.length > 1) {
    g.sort((x, y) => (use.get(y.nome) || 0) - (use.get(x.nome) || 0) || x.nome.length - y.nome.length);
    for (const b of g.slice(1)) if (!dopIgnora.has(g[0].nome + "|" + b.nome)) out.push([g[0], b]);
  }
  return out;
}

function prodRow(v, use, voci) {
  const open = prodOpen === v.nome;
  const head = el("button", { class: "prow", "aria-expanded": open ? "true" : "false", onclick: () => { prodOpen = open ? null : v.nome; render(); } },
    el("span", { class: "t" }, v.nome), el("span", { class: "small muted", style: "white-space:nowrap" }, (n => `${n} ${n === 1 ? "prezzo" : "prezzi"}`)(use.get(v.nome) || 0)),
    (v.alias || []).length ? el("span", { class: "pill info", text: (v.alias || []).length + (v.alias.length === 1 ? " eccezione" : " eccezioni") }) : null, el("span", { class: "chev", "aria-hidden": "true" }, open ? "▾" : "›"));
  if (!open) return el("div", { class: "pwrap" }, head);
  const nameIn = el("input", { value: v.nome, "aria-label": "Nome standard" }), aliasIn = el("input", { placeholder: "Aggiungi un altro modo di scriverlo…", "aria-label": "Nuova eccezione" });
  const body = el("div", { class: "pedit" },
    el("div", { class: "g2" },
      el("label", { class: "f full" }, "Nome standard", nameIn),
      el("label", { class: "f" }, "IVA", el("select", { onchange: e => { v.iva = e.target.value ? +e.target.value : undefined; if (v.iva === undefined) delete v.iva; saveNomi(); } }, el("option", { value: "" }, "—"), ...[0.04, 0.1, 0.22].map(x => el("option", { value: x, selected: v.iva === x }, Math.round(x * 100) + "%")))),
      el("label", { class: "f" }, "Unisci a un altro nome", el("select", { onchange: e => { const t = voci.find(x => x.nome === e.target.value); if (!t) return; t.alias = [...new Set([...(t.alias || []), v.nome, ...(v.alias || [])])]; nomi.voci = voci.filter(x => x !== v); prodOpen = t.nome; saveNomi(); toast(`"${v.nome}" ora è un'eccezione di ${t.nome}`); render(); } },
        el("option", { value: "" }, "Scegli…"), ...voci.filter(x => x !== v).map(x => el("option", { value: x.nome }, x.nome))))),
    el("div", { class: "f" }, "Eccezioni (altri modi in cui è scritto)",
      el("div", { class: "chips" }, ...(v.alias || []).map(a => el("span", { class: "chip" }, a, el("button", { class: "x", "aria-label": "Togli " + a, onclick: () => { v.alias = v.alias.filter(x => x !== a); saveNomi(); render(); } }, "✕"))),
        !(v.alias || []).length ? el("span", { class: "small muted" }, "Nessuna") : null)),
    el("div", { class: "row" }, aliasIn, el("button", { onclick: () => { const a = tidy(aliasIn.value); if (!a) return; const other = findStd(a); if (other && other !== v.nome) return toast(`"${a}" è già collegato a ${other}`); addAlias(v.nome, a); render(); } }, "Aggiungi")),
    el("div", { class: "row" },
      el("button", { class: "primary", onclick: () => { const n = tidy(nameIn.value); if (!n || n === v.nome) return; const other = findStd(n); if (other && other !== v.nome) return toast(`Esiste già: ${other}. Usa "Unisci".`); v.alias = [...new Set([...(v.alias || []), v.nome])].filter(x => nz(x) !== nz(n)); v.nome = n; prodOpen = n; saveNomi(); toast("Nome aggiornato: il vecchio nome resta come eccezione"); render(); } }, "Salva nome"),
      el("button", { class: "ghost danger", onclick: () => { nomi.voci = voci.filter(x => x !== v); prodOpen = null; saveNomi(); toast(`"${v.nome}" tolto dall'anagrafica`, { label: "Annulla", fn: () => { nomi.voci.push(v); saveNomi(); render(); } }); render(); } }, "Togli dall'anagrafica")));
  return el("div", { class: "pwrap open" }, head, body);
}
