// Funzione server "automatismi": promemoria dei giri di visita, report periodici (PDF ed Excel)
// e avvisi quando cambia un prezzo, inviati per email.
//
// Viene chiamata ogni ora dal database (pg_cron, vedi la migrazione 20261218100000_automatismi.sql)
// e, dall'app, per mandare una prova o leggere lo stato. Le impostazioni le sceglie l'utente
// nell'app (documento config/automatismi), lo stato degli invii resta nella tabella automatismi_stato.
//
// Segreti (Edge Functions > Secrets), mai nell'app né in chat:
//   EMAIL_API_KEY        chiave API di Brevo (gratis fino a 300 email al giorno) o di Resend
//   EMAIL_MITTENTE       indirizzo mittente verificato sul servizio email
//   EMAIL_SERVIZIO       facoltativo: "brevo" (predefinito) o "resend"
//   EMAIL_MITTENTE_NOME  facoltativo, predefinito "Rilevazioni Scaffale"
// deno-lint-ignore-file no-explicit-any
import { createClient, type SupabaseClient } from "npm:@supabase/supabase-js@2.49.4";
import * as XLSX from "npm:xlsx@0.18.5";
import { jsPDF } from "npm:jspdf@2.5.2";
import * as AT from "npm:jspdf-autotable@3.8.4";
import {
  addDays, buildReportPdf, buildXlsx, Calcoli, daysBetween, type Doc, fmt, giornoSett, GIORNI, itDate, linkPercorso,
  monthAdd, monthLabel, nz, num, oraItalia, pctS, storeKey, tidy,
} from "./calcoli.ts";

// il pacchetto è CommonJS: la funzione può arrivare in posti diversi a seconda del runtime
const autoTable = (AT as any).autoTable || (AT as any).default?.autoTable || (AT as any).default?.default || (AT as any).default;

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, apikey, content-type, x-client-info",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const risposta = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { ...CORS, "Content-Type": "application/json" } });

/* ---------- impostazioni (stessi valori predefiniti dell'app) ---------- */
export const PREDEFINITE = {
  destinatari: [] as string[],
  ora: 7,
  promemoria: "no",              // no | giorno | settimana | entrambi
  reportSettimanale: false, giornoReport: 1,
  reportMensile: false,
  formati: ["pdf", "xlsx"],
  avvisi: false, soglia: 5, avvisiPromo: true, filtro: "", escludi: "",
  appUrl: "",
};
export type Impostazioni = typeof PREDEFINITE;
export const impostazioni = (d: Doc | undefined): Impostazioni => ({ ...PREDEFINITE, ...(d || {}) });

/* ---------- email ---------- */
type Allegato = { nome: string; dati: Uint8Array };
function base64(u: Uint8Array) { let s = ""; for (let i = 0; i < u.length; i += 0x8000) s += String.fromCharCode(...u.subarray(i, i + 0x8000)); return btoa(s); }
export const emailConfigurata = () => !!(Deno.env.get("EMAIL_API_KEY") && Deno.env.get("EMAIL_MITTENTE"));
async function inviaEmail(a: string[], oggetto: string, html: string, allegati: Allegato[] = []) {
  const key = Deno.env.get("EMAIL_API_KEY"), da = Deno.env.get("EMAIL_MITTENTE");
  if (!key || !da) throw new Error("Servizio email non configurato");
  const nome = Deno.env.get("EMAIL_MITTENTE_NOME") || "Rilevazioni Scaffale";
  const servizio = (Deno.env.get("EMAIL_SERVIZIO") || "brevo").toLowerCase();
  let r: Response;
  if (servizio === "resend") {
    r = await fetch("https://api.resend.com/emails", {
      method: "POST", headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
      body: JSON.stringify({ from: `${nome} <${da}>`, to: a, subject: oggetto, html, attachments: allegati.map(x => ({ filename: x.nome, content: base64(x.dati) })) }),
    });
  } else {
    r = await fetch("https://api.brevo.com/v3/smtp/email", {
      method: "POST", headers: { "api-key": key, "Content-Type": "application/json", accept: "application/json" },
      body: JSON.stringify({ sender: { email: da, name: nome }, to: a.map(email => ({ email })), subject: oggetto, htmlContent: html,
        ...(allegati.length ? { attachment: allegati.map(x => ({ name: x.nome, content: base64(x.dati) })) } : {}) }),
    });
  }
  if (!r.ok) throw new Error(`Invio non riuscito (${r.status}): ${(await r.text()).slice(0, 300)}`);
}

/* ---------- testi delle email ---------- */
const esc = (s: unknown) => String(s ?? "").replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]!));
const pagina = (titolo: string, corpo: string, s: Impostazioni) => `<!doctype html><html lang="it"><body style="margin:0;background:#f3f5f7;font-family:-apple-system,Segoe UI,Roboto,Helvetica,Arial,sans-serif;color:#13202b">
<div style="max-width:640px;margin:0 auto;padding:24px 16px">
<div style="background:#fff;border:1px solid #d6dee5;border-radius:10px;padding:20px">
<h1 style="font-size:20px;margin:0 0 12px">${esc(titolo)}</h1>${corpo}
${s.appUrl ? `<p style="margin:20px 0 0"><a href="${esc(s.appUrl)}" style="background:#1f4e8c;color:#fff;text-decoration:none;padding:10px 16px;border-radius:8px;display:inline-block;font-weight:600">Apri l'app</a></p>` : ""}
</div>
<p style="font-size:12px;color:#5a6a77;margin:12px 4px">Email automatica di Rilevazioni Scaffale. Per cambiarla o disattivarla: app &gt; Impostazioni &gt; Email automatiche.</p>
</div></body></html>`;
const h2 = (t: string) => `<h2 style="font-size:16px;margin:18px 0 6px">${esc(t)}</h2>`;
const p = (t: string) => `<p style="margin:6px 0;font-size:14px;line-height:1.45">${t}</p>`;
const tabella = (head: string[], rows: (string | number)[][], destra: number[] = []) =>
  `<table style="border-collapse:collapse;width:100%;font-size:13px">` +
  `<tr>${head.map((h, i) => `<th style="text-align:${destra.includes(i) ? "right" : "left"};border-bottom:2px solid #1f4e8c;padding:5px 6px">${esc(h)}</th>`).join("")}</tr>` +
  rows.map(r => `<tr>${r.map((c, i) => `<td style="border-bottom:1px solid #e3e8ed;padding:5px 6px;vertical-align:top;text-align:${destra.includes(i) ? "right" : "left"}">${String(c)}</td>`).join("")}</tr>`).join("") +
  `</table>`;

/* promemoria: cosa c'è da rilevare oggi (o questa settimana) e i giri in programma */
export function emailPromemoria(c: Calcoli, s: Impostazioni, oggi: string, giorni: number) {
  const fine = addDays(oggi, giorni - 1);
  const giri = c.giriTra(oggi, fine);
  const inGiro = new Set(giri.flatMap((g: Doc) => (g.tappe || []).map((t: Doc) => storeKey(t.catena, t.luogo))));
  const sciolti = c.storeList(oggi).filter(x => x.due && x.due <= fine && !inGiro.has(x.k)).sort((a, b) => a.due.localeCompare(b.due));
  if (!giri.length && !sciolti.length) return null;
  const quando = (d: string) => { const n = daysBetween(oggi, d); return n < 0 ? `<b style="color:#b42318">in ritardo di ${-n} gg</b>` : n === 0 ? "<b>oggi</b>" : n === 1 ? "domani" : `${giornoSett(d)} ${itDate(d)}`; };
  let corpo = p(giorni === 1 ? `Ecco le visite in programma per oggi, ${giornoSett(oggi)} ${itDate(oggi)}.` : `Ecco le visite in programma da oggi a ${giornoSett(fine)} ${itDate(fine)}.`);
  for (const g of giri) {
    const tappe = g.tappe || [], fatte = tappe.filter((t: Doc) => c.tappaFatta(g, t)).length, link = linkPercorso(tappe, c.a.negozi);
    corpo += h2(`${g.nome ? g.nome + " · " : "Giro di visita · "}${giornoSett(g.data)} ${itDate(g.data)}`);
    corpo += p(`${tappe.length} ${tappe.length === 1 ? "tappa" : "tappe"}${fatte ? `, ${fatte} già ${fatte === 1 ? "fatta" : "fatte"}` : ""}${link ? ` · <a href="${esc(link)}">apri il percorso su Google Maps</a>` : ""}`);
    corpo += `<ol style="margin:4px 0 0;padding-left:22px;font-size:14px;line-height:1.6">${tappe.map((t: Doc) => `<li>${esc(tidy(t.catena))} · ${esc(tidy(t.luogo))}${c.tappaFatta(g, t) ? " ✓" : ""}</li>`).join("")}</ol>`;
    if (g.note) corpo += p(`<i>${esc(g.note)}</i>`);
  }
  if (sciolti.length) {
    corpo += h2(giri.length ? "Altri punti vendita da rilevare" : "Punti vendita da rilevare");
    corpo += tabella(["Punto vendita", "Quando", "Ultima visita"], sciolti.map(x => [`${esc(x.catena)} · ${esc(x.luogo)}`, quando(x.due), x.ultima ? itDate(x.ultima) : "mai"]));
  }
  const n = giri.reduce((t: number, g: Doc) => t + (g.tappe || []).length, 0) + sciolti.length;
  const oggetto = giorni === 1 ? `Visite di oggi: ${n} ${n === 1 ? "punto vendita" : "punti vendita"}` : `Visite della settimana: ${n} ${n === 1 ? "punto vendita" : "punti vendita"}`;
  return { oggetto, html: pagina(giorni === 1 ? "Promemoria visite di oggi" : "Visite della settimana", corpo, s) };
}

/* report periodico con allegati */
export function emailReport(c: Calcoli, s: Impostazioni, da: string, a: string, tipo: "settimana" | "mese", ancheVuoto = false) {
  const per = c.periodo(da, a);
  if (!per.vis.length && !ancheVuoto) return null; // nessuna rilevazione nel periodo: niente email
  const periodoTesto = tipo === "mese" ? monthLabel(da.slice(0, 7)).replace(/^./, x => x.toUpperCase()) : `Dal ${itDate(da)} al ${itDate(a)}`;
  const titolo = tipo === "mese" ? "Report mensile rilevazioni" : "Report settimanale rilevazioni";
  const stores = new Set(per.vis.map(r => storeKey(r.catena, r.luogo)));
  let corpo = p(`${esc(periodoTesto)}: <b>${per.vis.length}</b> rilevazioni in <b>${stores.size}</b> punti vendita, <b>${per.changes.length}</b> variazioni di prezzo, <b>${per.promos.length}</b> nuove promo.`);
  if (per.idx.length) {
    corpo += h2("Indice di convenienza (ultimi 3 mesi)");
    corpo += tabella(["Insegna", "Indice", "Prodotti"], per.idx.map(x => [esc(x.catena), fmt(x.indice, 1), x.n]), [1, 2]);
    corpo += p(`<span style="font-size:12px;color:#5a6a77">100 = prezzo medio degli stessi prodotti nelle insegne che li vendono; sotto 100 è più conveniente.</span>`);
  }
  if (per.changes.length) {
    corpo += h2("Variazioni di prezzo principali");
    corpo += tabella(["Punto vendita", "Prodotto", "Prima", "Ora", "Var."], per.changes.slice(0, 10).map(x => [`${esc(x.a.catena)} ${esc(x.a.luogo)}`, esc(c.prodLabel(x.r)), fmt(num(x.o.prezzo)) + " €", fmt(num(x.r.prezzo)) + " €", pctS(x.d)]), [2, 3, 4]);
    if (per.changes.length > 10) corpo += p(`…e altre ${per.changes.length - 10} nel PDF allegato.`);
  }
  const allegati: Allegato[] = [];
  const nomeFile = tipo === "mese" ? `Report rilevazioni ${da.slice(0, 7)}` : `Report rilevazioni ${da} - ${a}`;
  if (s.formati.includes("pdf")) allegati.push({ nome: nomeFile + ".pdf", dati: buildReportPdf(jsPDF, autoTable, c, per, titolo, periodoTesto) });
  if (s.formati.includes("xlsx") && per.vis.length) allegati.push({ nome: `Rilevazioni ${tipo === "mese" ? da.slice(0, 7) : da + " - " + a}.xlsx`, dati: buildXlsx(XLSX, per.vis) });
  if (allegati.length) corpo += p(`In allegato: ${allegati.map(x => esc(x.nome)).join(", ")}.`);
  return { oggetto: `${titolo}: ${periodoTesto}`, html: pagina(titolo, corpo, s), allegati };
}

/* avvisi prezzi: variazioni nelle rilevazioni salvate dopo l'ultimo controllo */
export function calcolaAvvisi(c: Calcoli, s: Impostazioni, dopo: string, giaInviati: Record<string, string[]>) {
  const parole = s.filtro.split(",").map(nz).filter(Boolean), escluse = s.escludi.split(",").map(nz).filter(Boolean);
  const soglia = Math.max(0, num(s.soglia) ?? 5) / 100;
  const out: { ril: Doc; prev: Doc; voci: Doc[] }[] = [], inviati: Record<string, string[]> = {};
  for (const ril of c.a.rilevazioni) {
    if (!ril._agg || ril._agg <= dopo) continue;
    if (escluse.some(e => nz(ril.catena).includes(e))) continue;
    const d = c.diffVisit(ril); if (!d) continue;
    const passa = (r: Doc) => !parole.length || parole.some(w => nz([c.canon(r.prodotto), r.produttore, r.marchio].join(" ")).includes(w));
    const voci = [
      ...[...d.su, ...d.giu].filter(x => Math.abs(x.d) >= soglia && passa(x.r)).map(x => ({ ...x, tipo: x.d > 0 ? "su" : "giu", firma: `${x.k}|${num(x.r.prezzo)}` })),
      ...(s.avvisiPromo ? d.promoNuove.filter(x => passa(x.r)).map(x => ({ ...x, tipo: "promo", firma: `${x.k}|promo|${num(x.r.prezzo_promo)}` })) : []),
    ];
    const vecchie = new Set(giaInviati[ril.id] || []), nuove = voci.filter(v => !vecchie.has(v.firma));
    inviati[ril.id] = [...vecchie, ...nuove.map(v => v.firma)];
    if (nuove.length) out.push({ ril, prev: d.prev, voci: nuove });
  }
  return { gruppi: out, inviati };
}
export function emailAvvisi(c: Calcoli, s: Impostazioni, gruppi: { ril: Doc; prev: Doc; voci: Doc[] }[]) {
  if (!gruppi.length) return null;
  const n = gruppi.reduce((t, g) => t + g.voci.length, 0);
  let corpo = p(`Nelle ultime rilevazioni ci sono <b>${n}</b> ${n === 1 ? "cambiamento" : "cambiamenti"} rispetto alla visita precedente nello stesso punto vendita${s.soglia ? ` (variazioni di almeno ${s.soglia}%)` : ""}.`);
  for (const g of gruppi) {
    corpo += h2(`${tidy(g.ril.catena)} · ${tidy(g.ril.luogo)} · ${itDate(g.ril.data)}`);
    corpo += p(`<span style="font-size:12px;color:#5a6a77">Confronto con la visita del ${itDate(g.prev.data)}</span>`);
    corpo += tabella(["", "Prodotto", "Prima", "Ora", "Var."], g.voci.map(v => v.tipo === "promo"
      ? ["<span style=\"color:#1f4e8c\">%</span>", esc(c.prodLabel(v.r)) + (v.r.promo_testo ? `<br><span style="font-size:12px;color:#5a6a77">${esc(v.r.promo_testo)}</span>` : ""), fmt(num(v.r.prezzo)) + " €", "<b>" + fmt(num(v.r.prezzo_promo)) + " €</b>", "promo"]
      : [v.tipo === "su" ? "<span style=\"color:#b42318\">▲</span>" : "<span style=\"color:#1d7a46\">▼</span>", esc(c.prodLabel(v.r)), fmt(num(v.o.prezzo)) + " €", "<b>" + fmt(num(v.r.prezzo)) + " €</b>", pctS(v.d)]), [2, 3, 4]);
  }
  const negozi = [...new Set(gruppi.map(g => tidy(g.ril.catena)))].join(", ");
  return { oggetto: `Avviso prezzi: ${n} ${n === 1 ? "cambiamento" : "cambiamenti"} da ${negozi}`, html: pagina("Prezzi cambiati", corpo, s) };
}

/* ---------- dati dal database ---------- */
const URL_SB = Deno.env.get("SUPABASE_URL") || "";
const ANON = Deno.env.get("SUPABASE_ANON_KEY") || "";
const SERVIZIO = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") || "";
const admin = () => createClient(URL_SB, SERVIZIO, { auth: { persistSession: false } });

type Cliente = { chiave: string; id: string | null; archivio: ReturnType<typeof archivioDa> };
function archivioDa(righe: Doc[]) {
  const cfg = (id: string) => righe.find(r => r.collezione === "config" && r.id === id)?.dati || {};
  return {
    rilevazioni: righe.filter(r => r.collezione === "rilevazioni").map(r => ({ ...r.dati, id: r.id, _agg: r.aggiornato })),
    nomi: cfg("nomi"), negozi: cfg("negozi"), giri: cfg("giri"), impostazioni: cfg("automatismi"),
  };
}
/* legge i documenti e li divide per cliente (colonna cliente_id, se l'app gestisce più clienti) */
async function clienti(sb: SupabaseClient, soloCliente?: string | null): Promise<Cliente[]> {
  const righe: Doc[] = [];
  for (let from = 0; ; from += 1000) {
    let q = sb.from("documenti").select("*").in("collezione", ["rilevazioni", "config"]).order("collezione").order("id").range(from, from + 999);
    if (soloCliente) q = q.eq("cliente_id", soloCliente);
    const { data, error } = await q;
    if (error) throw error;
    righe.push(...data);
    if (data.length < 1000) break;
  }
  const gruppi = new Map<string, Doc[]>();
  for (const r of righe) { const k = r.cliente_id ?? "unico"; if (!gruppi.has(k)) gruppi.set(k, []); gruppi.get(k)!.push(r); }
  return [...gruppi].map(([chiave, rr]) => ({ chiave, id: chiave === "unico" ? null : chiave, archivio: archivioDa(rr) }));
}
/* le email partono solo verso utenti abilitati a quel cliente: mai verso indirizzi qualsiasi */
async function indirizziAmmessi(sb: SupabaseClient, cl: Cliente): Promise<Set<string>> {
  if (cl.id) {
    const { data, error } = await sb.from("membri").select("email").eq("cliente_id", cl.id);
    if (!error) {
      const adm = await sb.from("amministratori").select("email");
      return new Set([...(data || []), ...(adm.data || [])].map((r: Doc) => nz(r.email)));
    }
  }
  const { data } = await sb.from("utenti_autorizzati").select("email");
  return new Set((data || []).map((r: Doc) => nz(r.email)));
}
async function leggiStato(sb: SupabaseClient, chiave: string): Promise<Doc> {
  const { data } = await sb.from("automatismi_stato").select("dati").eq("chiave", chiave).maybeSingle();
  return data?.dati || {};
}
async function scriviStato(sb: SupabaseClient, chiave: string, dati: Doc) {
  const { error } = await sb.from("automatismi_stato").upsert({ chiave, dati, aggiornato: new Date().toISOString() });
  if (error) console.error("stato non salvato", error);
}
async function registra(sb: SupabaseClient, chiave: string, tipo: string, destinatari: string[], esito: string) {
  await sb.from("automatismi_registro").insert({ chiave, tipo, destinatari, esito: esito.slice(0, 500) });
}

/* ---------- giro orario ---------- */
export async function eseguiCliente(sb: SupabaseClient, cl: Cliente, adesso = new Date()) {
  const s = impostazioni(cl.archivio.impostazioni);
  const stato = await leggiStato(sb, cl.chiave);
  const { oggi, ora, giorno } = oraItalia(adesso);
  const fatto: string[] = [];
  const c = new Calcoli(cl.archivio);
  const ammessi = await indirizziAmmessi(sb, cl);
  const a = (s.destinatari || []).map(nz).filter(e => ammessi.has(e));
  const manda = async (tipo: string, m: { oggetto: string; html: string; allegati?: Allegato[] } | null) => {
    if (!m || !a.length) return;
    try { await inviaEmail(a, m.oggetto, m.html, m.allegati); await registra(sb, cl.chiave, tipo, a, "inviata"); fatto.push(tipo); }
    catch (e) { await registra(sb, cl.chiave, tipo, a, "errore: " + (e as Error).message); throw e; }
  };
  const errori: string[] = [];
  const prova = async (f: () => Promise<void>) => { try { await f(); } catch (e) { errori.push((e as Error).message); } };

  if (ora >= s.ora) {
    // promemoria del giorno e della settimana (lunedì)
    // con "entrambi", il lunedì basta il riepilogo della settimana (comprende anche oggi)
    const settimanaOggi = (s.promemoria === "settimana" || s.promemoria === "entrambi") && giorno === 1;
    if ((s.promemoria === "giorno" || (s.promemoria === "entrambi" && !settimanaOggi)) && stato.promemoriaGiorno !== oggi) {
      await prova(async () => { await manda("promemoria", emailPromemoria(c, s, oggi, 1)); stato.promemoriaGiorno = oggi; });
    }
    if (settimanaOggi && stato.promemoriaSettimana !== oggi) {
      await prova(async () => { await manda("promemoria settimana", emailPromemoria(c, s, oggi, 7)); stato.promemoriaSettimana = oggi; });
    }
    // report della settimana passata, nel giorno scelto
    if (s.reportSettimanale && giorno === +s.giornoReport && stato.reportSettimana !== oggi) {
      await prova(async () => { await manda("report settimanale", emailReport(c, s, addDays(oggi, -7), addDays(oggi, -1), "settimana")); stato.reportSettimana = oggi; });
    }
    // report del mese passato, appena inizia il mese (la prima volta non manda il mese vecchio)
    const mesePrima = monthAdd(oggi.slice(0, 7), -1);
    if (s.reportMensile && stato.reportMese !== mesePrima) {
      if (!stato.reportMese) stato.reportMese = mesePrima;
      else await prova(async () => { await manda("report mensile", emailReport(c, s, mesePrima + "-01", addDays(oggi.slice(0, 7) + "-01", -1), "mese")); stato.reportMese = mesePrima; });
    }
  }
  // avvisi prezzi: a ogni giro orario, solo sulle rilevazioni salvate dopo l'ultimo controllo
  if (s.avvisi) {
    if (!stato.avvisiDopo) stato.avvisiDopo = adesso.toISOString();
    else await prova(async () => {
      const { gruppi, inviati } = calcolaAvvisi(c, s, stato.avvisiDopo, stato.avvisati || {});
      await manda("avvisi prezzi", emailAvvisi(c, s, gruppi));
      // ricorda cosa è già stato segnalato negli ultimi 60 giorni, per non ripeterlo se la rilevazione viene ritoccata
      const limite = addDays(oggi, -60), tieni: Record<string, any> = {};
      for (const [id, f] of Object.entries({ ...(stato.avvisati || {}), ...inviati })) {
        const r = c.a.rilevazioni.find(x => x.id === id); if (r && (r._agg || "").slice(0, 10) >= limite) tieni[id] = f;
      }
      stato.avvisati = tieni; stato.avvisiDopo = adesso.toISOString();
    });
  } else delete stato.avvisiDopo;
  await scriviStato(sb, cl.chiave, stato);
  return { cliente: cl.chiave, inviate: fatto, errori, senzaDestinatari: !a.length };
}

/* ---------- richieste dall'app: prova e stato ---------- */
async function daApp(req: Request, body: Doc) {
  const auth = req.headers.get("Authorization") || "";
  if (!auth.startsWith("Bearer ")) return risposta(401, { messaggio: "Accesso richiesto" });
  // client con i permessi dell'utente: vede solo i dati dei clienti a cui è abilitato
  const utente = createClient(URL_SB, ANON, { global: { headers: { Authorization: auth } }, auth: { persistSession: false } });
  const { data: u } = await utente.auth.getUser(auth.slice(7));
  const email = u?.user?.email;
  if (!email) return risposta(401, { messaggio: "Accesso scaduto: rientra nell'app" });
  const idCliente = typeof body.cliente_id === "string" ? body.cliente_id : body.cliente_id?.id || null;
  let visibili: Cliente[];
  try { visibili = await clienti(utente, idCliente); } catch { visibili = await clienti(utente); }
  const cl = visibili.find(x => x.archivio.rilevazioni.length || Object.keys(x.archivio.impostazioni).length) || visibili[0];
  if (!cl) return risposta(403, { messaggio: "Questo account non vede dati in archivio" });
  const sb = admin();

  if (body.azione === "stato") {
    const { data } = await sb.from("automatismi_registro").select("quando,tipo,esito").eq("chiave", cl.chiave).order("quando", { ascending: false }).limit(8);
    const ammessi = await indirizziAmmessi(sb, cl);
    const s = impostazioni(cl.archivio.impostazioni);
    return risposta(200, { configurato: emailConfigurata(), invii: data || [], esclusi: s.destinatari.filter(e => !ammessi.has(nz(e))) });
  }
  if (body.azione === "prova") {
    if (!emailConfigurata()) return risposta(503, { messaggio: "Il servizio email non è ancora configurato sul server" });
    const s = impostazioni({ ...cl.archivio.impostazioni, ...(body.impostazioni || {}) });
    const c = new Calcoli(cl.archivio), { oggi } = oraItalia();
    let m: { oggetto: string; html: string; allegati?: Allegato[] } | null = null;
    if (body.cosa === "promemoria") m = emailPromemoria(c, s, oggi, 7) || { oggetto: "Promemoria visite (prova)", html: pagina("Promemoria visite", p("Nei prossimi 7 giorni non ci sono visite in programma. Quando ci saranno, l'email avrà questo aspetto con l'elenco dei punti vendita e dei giri."), s) };
    else if (body.cosa === "avvisi") {
      // prova sulle ultime 3 rilevazioni salvate, come se fossero appena arrivate
      const ultime = new Set([...c.a.rilevazioni].sort((x, y) => String(y._agg).localeCompare(String(x._agg))).slice(0, 3).map(r => r.id));
      const { gruppi } = calcolaAvvisi(c, s, "", {});
      m = emailAvvisi(c, s, gruppi.filter(g => ultime.has(g.ril.id))) || { oggetto: "Avviso prezzi (prova)", html: pagina("Prezzi cambiati", p("Nelle ultime 3 rilevazioni non ci sono variazioni oltre la soglia scelta. Quando ci saranno, arriverà un'email come questa con l'elenco."), s) };
    } else {
      const ultimaData = c.a.rilevazioni.map(r => r.data || "").sort().pop() || oggi;
      m = s.reportMensile && !s.reportSettimanale
        ? emailReport(c, s, ultimaData.slice(0, 7) + "-01", ultimaData, "mese", true)
        : emailReport(c, s, addDays(ultimaData, -6), ultimaData, "settimana", true);
    }
    if (!m) return risposta(200, { messaggio: "Niente da inviare" });
    try { await inviaEmail([email], "[Prova] " + m.oggetto, m.html, m.allegati); }
    catch (e) { await registra(sb, cl.chiave, "prova " + body.cosa, [email], "errore: " + (e as Error).message); return risposta(502, { messaggio: "Il servizio email ha rifiutato l'invio: controlla mittente e chiave" }); }
    await registra(sb, cl.chiave, "prova " + body.cosa, [email], "inviata");
    return risposta(200, { inviata: email });
  }
  return risposta(400, { messaggio: "Azione sconosciuta" });
}

/* ---------- avvio ---------- */
async function segretoValido(segreto: string) {
  if (!segreto) return false;
  const { data, error } = await admin().rpc("automatismi_verifica", { segreto });
  return !error && data === true;
}

if (URL_SB) Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS });
  if (req.method !== "POST") return risposta(405, { messaggio: "Metodo non ammesso" });
  let body: Doc = {};
  try { body = await req.json(); } catch { /* corpo vuoto */ }
  const segreto = req.headers.get("x-automatismi") || "";
  if (!segreto) return daApp(req, body);
  if (!(await segretoValido(segreto))) return risposta(403, { messaggio: "Non autorizzato" });
  // chiamata oraria del database: tutti i clienti
  const sb = admin(), esiti = [];
  for (const cl of await clienti(sb)) {
    try { esiti.push(await eseguiCliente(sb, cl)); } catch (e) { esiti.push({ cliente: cl.chiave, errori: [(e as Error).message] }); }
  }
  console.log(JSON.stringify(esiti.map(e => ({ ...e, cliente: undefined }))));
  return risposta(200, { ok: true, clienti: esiti.length });
});

export { GIORNI };
