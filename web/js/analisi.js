"use strict";
/* ---------- confronto con la visita precedente nello stesso punto vendita ---------- */
function prevVisit(ril) {
  const k = storeKey(ril.catena, ril.luogo);
  let best = null;
  for (const a of archive) if (a.id !== ril.id && storeKey(a.catena, a.luogo) === k && (a.data || "") < (ril.data || "") && (!best || a.data > best.data)) best = a;
  return best;
}
const diffCache = new Map();
function diffVisit(ril) {
  const prev = prevVisit(ril); if (!prev) return null;
  const ck = ril.id + "|" + (ril.aggiornata || "") + "|" + prev.id + "|" + (prev.aggiornata || "") + "|" + nomi.voci.length;
  if (ril.id && diffCache.has(ck)) return diffCache.get(ck);
  const mapOf = rows => { const m = new Map(); for (const r of rows || []) { const k = refKey(r); if (!m.has(k)) m.set(k, r); } return m; };
  const a = mapOf(prev.righe), b = mapOf(ril.righe);
  const out = { prev, su: [], giu: [], promoNuove: [], promoFinite: [], spariti: [], nuovi: [] };
  for (const [k, r] of b) {
    const o = a.get(k); if (!o) { out.nuovi.push(r); continue; }
    const p0 = num(o.prezzo), p1 = num(r.prezzo);
    if (p0 && p1 != null && Math.abs(p1 - p0) >= 0.01) (p1 > p0 ? out.su : out.giu).push({ r, o, d: (p1 - p0) / p0 });
    const pr0 = num(o.prezzo_promo) != null, pr1 = num(r.prezzo_promo) != null;
    if (pr1 && !pr0) out.promoNuove.push({ r, o }); if (pr0 && !pr1) out.promoFinite.push({ r, o });
  }
  out.parziale = b.size < a.size * 0.5;
  if (!out.parziale) for (const [k, o] of a) if (!b.has(k)) out.spariti.push(o);
  out.su.sort((x, y) => y.d - x.d); out.giu.sort((x, y) => x.d - y.d);
  if (ril.id) diffCache.set(ck, out);
  return out;
}
const pctS = d => (d > 0 ? "+" : "−") + Math.abs(d * 100).toLocaleString("it-IT", { maximumFractionDigits: 1 }) + "%";
const prodLabel = r => [canon(r.prodotto), r.peso ? r.peso + " g" : null, r.produttore, r.marchio && r.marchio !== r.produttore ? r.marchio : null].filter(Boolean).join(" · ");
function alertsPanel(ril) {
  const d = diffVisit(ril);
  if (!d) return el("div", { class: "note small hide-fs" }, "Prima rilevazione in questo punto vendita: non c'è una visita precedente da confrontare.");
  const groups = [
    ["su", "bad", "▲", "prezzi aumentati", x => `${prodLabel(x.r)}: ${fmt(num(x.o.prezzo))} → ${fmt(num(x.r.prezzo))} € (${pctS(x.d)})`],
    ["giu", "ok", "▼", "prezzi diminuiti", x => `${prodLabel(x.r)}: ${fmt(num(x.o.prezzo))} → ${fmt(num(x.r.prezzo))} € (${pctS(x.d)})`],
    ["promoNuove", "info", "%", "nuove promo", x => `${prodLabel(x.r)}: ${fmt(num(x.r.prezzo))} → ${fmt(num(x.r.prezzo_promo))} €${x.r.promo_testo ? " · " + x.r.promo_testo : ""}`],
    ["promoFinite", "neutral", "", "promo finite", x => `${prodLabel(x.r)}: era in promo a ${fmt(num(x.o.prezzo_promo))} €, ora ${fmt(num(x.r.prezzo))} €`],
    ["spariti", "warn", "−", "non più trovati", x => `${prodLabel(x)}: ultimo prezzo ${fmt(num(x.prezzo))} €`],
    ["nuovi", "info", "+", "nuovi prodotti", x => `${prodLabel(x)}: ${fmt(num(x.prezzo))} €`],
  ].filter(g => d[g[0]].length);
  const box = el("section", { class: "alerts hide-fs", "aria-label": "Avvisi rispetto alla visita precedente" },
    el("div", { class: "small muted" }, `Rispetto alla visita del ${itDate(d.prev.data)}${d.parziale ? " (questa rilevazione ha meno della metà dei prodotti: non segnalo quelli mancanti)" : ""}`, el("button", { class: "linkbtn", onclick: () => { openId = d.prev.id; render(); scrollTo(0, 0); } }, "apri")));
  if (!groups.length) { box.append(el("div", { class: "small" }, "Nessuna differenza: stessi prodotti e stessi prezzi.")); return box; }
  box.append(el("div", { class: "agrid" }, ...groups.map(([k, c, ic, lab, line]) => el("details", { class: "ag " + c },
    el("summary", null, el("b", null, (ic ? ic + " " : "") + d[k].length), " " + lab),
    el("ul", null, ...d[k].slice(0, 80).map(x => el("li", null, line(x))), d[k].length > 80 ? el("li", { class: "muted" }, `…e altri ${d[k].length - 80}`) : null)))));
  return box;
}

/* ---------- grafici ---------- */
const PAL = { light: ["#257de0", "#f47230", "#00b894", "#f2a600", "#ee7fac", "#008a17", "#6a4ce2"], dark: ["#338ced", "#e76624", "#00a888", "#d28e05", "#e24d8b", "#0aac23", "#9887ef"] };
const isDark = () => { const t = document.documentElement.dataset.theme; return t === "dark" || (t !== "light" && matchMedia("(prefers-color-scheme: dark)").matches); };
let charts = [];
function killCharts() { charts.forEach(c => { try { c.destroy(); } catch {} }); charts = []; }
function chartTheme(print) {
  if (print) return { text: "#5a6a77", fg: "#13202b", grid: "#e3e8ed", axis: "#c2c9d0", surface: "#ffffff", pal: PAL.light, gray: "#8a97a3", up: "#f47230", down: "#257de0" };
  const cs = getComputedStyle(document.documentElement), v = k => cs.getPropertyValue(k).trim(), d = isDark();
  return { text: v("--muted"), fg: v("--fg"), grid: d ? "#24313d" : "#e7ecf0", axis: d ? "#3a4a58" : "#c2c9d0", surface: v("--surface"), pal: d ? PAL.dark : PAL.light, gray: d ? "#6f7f8c" : "#8a97a3", up: d ? "#e76624" : "#f47230", down: d ? "#338ced" : "#257de0" };
}
/* colore fisso per insegna: segue l'insegna, non la posizione nel grafico */
function chainColor(c, th) {
  const rank = [...archive.reduce((m, a) => m.set(chainOf(a.catena), (m.get(chainOf(a.catena)) || 0) + 1), new Map())].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).map(x => x[0]);
  const i = rank.indexOf(chainOf(c)); return i >= 0 && i < th.pal.length ? th.pal[i] : th.gray;
}
const FONT = "'IBM Plex Sans', system-ui, sans-serif";
const barLabels = { id: "barLabels", afterDatasetsDraw(ch, _a, o) {
  if (!o || !o.fmt) return; const { ctx } = ch; ctx.save(); ctx.font = "600 12px " + FONT; ctx.fillStyle = o.color; ctx.textBaseline = "middle";
  ch.getDatasetMeta(0).data.forEach((b, i) => { const v = ch.data.datasets[0].data[i]; const t = o.fmt(v, i); const neg = (o.signed ? v : 1) < 0; ctx.textAlign = neg ? "right" : "left"; ctx.fillText(t, b.x + (neg ? -6 : 6), b.y); });
  ctx.restore(); } };
function baseScales(th) {
  const tick = { color: th.text, font: { family: FONT, size: 12 } };
  return { tick, grid: { color: th.grid, drawTicks: false }, border: { color: th.axis } };
}
/* indice: barre divergenti attorno a 100 (sotto = più conveniente) */
function indexChart(canvas, idx, print) {
  const th = chartTheme(print), b = baseScales(th);
  const vals = idx.map(x => +(x.indice - 100).toFixed(1)), lim = Math.max(5, Math.ceil(Math.max(...vals.map(Math.abs)) / 5) * 5 + 5);
  return new Chart(canvas, {
    type: "bar", plugins: [barLabels],
    data: { labels: idx.map(x => x.catena), datasets: [{ data: vals, backgroundColor: vals.map(v => v <= 0 ? th.down : th.up), borderRadius: 4, borderSkipped: false, barThickness: 16 }] },
    options: { indexAxis: "y", responsive: !print, maintainAspectRatio: false, animation: false, devicePixelRatio: print ? 1.5 : undefined,
      layout: { padding: { right: 8, left: 8 } },
      scales: { x: { min: -lim, max: lim, ticks: { ...b.tick, callback: v => (v > 0 ? "+" : "") + v + "%" }, grid: { ...b.grid, color: ctx => ctx.tick.value === 0 ? th.axis : th.grid, lineWidth: ctx => ctx.tick.value === 0 ? 1.5 : 1 }, border: { display: false } },
        y: { ticks: { ...b.tick, color: th.fg }, grid: { display: false }, border: { display: false } } },
      plugins: { legend: { display: false }, barLabels: { color: th.fg, signed: true, fmt: (v, i) => fmt(idx[i].indice, 1) },
        tooltip: { callbacks: { label: c => { const x = idx[c.dataIndex]; return ` Indice ${fmt(x.indice, 1)} su ${x.n} prodotti confrontati`; } } } } } });
}
function promoChart(canvas, rows, print) {
  const th = chartTheme(print), b = baseScales(th);
  return new Chart(canvas, {
    type: "bar", plugins: [barLabels],
    data: { labels: rows.map(x => x.catena), datasets: [{ data: rows.map(x => +(x.quota * 100).toFixed(1)), backgroundColor: th.pal[0], borderRadius: 4, borderSkipped: false, barThickness: 16 }] },
    options: { indexAxis: "y", responsive: !print, maintainAspectRatio: false, animation: false,
      scales: { x: { min: 0, suggestedMax: Math.max(10, ...rows.map(x => x.quota * 100)) * 1.15, ticks: { ...b.tick, callback: v => v + "%" }, grid: b.grid, border: { display: false } }, y: { ticks: { ...b.tick, color: th.fg }, grid: { display: false }, border: { display: false } } },
      plugins: { legend: { display: false }, barLabels: { color: th.fg, fmt: v => fmt(v, 0) + "%" },
        tooltip: { callbacks: { label: c => { const x = rows[c.dataIndex]; return ` ${x.promo} referenze in promo su ${x.tot}`; } } } } } });
}
function trendChart(canvas, series, print) {
  const th = chartTheme(print), b = baseScales(th);
  const shapes = ["triangle", "rect", "rectRot", "crossRot", "star", "rectRounded"]; let gi = 0;
  const ds = series.map(s => { const col = chainColor(s.catena, th), gray = col === th.gray; return { label: s.catena, data: s.pts, borderColor: col, backgroundColor: col, borderWidth: 2, pointRadius: gray ? 5 : 4, pointHoverRadius: 7, pointStyle: gray ? shapes[gi++ % shapes.length] : "circle", pointBorderColor: gray ? col : th.surface, pointBorderWidth: gray ? 1 : 2, tension: 0, borderDash: gray ? [5, 4] : undefined }; });
  const xs = series.flatMap(s => s.pts.map(p => p.x)), pad = 3 * 864e5;
  return new Chart(canvas, {
    type: "line", data: { datasets: ds },
    options: { responsive: !print, maintainAspectRatio: false, animation: false, parsing: false,
      interaction: { mode: "nearest", intersect: false },
      scales: { x: { type: "linear", min: Math.min(...xs) - pad, max: Math.max(...xs) + pad, ticks: { ...b.tick, maxTicksLimit: 7, callback: v => new Date(v).toLocaleDateString("it-IT", { day: "2-digit", month: "short" }) }, grid: { display: false }, border: b.border },
        y: { ticks: { ...b.tick, callback: v => fmt(v) + " €" }, grid: b.grid, border: { display: false }, grace: "10%" } },
      plugins: { legend: { display: ds.length > 1, position: "top", align: "start", labels: { color: th.fg, usePointStyle: true, boxWidth: 8, boxHeight: 8, font: { family: FONT, size: 12 } } },
        tooltip: { callbacks: { title: it => new Date(it[0].parsed.x).toLocaleDateString("it-IT"), label: c => { const p = c.raw; return ` ${c.dataset.label} ${p.luogo}: ${fmt(p.y)} €${p.promo != null ? " (promo " + fmt(p.promo) + " €)" : ""}`; } } } } } });
}

/* ---------- calcoli per l'analisi ---------- */
const PERIODI = [["3m", "Ultimi 3 mesi", 3], ["6m", "Ultimi 6 mesi", 6], ["12m", "Ultimo anno", 12], ["tutto", "Tutto", 0]];
function monthAdd(ym, n) { const [y, m] = ym.split("-").map(Number); const d = new Date(Date.UTC(y, m - 1 + n, 1)); return d.toISOString().slice(0, 7); }
const monthLabel = ym => { const [y, m] = ym.split("-").map(Number); return new Date(Date.UTC(y, m - 1, 1)).toLocaleDateString("it-IT", { month: "long", year: "numeric", timeZone: "UTC" }); };
function inPeriod(per) { const p = PERIODI.find(x => x[0] === per) || PERIODI[1]; if (!p[2]) return archive.slice(); const from = monthAdd(todayISO().slice(0, 7), -(p[2] - 1)) + "-01"; return archive.filter(a => (a.data || "") >= from); }
function convenience(rils) {
  const last = new Map();
  for (const a of rils) for (const r of a.righe || []) {
    const p = num(r.prezzo); if (p == null || p <= 0) continue;
    const k = refKey(r); let m = last.get(k); if (!m) last.set(k, m = new Map());
    const c = chainOf(a.catena), o = m.get(c); if (!o || (a.data || "") > o.data) m.set(c, { p, data: a.data || "" });
  }
  const acc = new Map();
  for (const m of last.values()) {
    if (m.size < 2) continue;
    const ps = [...m.values()].map(x => x.p), avg = ps.reduce((s, x) => s + x, 0) / ps.length;
    for (const [c, x] of m) { const o = acc.get(c) || { s: 0, n: 0 }; o.s += Math.log(x.p / avg); o.n++; acc.set(c, o); }
  }
  return [...acc].map(([c, o]) => ({ catena: c, indice: 100 * Math.exp(o.s / o.n), n: o.n })).filter(x => x.n >= 3).sort((a, b) => a.indice - b.indice);
}
function promoShare(rils) {
  const m = new Map();
  for (const a of rils) for (const r of a.righe || []) { const c = chainOf(a.catena), o = m.get(c) || { catena: c, tot: 0, promo: 0 }; o.tot++; if (num(r.prezzo_promo) != null) o.promo++; m.set(c, o); }
  return [...m.values()].filter(x => x.tot >= 10).map(x => ({ ...x, quota: x.promo / x.tot })).sort((a, b) => b.quota - a.quota);
}
function productGroups(words) {
  const g = new Map();
  for (const a of archive) for (const r of a.righe || []) {
    const s = [canon(r.prodotto), r.prodotto, r.produttore, r.marchio, a.catena, a.luogo].join(" ").toLowerCase();
    if (!words.every(w => s.includes(w))) continue;
    const k = refKey(r); let o = g.get(k); if (!o) g.set(k, o = { k, label: prodLabel(r), obs: [], catene: new Set() });
    o.obs.push({ a, r }); o.catene.add(chainOf(a.catena));
  }
  return [...g.values()].sort((x, y) => y.catene.size - x.catene.size || y.obs.length - x.obs.length || x.label.localeCompare(y.label));
}
function seriesOf(group) {
  const m = new Map();
  for (const { a, r } of group.obs) { const p = num(r.prezzo); if (p == null || !a.data) continue; const c = chainOf(a.catena); if (!m.has(c)) m.set(c, []); m.get(c).push({ x: Date.parse(a.data), y: p, promo: num(r.prezzo_promo), luogo: a.luogo }); }
  return [...m].map(([catena, pts]) => ({ catena, pts: pts.sort((a, b) => a.x - b.x) })).sort((a, b) => b.pts.length - a.pts.length);
}

/* ---------- vista Analisi ---------- */
let anTab = lsGet("anTab") || "panoramica", anPer = lsGet("anPer") || "6m", anSel = null, anMonth = null, anAll = false;
function seg(items, cur, onPick, label) {
  return el("div", { class: "seg", role: "group", "aria-label": label }, ...items.map(([v, l]) => el("button", { "aria-pressed": cur === v ? "true" : "false", onclick: () => onPick(v) }, l)));
}
function chartBox(title, sub, h, draw, table) {
  const cv = el("canvas", { role: "img", "aria-label": title });
  const box = el("section", { class: "panel" }, el("div", { style: "display:grid;gap:2px" }, el("h2", null, title), sub ? el("span", { class: "small muted" }, sub) : null),
    el("div", { class: "chartwrap", style: `height:${h}px` }, cv), table || null);
  requestAnimationFrame(() => { if (cv.isConnected && window.Chart) charts.push(draw(cv)); });
  return box;
}
function tableView(head, rows, numCols = []) {
  return el("details", { class: "tview" }, el("summary", null, "Vedi i dati in tabella"),
    el("div", { class: "tbl" }, el("table", null, el("thead", null, el("tr", null, ...head.map((h, i) => el("th", { class: numCols.includes(i) ? "num" : null }, h)))),
      el("tbody", null, ...rows.map(r => el("tr", null, ...r.map((c, i) => el("td", { class: numCols.includes(i) ? "num" : null }, c))))))));
}
function viewAnalisi() {
  if (!archive.length) return [el("h1", null, "Analisi"), el("div", { class: "muted", text: archiveState === "ok" ? "Qui compariranno grafici e confronti quando ci saranno rilevazioni salvate." : "Carico l'archivio…" })];
  const top = el("div", { class: "row" }, el("h1", null, "Analisi"),
    el("div", { style: "margin-left:auto" }, seg([["panoramica", "Panoramica"], ["prodotto", "Prodotto"], ["report", "Report"]], anTab, v => { anTab = v; lsSet("anTab", v); render(); }, "Sezione analisi")));
  if (anTab === "prodotto") return [top, ...anProdotto()];
  if (anTab === "report") return [top, ...anReport()];
  return [top, ...anPanoramica()];
}
function anPanoramica() {
  const rils = inPeriod(anPer), idx = convenience(rils), promo = promoShare(rils);
  const stores = new Set(rils.map(a => storeKey(a.catena, a.luogo))), chains = new Set(rils.map(a => chainOf(a.catena)));
  const righe = rils.reduce((s, a) => s + (a.righe || []).length, 0);
  const tile = (n, l) => el("div", { class: "kpi" }, el("b", null, n.toLocaleString("it-IT")), el("span", { class: "small muted" }, l));
  const filt = el("label", { class: "row small", style: "gap:8px" }, "Periodo", el("select", { style: "width:auto", onchange: e => { anPer = e.target.value; lsSet("anPer", anPer); render(); } }, ...PERIODI.map(([v, l]) => el("option", { value: v, selected: v === anPer }, l))));
  return [
    el("div", { class: "row" }, filt, el("span", { class: "small muted" }, rils.length ? `dal ${itDate(rils.map(a => a.data).sort()[0])} al ${itDate(rils.map(a => a.data).sort().at(-1))}` : "")),
    el("div", { class: "kpis" }, tile(rils.length, "rilevazioni"), tile(stores.size, "punti vendita"), tile(chains.size, "insegne"), tile(righe, "prezzi rilevati")),
    idx.length ? chartBox("Indice di convenienza per insegna", "100 = prezzo medio degli stessi prodotti nelle insegne che li vendono. Sotto 100 l'insegna è più conveniente. Prezzi a scaffale, promo escluse.", 46 + idx.length * 30, cv => indexChart(cv, idx),
      tableView(["Insegna", "Indice", "Prodotti confrontati"], idx.map(x => [x.catena, fmt(x.indice, 1), String(x.n)]), [1, 2]))
      : el("div", { class: "note" }, "Per l'indice di convenienza servono almeno 3 prodotti uguali rilevati in 2 o più insegne nel periodo. Prova un periodo più lungo."),
    promo.length ? chartBox("Referenze in promo per insegna", "Quota di prezzi rilevati con una promozione attiva, nel periodo.", 46 + promo.length * 30, cv => promoChart(cv, promo),
      tableView(["Insegna", "In promo", "Referenze", "Quota"], promo.map(x => [x.catena, String(x.promo), String(x.tot), fmt(x.quota * 100, 0) + "%"]), [1, 2, 3])) : null,
  ];
}
function anProdotto() {
  const words = q.toLowerCase().split(/\s+/).filter(Boolean);
  const search = el("input", { id: "q", type: "search", enterkeyhint: "search", "aria-label": "Cerca un prodotto", placeholder: "Cerca: gorgonzola dolce, Igor, Penny…", value: q,
    oninput: e => { q = e.target.value; lsSet(Backend.scope() + ":q", q); anSel = null; anAll = false; clearTimeout(anProdotto.t); anProdotto.t = setTimeout(() => { render(); const i = $("#q"); i.focus(); i.setSelectionRange(q.length, q.length); }, 250); } });
  const groups = words.length ? productGroups(words) : [];
  const sel = groups.find(g => g.k === anSel) || groups[0];
  const out = [el("div", { class: "panel" }, search,
    !words.length ? el("div", { class: "muted small" }, "Scrivi il nome di un prodotto, un produttore o un'insegna. Vedrai l'andamento del prezzo in ogni insegna e tutti i prezzi rilevati.")
      : !groups.length ? el("div", { class: "muted small" }, "Nessun prodotto corrisponde alla ricerca.")
      : el("div", { class: "glist", role: "list" }, ...groups.slice(0, anAll ? 120 : 12).map(g => el("button", { class: "gitem", role: "listitem", "aria-pressed": g === sel ? "true" : "false", onclick: () => { anSel = g.k; render(); } },
          el("span", { class: "t" }, g.label), el("span", { class: "small muted" }, `${g.obs.length} ${g.obs.length === 1 ? "prezzo" : "prezzi"} · ${g.catene.size} ${g.catene.size === 1 ? "insegna" : "insegne"}`)))),
    groups.length > 12 && !anAll ? el("div", null, el("button", { class: "ghost", onclick: () => { anAll = true; render(); } }, `Mostra tutti i ${groups.length} prodotti trovati`)) : groups.length > 120 ? el("div", { class: "small muted" }, `Mostrati 120 prodotti su ${groups.length}: affina la ricerca.`) : null)];
  if (sel) {
    const series = seriesOf(sel), obs = sel.obs.slice().sort((x, y) => (y.a.data || "").localeCompare(x.a.data || ""));
    const ps = obs.map(o => num(o.r.prezzo)).filter(v => v != null), mn = Math.min(...ps), mx = Math.max(...ps);
    out.push(chartBox(sel.label, `Prezzo a scaffale nel tempo, una linea per insegna${ps.length > 1 ? ` · da ${fmt(mn)} a ${fmt(mx)} €` : ""}.`, isMobile() ? 260 : 320, cv => trendChart(cv, series),
      el("div", { class: "tbl" }, el("table", null,
        el("thead", null, el("tr", null, ...["Data", "Insegna", "Luogo", "€/pz", "Promo", "€/kg"].map((h, i) => el("th", { class: i >= 3 ? "num" : null }, h)))),
        el("tbody", null, ...obs.slice(0, 300).map(({ a, r }) => el("tr", null, el("td", { class: "mono" }, itDate(a.data)), el("td", null, a.catena), el("td", null, a.luogo),
          el("td", { class: "num" }, el("span", { class: ps.length > 1 && num(r.prezzo) === mn ? "pill ok" : ps.length > 1 && num(r.prezzo) === mx ? "pill bad" : null, text: fmt(num(r.prezzo)) })),
          el("td", { class: "num" }, fmt(num(r.prezzo_promo))), el("td", { class: "num" }, fmt(perKg(r))))))))));
  }
  return out;
}
function monthsAvail() { return [...new Set(archive.map(a => (a.data || "").slice(0, 7)).filter(Boolean))].sort().reverse(); }
/* dati del report di un mese, o di un periodo qualsiasi { da, a } (report settimanale delle notifiche) */
function monthData(ym, per) {
  const da = per?.da || ym + "-01", fine = per?.a || ym + "-31";
  const vis = archive.filter(a => (a.data || "") >= da && (a.data || "") <= fine).sort((a, b) => a.data.localeCompare(b.data) || a.catena.localeCompare(b.catena));
  const win = archive.filter(a => (a.data || "") >= monthAdd(fine.slice(0, 7), -2) + "-01" && (a.data || "") <= fine);
  const diffs = vis.map(a => ({ a, d: diffVisit(a) }));
  const changes = diffs.flatMap(({ a, d }) => d ? [...d.su, ...d.giu].map(x => ({ a, ...x })) : []).sort((x, y) => Math.abs(y.d) - Math.abs(x.d));
  const promos = diffs.flatMap(({ a, d }) => d ? d.promoNuove.map(x => ({ a, ...x })) : []);
  return { vis, win, diffs, changes, promos, idx: convenience(win), promo: promoShare(vis) };
}
function anReport() {
  const ms = monthsAvail(); if (!anMonth || !ms.includes(anMonth)) anMonth = ms[0];
  const m = monthData(anMonth), stores = new Set(m.vis.map(a => storeKey(a.catena, a.luogo)));
  const li = (n, t) => el("li", null, el("b", null, n.toLocaleString("it-IT")), " " + t);
  return [el("section", { class: "panel" },
    el("div", { class: "row" }, el("h2", null, "Report mensile in PDF"),
      el("select", { style: "width:auto;margin-left:auto", "aria-label": "Mese", onchange: e => { anMonth = e.target.value; render(); } }, ...ms.map(x => el("option", { value: x, selected: x === anMonth }, monthLabel(x))))),
    el("ul", { class: "obs" }, li(m.vis.length, "rilevazioni in " + stores.size + " punti vendita"), li(m.changes.length, "variazioni di prezzo rispetto alla visita precedente"), li(m.promos.length, "nuove promo"), li(m.idx.length, "insegne nell'indice di convenienza (ultimi 3 mesi)")),
    el("p", { class: "small muted", style: "margin:0" }, "Il report contiene: riepilogo del mese, indice di convenienza per insegna con grafico, elenco delle rilevazioni, variazioni di prezzo principali e nuove promo."),
    el("div", { class: "row" }, el("button", { class: "primary", onclick: async () => { const b = await buildReportPdf(anMonth); if (b) save(`Report rilevazioni ${anMonth}.pdf`, b); } }, "Scarica report PDF")))];
}
async function chartImage(draw, w, h) {
  if (!window.Chart) return null;
  const cv = document.createElement("canvas"); cv.width = w; cv.height = h; cv.style.cssText = `position:fixed;left:-9999px;top:0;width:${w}px;height:${h}px`;
  document.body.append(cv); const ch = draw(cv); ch.resize(w, h); ch.update("none");
  const url = cv.toDataURL("image/png"); ch.destroy(); cv.remove(); return url;
}
async function buildReportPdf(ym, per) {
  if (!window.jspdf) { toast("Libreria PDF non caricata, ricarica la pagina"); return null; }
  const { jsPDF } = window.jspdf, doc = new jsPDF({ unit: "mm", format: "a4" }), m = monthData(ym, per);
  const etichetta = per?.etichetta || monthLabel(ym);
  const W = 210, L = 14, blue = [31, 78, 140];
  const h2 = (t, y) => { doc.setFont("helvetica", "bold"); doc.setFontSize(12); doc.setTextColor(20); doc.text(t, L, y); return y + 3; };
  const note = (t, y) => { doc.setFont("helvetica", "normal"); doc.setFontSize(8.5); doc.setTextColor(100); const ls = doc.splitTextToSize(t, W - 2 * L); doc.text(ls, L, y); return y + ls.length * 3.6 + 1; };
  doc.setFont("helvetica", "bold"); doc.setFontSize(18); doc.setTextColor(20); doc.text("Report rilevazioni prezzi", L, 20);
  doc.setFontSize(12); doc.setTextColor(...blue); doc.text(etichetta.replace(/^./, c => c.toUpperCase()), L, 27);
  const stores = new Set(m.vis.map(a => storeKey(a.catena, a.luogo))), righe = m.vis.reduce((s, a) => s + (a.righe || []).length, 0);
  doc.setFont("helvetica", "normal"); doc.setFontSize(10); doc.setTextColor(80);
  doc.text(`${m.vis.length} rilevazioni · ${stores.size} punti vendita · ${righe} prezzi rilevati · ${m.changes.length} variazioni di prezzo · ${m.promos.length} nuove promo`, L, 34);
  let y = 44;
  y = h2("Indice di convenienza per insegna", y);
  y = note(`${per ? `Ultimi 3 mesi fino al ${itDate(per.a)}` : `Ultimi 3 mesi (${monthLabel(monthAdd(ym, -2))} – ${monthLabel(ym)})`}. 100 = prezzo medio degli stessi prodotti nelle insegne che li vendono; sotto 100 l'insegna è più conveniente. Prezzi a scaffale, promo escluse.`, y + 2);
  if (m.idx.length) {
    const ih = Math.min(110, 18 + m.idx.length * 9);
    const img = await chartImage(cv => indexChart(cv, m.idx, true), 1100, Math.round(ih * 1100 / (W - 2 * L)));
    if (img) { doc.addImage(img, "PNG", L, y, W - 2 * L, ih, undefined, "FAST"); y += ih + 2; }
    doc.autoTable({ startY: y, margin: { left: L, right: L }, styles: { fontSize: 8.5, cellPadding: 1.4 }, headStyles: { fillColor: blue },
      head: [["Insegna", "Indice", "Prodotti confrontati"]], body: m.idx.map(x => [x.catena, fmt(x.indice, 1), x.n]), columnStyles: { 1: { halign: "right" }, 2: { halign: "right" } } });
    y = doc.lastAutoTable.finalY + 8;
  } else y = note("Dati insufficienti: servono almeno 3 prodotti uguali rilevati in 2 o più insegne.", y) + 4;
  if (y > 240) { doc.addPage(); y = 18; }
  y = h2(per ? "Rilevazioni del periodo" : "Rilevazioni del mese", y);
  doc.autoTable({ startY: y + 1, margin: { left: L, right: L }, styles: { fontSize: 8.5, cellPadding: 1.4 }, headStyles: { fillColor: blue },
    head: [["Data", "Insegna", "Luogo", "Referenze", "Promo", "Prezzi su", "Prezzi giù", "Confronto con"]],
    body: m.diffs.map(({ a, d }) => [itDate(a.data), a.catena, a.luogo, (a.righe || []).length, summary(a).promo, d ? d.su.length : "–", d ? d.giu.length : "–", d ? itDate(d.prev.data) : "prima visita"]),
    columnStyles: { 3: { halign: "right" }, 4: { halign: "right" }, 5: { halign: "right" }, 6: { halign: "right" } } });
  y = doc.lastAutoTable.finalY + 8; if (y > 250) { doc.addPage(); y = 18; }
  y = h2("Variazioni di prezzo principali", y);
  if (m.changes.length) doc.autoTable({ startY: y + 1, margin: { left: L, right: L }, styles: { fontSize: 8, cellPadding: 1.3 }, headStyles: { fillColor: blue },
    head: [["Data", "Punto vendita", "Prodotto", "Prima €", "Ora €", "Var."]],
    body: m.changes.slice(0, 30).map(x => [itDate(x.a.data), `${x.a.catena} ${x.a.luogo}`, prodLabel(x.r), fmt(num(x.o.prezzo)), fmt(num(x.r.prezzo)), pctS(x.d).replace("−", "-")]),
    columnStyles: { 3: { halign: "right" }, 4: { halign: "right" }, 5: { halign: "right" } } });
  else note("Nessuna variazione rispetto alle visite precedenti.", y + 2);
  y = (m.changes.length ? doc.lastAutoTable.finalY : y + 6) + 8; if (y > 250) { doc.addPage(); y = 18; }
  y = h2("Nuove promo", y);
  if (m.promos.length) doc.autoTable({ startY: y + 1, margin: { left: L, right: L }, styles: { fontSize: 8, cellPadding: 1.3 }, headStyles: { fillColor: blue },
    head: [["Data", "Punto vendita", "Prodotto", "Prezzo €", "Promo €", "Promo"]],
    body: m.promos.slice(0, 40).map(x => [itDate(x.a.data), `${x.a.catena} ${x.a.luogo}`, prodLabel(x.r), fmt(num(x.r.prezzo)), fmt(num(x.r.prezzo_promo)), x.r.promo_testo || ""]),
    columnStyles: { 3: { halign: "right" }, 4: { halign: "right" } } });
  else note("Nessuna nuova promo rispetto alle visite precedenti.", y + 2);
  const n = doc.getNumberOfPages();
  for (let i = 1; i <= n; i++) { doc.setPage(i); doc.setFont("helvetica", "normal"); doc.setFontSize(8); doc.setTextColor(140); doc.text(`Rilevazioni Scaffale · ${etichetta} · pagina ${i} di ${n}`, L, 290); }
  return new Blob([doc.output("arraybuffer")]);
}
