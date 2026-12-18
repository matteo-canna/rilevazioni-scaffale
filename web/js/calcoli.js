"use strict";
/* ---------- calcoli e avvisi ---------- */
function perKg(r, promo) {
  const p = num(promo ? r.prezzo_promo : r.prezzo), g = num(r.peso);
  if (p == null || !g) return null;
  return p / g * 1000;
}
function flags(r, dataRil) {
  const out = [];
  if (r.scadenza && /^\d{4}-\d{2}-\d{2}$/.test(r.scadenza)) {
    const d = daysBetween(dataRil, r.scadenza);
    const tmc = r.tipo_scadenza === "tmc";
    if (d < 0) out.push({ c: tmc ? "warn" : "bad", t: (tmc ? "TMC superato " : "Scaduto ") + "da " + (-d) + " gg", k: tmc ? "tmc" : "scaduto" });
    else if (d <= 2) out.push({ c: "warn", t: d === 0 ? "Scade oggi" : "Scade tra " + d + " gg", k: "inscadenza" });
  }
  const kg = perKg(r), lab = num(r.prezzo_kg_cartellino);
  if (kg != null && lab != null && Math.abs(kg - lab) > 0.03) out.push({ c: "warn", t: "€/kg cartellino " + fmt(lab) + " ≠ " + fmt(kg), k: "kg" });
  if (num(r.prezzo_promo) != null) out.push({ c: "info", t: r.promo_testo ? "Promo: " + r.promo_testo : "Promo", k: "promo" });
  if (r.incerti?.length) out.push({ c: "warn", t: "Da verificare: " + r.incerti.join(", "), k: "incerto" });
  return out;
}
function summary(ril) {
  const s = { righe: ril.righe.length, scaduti: 0, tmc: 0, inscadenza: 0, promo: 0, incerti: 0 };
  for (const r of ril.righe) for (const f of flags(r, ril.data)) {
    if (f.k === "scaduto") s.scaduti++; else if (f.k === "tmc") s.tmc++; else if (f.k === "inscadenza") s.inscadenza++;
    else if (f.k === "promo") s.promo++; else if (f.k === "incerto") s.incerti++;
  }
  return s;
}
