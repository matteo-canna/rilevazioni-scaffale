// Calcoli condivisi dalla funzione "automatismi": sono gli stessi dell'app (web/index.html),
// riscritti qui perché il server non ha l'interfaccia. Se cambi un calcolo nell'app
// (nomi standard, confronto con la visita precedente, indice di convenienza, Excel)
// aggiorna anche questo file.
// deno-lint-ignore-file no-explicit-any

export type Doc = any;

export const num = (v: unknown): number | null => {
  if (v == null || v === "") return null;
  const n = typeof v === "number" ? v : parseFloat(String(v).replace(/\s/g, "").replace(",", "."));
  return isFinite(n) ? n : null;
};
export const fmt = (v: number | null | undefined, d = 2) =>
  v == null ? "" : v.toLocaleString("it-IT", { minimumFractionDigits: d, maximumFractionDigits: d });
export const itDate = (iso?: string | null) => iso ? iso.split("-").reverse().join("/") : "";
export const nz = (s: unknown) => String(s ?? "").trim().replace(/\s+/g, " ").toLowerCase();
export const tidy = (s: unknown) => String(s ?? "").trim().replace(/\s+/g, " ");
const tokKey = (s: unknown) => [...new Set(nz(s).match(/[a-z0-9%àèéìòù]+/g) || [])].sort().join(" ");
export const storeKey = (c: unknown, l: unknown) => nz(c) + "|" + nz(l);
export const addDays = (iso: string, n: number) => new Date(Date.parse(iso) + n * 864e5).toISOString().slice(0, 10);
export const daysBetween = (a: string, b: string) => Math.round((Date.parse(b) - Date.parse(a)) / 864e5);
export function monthAdd(ym: string, n: number) {
  const [y, m] = ym.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1 + n, 1)).toISOString().slice(0, 7);
}
export const monthLabel = (ym: string) => {
  const [y, m] = ym.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, 1)).toLocaleDateString("it-IT", { month: "long", year: "numeric", timeZone: "UTC" });
};
export const pctS = (d: number) => (d > 0 ? "+" : "-") + Math.abs(d * 100).toLocaleString("it-IT", { maximumFractionDigits: 1 }) + "%";

/* ---------- data e ora italiane ---------- */
export function oraItalia(d = new Date()) {
  const p: Record<string, string> = {};
  for (const x of new Intl.DateTimeFormat("en-GB", {
    timeZone: "Europe/Rome", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", weekday: "short", hourCycle: "h23",
  }).formatToParts(d)) p[x.type] = x.value;
  return { oggi: `${p.year}-${p.month}-${p.day}`, ora: +p.hour, giorno: ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"].indexOf(p.weekday) + 1 };
}
export const GIORNI = ["", "lunedì", "martedì", "mercoledì", "giovedì", "venerdì", "sabato", "domenica"];
export const giornoSett = (iso: string) => GIORNI[((new Date(iso + "T12:00:00Z").getUTCDay() + 6) % 7) + 1];

/* ---------- archivio di un cliente ---------- */
export type Archivio = {
  rilevazioni: Doc[];          // con id e _agg (data di modifica sul server)
  nomi: Doc; negozi: Doc; giri: Doc; impostazioni: Doc;
};

export class Calcoli {
  aliasIdx = new Map<string, string>();
  tokIdx = new Map<string, string>();
  chainDisp = new Map<string, string>();
  constructor(public a: Archivio) {
    for (const v of a.nomi?.voci || []) {
      this.aliasIdx.set(nz(v.nome), v.nome);
      if (!this.tokIdx.has(tokKey(v.nome))) this.tokIdx.set(tokKey(v.nome), v.nome);
      for (const x of v.alias || []) this.aliasIdx.set(nz(x), v.nome);
    }
  }
  canon(name: unknown) {
    const n = name ? (this.aliasIdx.get(nz(name)) || this.tokIdx.get(tokKey(name))) : null;
    return n || tidy(name);
  }
  refKey(r: Doc) {
    return [nz(this.canon(r.prodotto)), num(r.peso) ?? "", nz(r.produttore), nz(r.marchio) === nz(r.produttore) ? "" : nz(r.marchio)].join("|");
  }
  chainOf(c: unknown) { const k = nz(c); if (!this.chainDisp.has(k)) this.chainDisp.set(k, tidy(c)); return this.chainDisp.get(k)!; }
  prodLabel(r: Doc) {
    return [this.canon(r.prodotto), r.peso ? r.peso + " g" : null, r.produttore, r.marchio && r.marchio !== r.produttore ? r.marchio : null].filter(Boolean).join(" · ");
  }

  prevVisit(ril: Doc) {
    const k = storeKey(ril.catena, ril.luogo);
    let best: Doc | null = null;
    for (const a of this.a.rilevazioni) {
      if (a.id !== ril.id && storeKey(a.catena, a.luogo) === k && (a.data || "") < (ril.data || "") && (!best || a.data > best.data)) best = a;
    }
    return best;
  }
  diffVisit(ril: Doc) {
    const prev = this.prevVisit(ril); if (!prev) return null;
    const mapOf = (rows: Doc[]) => { const m = new Map<string, Doc>(); for (const r of rows || []) { const k = this.refKey(r); if (!m.has(k)) m.set(k, r); } return m; };
    const a = mapOf(prev.righe), b = mapOf(ril.righe);
    const out = { prev, su: [] as Doc[], giu: [] as Doc[], promoNuove: [] as Doc[], promoFinite: [] as Doc[], nuovi: [] as Doc[] };
    for (const [k, r] of b) {
      const o = a.get(k); if (!o) { out.nuovi.push(r); continue; }
      const p0 = num(o.prezzo), p1 = num(r.prezzo);
      if (p0 && p1 != null && Math.abs(p1 - p0) >= 0.01) (p1 > p0 ? out.su : out.giu).push({ k, r, o, d: (p1 - p0) / p0 });
      const pr0 = num(o.prezzo_promo) != null, pr1 = num(r.prezzo_promo) != null;
      if (pr1 && !pr0) out.promoNuove.push({ k, r, o });
      if (pr0 && !pr1) out.promoFinite.push({ k, r, o });
    }
    out.su.sort((x, y) => y.d - x.d); out.giu.sort((x, y) => x.d - y.d);
    return out;
  }

  /* punti vendita con data della prossima visita (stessa regola della pagina Punti vendita) */
  storeList(oggi: string) {
    const m = new Map<string, Doc>();
    for (const a of this.a.rilevazioni) {
      const k = storeKey(a.catena, a.luogo); let s = m.get(k);
      if (!s) m.set(k, s = { k, catena: this.chainOf(a.catena), luogo: tidy(a.luogo), visite: [] });
      s.visite.push(a);
    }
    for (const c of this.a.negozi?.voci || []) { const k = storeKey(c.catena, c.luogo); if (!m.has(k)) m.set(k, { k, catena: tidy(c.catena), luogo: tidy(c.luogo), visite: [] }); }
    for (const s of m.values()) {
      s.visite.sort((a: Doc, b: Doc) => (b.data || "").localeCompare(a.data || ""));
      s.ultima = s.visite[0]?.data || null;
      s.cfg = (this.a.negozi?.voci || []).find((c: Doc) => storeKey(c.catena, c.luogo) === s.k) || null;
      const ogni = num(s.cfg?.ogni), pross = s.cfg?.prossima || null;
      s.due = pross && (!s.ultima || pross > s.ultima) ? pross : ogni && s.ultima ? addDays(s.ultima, ogni) : ogni && !s.ultima ? oggi : null;
    }
    return [...m.values()];
  }
  giriTra(da: string, a: string) {
    return (this.a.giri?.voci || []).filter((g: Doc) => g.data >= da && g.data <= a).sort((x: Doc, y: Doc) => x.data.localeCompare(y.data));
  }
  tappaFatta(g: Doc, t: Doc) {
    const k = storeKey(t.catena, t.luogo);
    return this.a.rilevazioni.some(r => storeKey(r.catena, r.luogo) === k && (r.data || "") >= g.data);
  }

  convenience(rils: Doc[]) {
    const last = new Map<string, Map<string, { p: number; data: string }>>();
    for (const a of rils) for (const r of a.righe || []) {
      const p = num(r.prezzo); if (p == null || p <= 0) continue;
      const k = this.refKey(r); let m = last.get(k); if (!m) last.set(k, m = new Map());
      const c = this.chainOf(a.catena), o = m.get(c); if (!o || (a.data || "") > o.data) m.set(c, { p, data: a.data || "" });
    }
    const acc = new Map<string, { s: number; n: number }>();
    for (const m of last.values()) {
      if (m.size < 2) continue;
      const ps = [...m.values()].map(x => x.p), avg = ps.reduce((s, x) => s + x, 0) / ps.length;
      for (const [c, x] of m) { const o = acc.get(c) || { s: 0, n: 0 }; o.s += Math.log(x.p / avg); o.n++; acc.set(c, o); }
    }
    return [...acc].map(([c, o]) => ({ catena: c, indice: 100 * Math.exp(o.s / o.n), n: o.n })).filter(x => x.n >= 3).sort((a, b) => a.indice - b.indice);
  }

  /* dati di un report per un periodo [da, a] */
  periodo(da: string, a: string) {
    const vis = this.a.rilevazioni.filter(r => (r.data || "") >= da && (r.data || "") <= a)
      .sort((x, y) => x.data.localeCompare(y.data) || String(x.catena).localeCompare(String(y.catena)));
    const win = this.a.rilevazioni.filter(r => (r.data || "") >= monthAdd(a.slice(0, 7), -2) + "-01" && (r.data || "") <= a);
    const diffs = vis.map(r => ({ a: r, d: this.diffVisit(r) }));
    const changes = diffs.flatMap(({ a, d }) => d ? [...d.su, ...d.giu].map(x => ({ a, ...x })) : []).sort((x, y) => Math.abs(y.d) - Math.abs(x.d));
    const promos = diffs.flatMap(({ a, d }) => d ? d.promoNuove.map(x => ({ a, ...x })) : []);
    return { da, a, vis, win, diffs, changes, promos, idx: this.convenience(win) };
  }
}

/* ---------- Excel: stesso formato di Rilevazioni.xlsx (24 colonne, formule) ---------- */
const HDR = ["Data","Catena","Luogo","Reparto","Prodotto","Peso","Produttore","Marchio o info","€/pz (ap)","€/pz promo (ap)","€/kg (ap)","€/kg promo (ap)","IVA","€/kg o pz (ac)","Margine (ac)","€/kg net net (ac)","Margine net net (ac)","Sconto promo","€/kg promo (ac)","Margine in promo (ac)","€/kg promo net net (ac)","Margine in promo net net (ac)","Margine ipotetico","€/kg ipotetico (ac)"];
function excelSerial(iso: string) { const [y, m, d] = iso.split("-").map(Number); return (Date.UTC(y, m - 1, d) - Date.UTC(1899, 11, 30)) / 864e5; }
export function buildXlsx(XLSX: any, rils: Doc[]): Uint8Array {
  const ws = XLSX.utils.aoa_to_sheet([HDR]);
  let r = 2;
  const marg = (P: string, C: string) => `IFERROR(IF(((${P}${r}/(1+$M${r}))-${C}${r})/(${P}${r}/(1+$M${r}))=100%,"?",((${P}${r}/(1+$M${r}))-${C}${r})/(${P}${r}/(1+$M${r}))),"!")`;
  for (const ril of rils) for (const x of ril.righe || []) {
    const put = (col: string, cell: Doc) => { ws[col + r] = cell; };
    put("A", { t: "n", v: excelSerial(ril.data), z: "dd/mm/yyyy" });
    put("B", { t: "s", v: ril.catena || "" }); put("C", { t: "s", v: ril.luogo || "" }); put("D", { t: "s", v: x.reparto || ril.reparto || "LS" });
    put("E", { t: "s", v: x.prodotto || "" });
    if (num(x.peso) != null) put("F", { t: "n", v: num(x.peso) });
    if (x.produttore) put("G", { t: "s", v: x.produttore });
    if (x.marchio) put("H", { t: "s", v: x.marchio });
    if (num(x.prezzo) != null) put("I", { t: "n", v: num(x.prezzo), z: "0.00" });
    if (num(x.prezzo_promo) != null) put("J", { t: "n", v: num(x.prezzo_promo), z: "0.00" });
    put("K", { t: "n", f: `+I${r}/F${r}*1000`, z: "0.00" });
    put("L", { t: "n", f: `+J${r}/F${r}*1000`, z: "0.00" });
    put("M", { t: "n", v: num(x.iva) ?? 0.04 });
    put("O", { t: "n", f: marg("I", "N"), z: "0%" });
    put("Q", { t: "n", f: marg("I", "P"), z: "0%" });
    put("S", { t: "n", f: `N${r}-N${r}*R${r}` });
    put("T", { t: "n", f: marg("J", "S"), z: "0%" });
    put("U", { t: "n", f: `+P${r}-P${r}*R${r}` });
    put("V", { t: "n", f: marg("J", "U"), z: "0%" });
    if (num(x.costo) != null) put("N", { t: "n", v: num(x.costo) });
    if (num(x.costo_netnet) != null) put("P", { t: "n", v: num(x.costo_netnet) });
    if (num(x.sconto_promo) != null) put("R", { t: "n", v: num(x.sconto_promo), z: "0%" });
    put("W", { t: "n", v: num(x.margine_ipotetico) ?? 0.4, z: "0%" });
    put("X", { t: "n", f: `((1-W${r})*I${r})/(1+M${r})`, z: "0.00" });
    r++;
  }
  ws["!ref"] = "A1:X" + Math.max(1, r - 1);
  ws["!cols"] = HDR.map((_, i) => ({ wch: i === 4 ? 30 : i < 4 || i === 6 || i === 7 ? 16 : 12 }));
  const wb = XLSX.utils.book_new(); XLSX.utils.book_append_sheet(wb, ws, "Rilevazioni");
  return new Uint8Array(XLSX.write(wb, { type: "array", bookType: "xlsx" }));
}

/* ---------- PDF: come "Report mensile" dell'app, per un periodo qualsiasi ---------- */
const pdfSafe = (s: unknown) => String(s ?? "").replace(/−/g, "-").replace(/[‘’]/g, "'").replace(/[“”]/g, '"');
export function buildReportPdf(jsPDF: any, autoTable: any, c: Calcoli, p: ReturnType<Calcoli["periodo"]>, titolo: string, periodoTesto: string): Uint8Array {
  const doc = new jsPDF({ unit: "mm", format: "a4" });
  const W = 210, L = 14, blue = [31, 78, 140];
  const tab = (opts: Doc) => autoTable(doc, { margin: { left: L, right: L }, headStyles: { fillColor: blue }, ...opts });
  const h2 = (t: string, y: number) => { doc.setFont("helvetica", "bold"); doc.setFontSize(12); doc.setTextColor(20); doc.text(t, L, y); return y + 3; };
  const note = (t: string, y: number) => { doc.setFont("helvetica", "normal"); doc.setFontSize(8.5); doc.setTextColor(100); const ls = doc.splitTextToSize(pdfSafe(t), W - 2 * L); doc.text(ls, L, y); return y + ls.length * 3.6 + 1; };
  const endY = () => (doc as any).lastAutoTable.finalY as number;
  doc.setFont("helvetica", "bold"); doc.setFontSize(18); doc.setTextColor(20); doc.text(pdfSafe(titolo), L, 20);
  doc.setFontSize(12); doc.setTextColor(...blue); doc.text(pdfSafe(periodoTesto), L, 27);
  const stores = new Set(p.vis.map(a => storeKey(a.catena, a.luogo))), righe = p.vis.reduce((s, a) => s + (a.righe || []).length, 0);
  doc.setFont("helvetica", "normal"); doc.setFontSize(10); doc.setTextColor(80);
  doc.text(`${p.vis.length} rilevazioni · ${stores.size} punti vendita · ${righe} prezzi rilevati · ${p.changes.length} variazioni di prezzo · ${p.promos.length} nuove promo`, L, 34);
  let y = 44;
  y = h2("Indice di convenienza per insegna", y);
  y = note(`Ultimi 3 mesi fino al ${itDate(p.a)}. 100 = prezzo medio degli stessi prodotti nelle insegne che li vendono; sotto 100 l'insegna è più conveniente. Prezzi a scaffale, promo escluse.`, y + 2);
  if (p.idx.length) {
    // grafico a barre disegnato direttamente (sul server non c'è un browser per Chart.js)
    const lo = Math.min(90, ...p.idx.map(x => Math.floor(x.indice / 5) * 5)), hi = Math.max(110, ...p.idx.map(x => Math.ceil(x.indice / 5) * 5));
    const x0 = L + 38, w = W - L - x0 - 14, sx = (v: number) => x0 + (v - lo) / (hi - lo) * w, bh = 5;
    doc.setDrawColor(150); doc.setLineWidth(0.2); doc.line(sx(100), y, sx(100), y + p.idx.length * (bh + 2));
    for (const it of p.idx) {
      doc.setFontSize(8.5); doc.setTextColor(40); doc.text(pdfSafe(it.catena).slice(0, 22), L, y + bh - 1.2);
      const a = sx(Math.min(100, it.indice)), b = sx(Math.max(100, it.indice));
      doc.setFillColor(...(it.indice <= 100 ? [0, 138, 23] : [180, 35, 24])); doc.rect(a, y, Math.max(0.6, b - a), bh, "F");
      doc.setTextColor(60); doc.text(fmt(it.indice, 1), b + 1.5, y + bh - 1.2);
      y += bh + 2;
    }
    y += 3;
    tab({ startY: y, styles: { fontSize: 8.5, cellPadding: 1.4 }, head: [["Insegna", "Indice", "Prodotti confrontati"]],
      body: p.idx.map(x => [pdfSafe(x.catena), fmt(x.indice, 1), x.n]), columnStyles: { 1: { halign: "right" }, 2: { halign: "right" } } });
    y = endY() + 8;
  } else y = note("Dati insufficienti: servono almeno 3 prodotti uguali rilevati in 2 o più insegne.", y) + 4;
  if (y > 240) { doc.addPage(); y = 18; }
  y = h2("Rilevazioni del periodo", y);
  if (p.vis.length) {
    tab({ startY: y + 1, styles: { fontSize: 8.5, cellPadding: 1.4 }, head: [["Data", "Insegna", "Luogo", "Referenze", "Promo", "Prezzi su", "Prezzi giù", "Confronto con"]],
      body: p.diffs.map(({ a, d }) => [itDate(a.data), pdfSafe(a.catena), pdfSafe(a.luogo), (a.righe || []).length, (a.righe || []).filter((r: Doc) => num(r.prezzo_promo) != null).length, d ? d.su.length : "-", d ? d.giu.length : "-", d ? itDate(d.prev.data) : "prima visita"]),
      columnStyles: { 3: { halign: "right" }, 4: { halign: "right" }, 5: { halign: "right" }, 6: { halign: "right" } } });
    y = endY() + 8;
  } else y = note("Nessuna rilevazione in questo periodo.", y + 2) + 4;
  if (y > 250) { doc.addPage(); y = 18; }
  y = h2("Variazioni di prezzo principali", y);
  if (p.changes.length) {
    tab({ startY: y + 1, styles: { fontSize: 8, cellPadding: 1.3 }, head: [["Data", "Punto vendita", "Prodotto", "Prima €", "Ora €", "Var."]],
      body: p.changes.slice(0, 40).map(x => [itDate(x.a.data), pdfSafe(`${x.a.catena} ${x.a.luogo}`), pdfSafe(c.prodLabel(x.r)), fmt(num(x.o.prezzo)), fmt(num(x.r.prezzo)), pctS(x.d)]),
      columnStyles: { 3: { halign: "right" }, 4: { halign: "right" }, 5: { halign: "right" } } });
    y = endY() + 8;
  } else y = note("Nessuna variazione rispetto alle visite precedenti.", y + 2) + 4;
  if (y > 250) { doc.addPage(); y = 18; }
  y = h2("Nuove promo", y);
  if (p.promos.length) {
    tab({ startY: y + 1, styles: { fontSize: 8, cellPadding: 1.3 }, head: [["Data", "Punto vendita", "Prodotto", "Prezzo €", "Promo €", "Promo"]],
      body: p.promos.slice(0, 40).map(x => [itDate(x.a.data), pdfSafe(`${x.a.catena} ${x.a.luogo}`), pdfSafe(c.prodLabel(x.r)), fmt(num(x.r.prezzo)), fmt(num(x.r.prezzo_promo)), pdfSafe(x.r.promo_testo || "")]),
      columnStyles: { 3: { halign: "right" }, 4: { halign: "right" } } });
  } else note("Nessuna nuova promo rispetto alle visite precedenti.", y + 2);
  const n = doc.getNumberOfPages();
  for (let i = 1; i <= n; i++) { doc.setPage(i); doc.setFont("helvetica", "normal"); doc.setFontSize(8); doc.setTextColor(140); doc.text(pdfSafe(`Rilevazioni Scaffale · ${periodoTesto} · pagina ${i} di ${n}`), L, 290); }
  return new Uint8Array(doc.output("arraybuffer"));
}

/* ---------- link al percorso su Google Maps ---------- */
export function linkPercorso(tappe: Doc[], negozi: Doc) {
  const pos = (t: Doc) => {
    const c = (negozi?.voci || []).find((v: Doc) => storeKey(v.catena, v.luogo) === storeKey(t.catena, t.luogo));
    return c?.lat != null && c?.lon != null ? `${c.lat},${c.lon}` : `${tidy(t.catena)} ${tidy(t.luogo)}`;
  };
  const p = tappe.map(pos); if (!p.length) return "";
  const e = encodeURIComponent;
  return `https://www.google.com/maps/dir/?api=1&travelmode=driving&destination=${e(p[p.length - 1])}` + (p.length > 1 ? `&waypoints=${e(p.slice(0, -1).join("|"))}` : "");
}
