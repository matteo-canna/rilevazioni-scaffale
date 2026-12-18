/* Rilevazioni Scaffale - Impostazioni: cliente in uso e gestione utenti con ruoli.
   Usa window.Backend (cliente, clienti, ruolo, puo, gestione) e gli aiuti dell'app (el, toast, render, tidy). */
"use strict";

const RUOLI_DESCR = {
  responsabile: "Tutto: rilevazioni, eliminazioni, importazioni e utenti",
  rilevatore: "Fa e modifica rilevazioni, non elimina e non gestisce utenti",
  lettura: "Consulta ed esporta, non modifica nulla",
};
let membri = null, membriErr = null, nuovoAperto = false, accessoCreato = null, rimuoviChi = null, rinomina = false, nuovoCliente = false;

function caricaMembri() {
  membri = "loading"; membriErr = null;
  Backend.gestione.membri().then(m => { membri = m; render(); }).catch(() => { membri = null; membriErr = "Elenco utenti non disponibile: serve la connessione"; render(); });
}

/* Aggancio alla pagina Impostazioni (viewAccount di rileva.js): i pannelli vanno sotto "Profilo". */
document.addEventListener("DOMContentLoaded", () => {
  if (typeof viewAccount !== "function" || viewAccount.conUtenti) return;
  const originale = viewAccount;
  viewAccount = function () {
    const parti = originale.apply(this, arguments);
    const extra = pannelliAccesso();
    const griglia = parti.find(p => p?.classList?.contains("acc-grid"));
    const prof = griglia?.firstElementChild?.firstElementChild;
    if (extra.length && prof) prof.after(...extra);
    return parti;
  };
  viewAccount.conUtenti = true;
});

function pannelliAccesso() {
  if (!window.Backend?.multiCliente?.()) return [];
  return [pannelloCliente(), Backend.puo("utenti") ? pannelloUtenti() : null].filter(Boolean);
}

function pannelloCliente() {
  const c = Backend.cliente(), tutti = Backend.clienti(), ruolo = Backend.nomiRuoli[c.ruolo] || c.ruolo;
  const nomeIn = el("input", { value: c.nome, autocomplete: "organization" });
  const nuovoIn = el("input", { placeholder: "Nome dell'azienda", autocomplete: "organization" });
  return el("section", { class: "panel", "aria-labelledby": "cl-h" },
    el("h2", { id: "cl-h" }, "Cliente"),
    el("div", { style: "display:grid;gap:2px" }, el("strong", null, c.nome), el("span", { class: "small muted" }, `Il tuo ruolo: ${ruolo}. Vedi e modifichi solo i dati di questo cliente.`)),
    tutti.length > 1 ? el("label", { class: "f" }, "Passa a un altro cliente",
      el("select", { onchange: e => Backend.cambiaCliente(e.target.value) }, ...tutti.map(x => el("option", { value: x.id, selected: x.id === c.id ? "" : null }, `${x.nome} (${Backend.nomiRuoli[x.ruolo] || x.ruolo})`)))) : null,
    rinomina ? el("div", { style: "display:grid;gap:10px" }, el("label", { class: "f" }, "Nome del cliente", nomeIn),
      el("div", { class: "row end" }, el("button", { onclick: () => { rinomina = false; render(); } }, "Annulla"),
        el("button", { class: "primary", onclick: async () => {
          const n = tidy(nomeIn.value); if (!n) return toast("Scrivi il nome del cliente");
          try { await Backend.gestione.rinominaCliente(n); rinomina = false; toast("Nome del cliente aggiornato"); render(); }
          catch { toast("Nome non salvato: serve la connessione"); } } }, "Salva nome"))) : null,
    nuovoCliente ? el("div", { style: "display:grid;gap:10px" }, el("label", { class: "f" }, "Nuovo cliente", nuovoIn),
      el("p", { class: "small muted", style: "margin:0" }, "Parte con un archivio vuoto. Dopo averlo creato ci entri e aggiungi i suoi utenti."),
      el("div", { class: "row end" }, el("button", { onclick: () => { nuovoCliente = false; render(); } }, "Annulla"),
        el("button", { class: "primary", onclick: async () => {
          const n = tidy(nuovoIn.value); if (!n) return toast("Scrivi il nome del cliente");
          try { const x = await Backend.gestione.nuovoCliente(n); nuovoCliente = false; toast(`Cliente "${x.nome}" creato`, { label: "Entra", fn: () => Backend.cambiaCliente(x.id) }); render(); }
          catch { toast("Cliente non creato: serve la connessione"); } } }, "Crea cliente"))) : null,
    (!rinomina && !nuovoCliente && (Backend.puo("utenti") || Backend.puo("clienti"))) ? el("div", { class: "row" },
      Backend.puo("utenti") ? el("button", { class: "soft", onclick: () => { rinomina = true; render(); } }, "Rinomina") : null,
      Backend.puo("clienti") ? el("button", { class: "soft", onclick: () => { nuovoCliente = true; render(); } }, "Nuovo cliente") : null) : null);
}

function pannelloUtenti() {
  if (membri === null && !membriErr) caricaMembri();
  const io = (profilo && profilo.email || "").toLowerCase();
  const lista = Array.isArray(membri) ? membri : [];
  const nResp = lista.filter(m => m.ruolo === "responsabile").length;

  const selRuolo = (val, onchange, attrs) => el("select", { onchange, ...(attrs || {}) },
    ...["responsabile", "rilevatore", "lettura"].map(r => el("option", { value: r, selected: r === val ? "" : null }, Backend.nomiRuoli[r])));

  const riga = m => {
    const ultimo = m.ruolo === "responsabile" && nResp <= 1;
    return el("li", { class: "ut-r" },
      el("div", { style: "display:grid;gap:2px;min-width:0" },
        el("strong", { style: "overflow-wrap:anywhere" }, m.nome || m.email, m.email === io ? el("span", { class: "pill neutral", style: "margin-left:6px" }, "tu") : null),
        m.nome ? el("span", { class: "small muted", style: "overflow-wrap:anywhere" }, m.email) : null),
      rimuoviChi === m.email
        ? el("span", { class: "row" }, el("span", { class: "small" }, "Togliere l'accesso a questo cliente?"),
            el("button", { class: "danger", onclick: async () => {
              try { await Backend.gestione.rimuovi(m.email); rimuoviChi = null; toast("Accesso tolto"); caricaMembri(); }
              catch (e) { rimuoviChi = null; toast(e?.code === "ultimo_responsabile" ? "Serve almeno un responsabile: nominane un altro prima" : "Non riuscito: serve la connessione"); render(); } } }, "Sì, togli"),
            el("button", { onclick: () => { rimuoviChi = null; render(); } }, "No"))
        : el("span", { class: "ut-az" },
            el("label", { class: "vh", for: "r-" + m.email }, "Ruolo di " + m.email),
            selRuolo(m.ruolo, async e => {
              try { await Backend.gestione.cambiaRuolo(m.email, e.target.value); toast("Ruolo aggiornato"); if (m.email === io) setTimeout(() => location.reload(), 600); else caricaMembri(); }
              catch (er) { toast(er?.code === "ultimo_responsabile" ? "Serve almeno un responsabile: nominane un altro prima" : "Ruolo non cambiato: serve la connessione"); caricaMembri(); }
            }, { id: "r-" + m.email, disabled: ultimo ? "" : null, title: ultimo ? "È l'unico responsabile" : null }),
            el("button", { class: "ghost danger", disabled: ultimo ? "" : null, title: ultimo ? "È l'unico responsabile" : null, onclick: () => { rimuoviChi = m.email; render(); } }, "Togli")));
  };

  const emailIn = el("input", { type: "email", inputmode: "email", autocomplete: "off", placeholder: "nome@azienda.it" });
  const nomeIn = el("input", { autocomplete: "off", placeholder: "Facoltativo" });
  let ruoloNuovo = "rilevatore";
  const ruoloIn = selRuolo(ruoloNuovo, e => { ruoloNuovo = e.target.value; descr.textContent = RUOLI_DESCR[ruoloNuovo]; });
  const descr = el("span", { class: "small muted" }, RUOLI_DESCR[ruoloNuovo]);
  const modoIn = el("select", null, el("option", { value: "password" }, "Password temporanea da comunicare io"), el("option", { value: "invito" }, "Email di invito (serve l'invio email attivo)"));

  const form = nuovoAperto ? el("div", { class: "ut-form" },
    el("label", { class: "f" }, "Email", emailIn),
    el("label", { class: "f" }, "Nome", nomeIn),
    el("label", { class: "f" }, "Ruolo", ruoloIn), descr,
    el("label", { class: "f" }, "Primo accesso", modoIn),
    el("div", { class: "row end" }, el("button", { onclick: () => { nuovoAperto = false; render(); } }, "Annulla"),
      el("button", { class: "primary", onclick: async e => {
        const email = emailIn.value.trim().toLowerCase();
        if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) return toast("Scrivi un'email valida");
        if (lista.some(m => m.email === email)) return toast("Questa persona ha già accesso");
        e.target.disabled = true;
        try { await Backend.gestione.aggiungi({ email, nome: tidy(nomeIn.value), ruolo: ruoloNuovo }); }
        catch { e.target.disabled = false; return toast("Utente non aggiunto: serve la connessione"); }
        nuovoAperto = false;
        try {
          const r = await Backend.gestione.creaAccesso(email, modoIn.value);
          if (r.esito === "creato") accessoCreato = { email, password: r.password };
          toast(r.esito === "invitato" ? "Utente aggiunto: gli è arrivata un'email per scegliere la password"
            : r.esito === "esistente" ? "Utente aggiunto: ha già un account, entra con la sua password e trova questo cliente"
            : "Utente aggiunto");
        } catch (er) {
          toast(er?.code === "email_failed" ? "Utente aggiunto, ma l'email non è partita: riprova con la password temporanea"
            : er?.code === "not_configured" ? "Utente aggiunto. Per creargli l'account attiva la funzione crea-accesso (vedi guida) o crealo dal pannello Supabase"
            : "Utente aggiunto, ma l'account non è stato creato: riprova più tardi");
        }
        caricaMembri();
      } }, "Aggiungi"))) : null;

  const credenziali = accessoCreato ? el("div", { class: "ut-pw", role: "status" },
    el("strong", null, "Account creato"),
    el("p", { class: "small", style: "margin:0" }, `Comunica a ${accessoCreato.email} questa password temporanea. La vedi solo ora: al primo accesso potrà cambiarla da Impostazioni > Password.`),
    el("code", { class: "ut-code" }, accessoCreato.password),
    el("div", { class: "row" },
      el("button", { class: "soft", onclick: async () => { try { await navigator.clipboard.writeText(`Indirizzo: ${location.origin + location.pathname}\nEmail: ${accessoCreato.email}\nPassword temporanea: ${accessoCreato.password}`); toast("Copiato"); } catch { toast("Copia non riuscita: selezionala a mano"); } } }, "Copia credenziali"),
      el("button", { onclick: () => { accessoCreato = null; render(); } }, "Fatto"))) : null;

  return el("section", { class: "panel", "aria-labelledby": "ut-h" },
    el("div", { class: "row" }, el("h2", { id: "ut-h" }, "Utenti"),
      !nuovoAperto ? el("button", { class: "soft", style: "margin-left:auto", onclick: () => { nuovoAperto = true; accessoCreato = null; render(); setTimeout(() => document.querySelector(".ut-form input")?.focus(), 30); } }, "Aggiungi utente") : null),
    credenziali, form,
    membriErr ? el("p", { class: "small", style: "margin:0;color:var(--bad)" }, membriErr, " ", el("button", { class: "ghost", onclick: () => caricaMembri() }, "Riprova"))
      : membri === "loading" ? el("p", { class: "small muted", style: "margin:0" }, "Carico gli utenti…")
      : el("ul", { class: "ut-l" }, ...lista.map(riga)),
    el("p", { class: "small muted", style: "margin:0" }, "Responsabile: tutto, compresi utenti ed eliminazioni. Rilevatore: fa e modifica rilevazioni. Sola lettura: consulta ed esporta."));
}
