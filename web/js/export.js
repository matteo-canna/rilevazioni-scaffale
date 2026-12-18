"use strict";
/* ---------- export ---------- */
const HDR = ["Data","Catena","Luogo","Reparto","Prodotto","Peso","Produttore","Marchio o info","€/pz (ap)","€/pz promo (ap)","€/kg (ap)","€/kg promo (ap)","IVA","€/kg o pz (ac)","Margine (ac)","€/kg net net (ac)","Margine net net (ac)","Sconto promo","€/kg promo (ac)","Margine in promo (ac)","€/kg promo net net (ac)","Margine in promo net net (ac)","Margine ipotetico","€/kg ipotetico (ac)"];
function excelSerial(iso) { const [y, m, d] = iso.split("-").map(Number); return (Date.UTC(y, m - 1, d) - Date.UTC(1899, 11, 30)) / 864e5; }
function buildXlsx(rils) {
  const ws = XLSX.utils.aoa_to_sheet([HDR]);
  let r = 2;
  const marg = (P, C) => `IFERROR(IF(((${P}${r}/(1+$M${r}))-${C}${r})/(${P}${r}/(1+$M${r}))=100%,"?",((${P}${r}/(1+$M${r}))-${C}${r})/(${P}${r}/(1+$M${r}))),"!")`;
  for (const ril of rils) for (const x of ril.righe) {
    const put = (col, cell) => { ws[col + r] = cell; };
    put("A", { t: "n", v: excelSerial(ril.data), z: "dd/mm/yyyy" });
    put("B", { t: "s", v: ril.catena || "" }); put("C", { t: "s", v: ril.luogo || "" }); put("D", { t: "s", v: x.reparto || ril.reparto || "LS" });
    put("E", { t: "s", v: x.prodotto || "" });
    if (num(x.peso) != null) put("F", { t: "n", v: num(x.peso) });
    if (x.produttore) put("G", { t: "s", v: x.produttore });
    if (x.marchio) put("H", { t: "s", v: x.marchio });
    if (num(x.prezzo) != null) put("I", { t: "n", v: num(x.prezzo), z: "0.00" });
    if (num(x.prezzo_promo) != null) put("J", { t: "n", v: num(x.prezzo_promo), z: "0.00" });
    put("K", { t: "n", f: `IF(AND(ISNUMBER(I${r}),F${r}>0),I${r}/F${r}*1000,"")`, z: "0.00" });
    put("L", { t: "n", f: `IF(AND(ISNUMBER(J${r}),F${r}>0),J${r}/F${r}*1000,"")`, z: "0.00" });
    put("M", { t: "n", v: num(x.iva) ?? 0.04 });
    put("O", { t: "n", f: marg("I", "N"), z: "0%" });
    put("Q", { t: "n", f: marg("I", "P"), z: "0%" });
    put("S", { t: "n", f: `N${r}-N${r}*R${r}` });
    put("T", { t: "n", f: marg("J", "S"), z: "0%" });
    put("U", { t: "n", f: `+P${r}-P${r}*R${r}` });
    put("V", { t: "n", f: marg("J", "U"), z: "0%" });
    if (costoDi(x, "costo") != null) put("N", { t: "n", v: costoDi(x, "costo") });
    if (costoDi(x, "costo_netnet") != null) put("P", { t: "n", v: costoDi(x, "costo_netnet") });
    if (costoDi(x, "sconto_promo") != null) put("R", { t: "n", v: costoDi(x, "sconto_promo"), z: "0%" });
    put("W", { t: "n", v: costoDi(x, "margine_ipotetico") ?? 0.4, z: "0%" });
    put("X", { t: "n", f: `((1-W${r})*I${r})/(1+M${r})`, z: "0.00" });
    r++;
  }
  ws["!ref"] = "A1:X" + Math.max(1, r - 1);
  ws["!cols"] = HDR.map((h, i) => ({ wch: i === 4 ? 30 : i < 4 || i === 6 || i === 7 ? 16 : 12 }));
  const wb = XLSX.utils.book_new(); XLSX.utils.book_append_sheet(wb, ws, "Rilevazioni");
  return new Blob([XLSX.write(wb, { type: "array", bookType: "xlsx" })]);
}
async function save(filename, blob) {
  await ready;
  if (!caps.downloads) return toast("Download non disponibile in questa vista");
  try { await caps.downloads.save({ filename, data: blob }); }
  catch (e) { if (e?.code !== "declined") toast("Download non riuscito"); }
}
const fname = (ril, ext) => `Rilevazione ${ril.catena || ""} ${ril.luogo || ""} ${ril.data}.${ext}`.replace(/\s+/g, " ");
function buildPdf(ril) {
  const { jsPDF } = window.jspdf;
  const doc = new jsPDF({ orientation: "landscape", unit: "mm", format: "a4" });
  const s = summary(ril);
  doc.setFont("helvetica", "bold"); doc.setFontSize(18);
  doc.text(`${ril.catena} · ${ril.luogo}`, 14, 18);
  doc.setFont("helvetica", "normal"); doc.setFontSize(10); doc.setTextColor(90);
  doc.text(`Rilevazione del ${itDate(ril.data)} · ${s.righe} referenze · ${ril.foto || 0} foto · Scaduti ${s.scaduti} · TMC superato ${s.tmc} · In scadenza ${s.inscadenza} · Promo ${s.promo}`, 14, 25);
  doc.autoTable({
    startY: 31, styles: { fontSize: 8, cellPadding: 1.6 }, headStyles: { fillColor: [31, 78, 140] },
    head: [["Prodotto", "Peso", "Produttore", "Marchio", "€/pz", "€/pz promo", "€/kg", "Rep.", "Scadenza", "Avvisi"]],
    body: ril.righe.map(x => [x.prodotto || "", x.peso ?? "", x.produttore || "", x.marchio || "", fmt(num(x.prezzo)), fmt(num(x.prezzo_promo)), fmt(perKg(x)), x.reparto || "", itDate(x.scadenza), flags(x, ril.data).filter(f => f.k !== "incerto").map(f => f.t).join("; ")]),
    columnStyles: { 1: { halign: "right" }, 4: { halign: "right" }, 5: { halign: "right" }, 6: { halign: "right" } },
  });
  if (ril.osservazioni?.length) {
    let y = doc.lastAutoTable.finalY + 8;
    doc.setFont("helvetica", "bold"); doc.setFontSize(11); doc.setTextColor(20); doc.text("Osservazioni", 14, y);
    doc.setFont("helvetica", "normal"); doc.setFontSize(9);
    for (const o of ril.osservazioni) { const lines = doc.splitTextToSize("• " + o, 265); y += 5; if (y > 195) { doc.addPage(); y = 15; } doc.text(lines, 14, y); y += (lines.length - 1) * 4; }
  }
  return new Blob([doc.output("arraybuffer")]);
}
