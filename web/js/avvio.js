/* Rilevazioni Scaffale - schermata di avvio con aggiornamento automatico.
   - App Mac/Windows (Tauri): controlla l'ultima versione pubblicata su GitHub; se c'e' la scarica,
     la installa e riavvia l'app gia' aggiornata.
   - Web app (iPhone/browser): confronta web/version.json con la versione in uso; se e' cambiata
     svuota la copia offline e ricarica i file nuovi.
   Senza rete, o se il controllo non risponde, l'app si avvia con la versione presente.
   window.Avvio e' una promessa: backend.js aspetta che finisca prima di mostrare l'accesso. */
(function () {
  "use strict";
  const T = window.__TAURI__;
  const style = document.createElement("style");
  style.textContent = `
  #avvio{position:fixed;inset:0;z-index:60;display:grid;place-items:center;background:var(--bg,#f3f5f7);color:var(--fg,#13202b);font-family:var(--f-body,system-ui);transition:opacity .25s}
  #avvio.via{opacity:0;pointer-events:none}
  #avvio .box{display:grid;gap:14px;justify-items:center;text-align:center;padding:24px;width:min(320px,90vw)}
  #avvio img{width:72px;height:72px;border-radius:18px}
  #avvio h1{margin:0;font:800 1.25rem var(--f-display,system-ui)}
  #avvio .st{font-size:.92rem;color:var(--muted,#5a6a77);min-height:1.3em}
  #avvio .bar{width:100%;height:6px;border-radius:3px;background:var(--line,#d6dee5);overflow:hidden}
  #avvio .bar i{display:block;height:100%;width:30%;background:var(--accent,#1f4e8c);border-radius:3px;animation:avvio-scorri 1.1s ease-in-out infinite}
  #avvio .bar.det i{animation:none;transition:width .2s}
  #avvio .ver{font-size:.78rem;color:var(--muted,#5a6a77)}
  @keyframes avvio-scorri{0%{transform:translateX(-100%)}100%{transform:translateX(340%)}}`;
  document.head.append(style);

  const root = document.createElement("div");
  root.id = "avvio"; root.setAttribute("role", "status"); root.setAttribute("aria-live", "polite");
  root.innerHTML = `<div class="box"><img src="icons/icon-192.png" alt=""><h1>Rilevazioni Scaffale</h1>
    <div class="bar"><i></i></div><div class="st">Avvio…</div><div class="ver"></div></div>`;
  const mount = () => document.body.append(root);
  if (document.body) mount(); else document.addEventListener("DOMContentLoaded", mount);

  const st = root.querySelector(".st"), bar = root.querySelector(".bar"), fill = bar.firstElementChild, ver = root.querySelector(".ver");
  function stato(testo, quota) {
    st.textContent = testo;
    if (quota == null) { bar.classList.remove("det"); fill.style.width = ""; }
    else { bar.classList.add("det"); fill.style.width = Math.round(Math.max(0.03, Math.min(1, quota)) * 100) + "%"; }
  }
  const attesa = ms => new Promise((_, rej) => setTimeout(() => rej(new Error("tempo scaduto")), ms));

  /* esito dell'ultimo controllo, mostrato in Impostazioni > App */
  function registra(esito, extra) { try { localStorage.setItem("ril-aggiornamento", JSON.stringify({ quando: new Date().toISOString(), esito, ...extra })); } catch {} }
  async function posizioneApp() {
    try { const p = await T.path.resourceDir(); return /AppTranslocation|^\/Volumes\//.test(p) ? p : null; } catch { return null; }
  }
  async function aggiornaDesktop() {
    let attuale = null;
    try { attuale = await T.app.getVersion(); ver.textContent = "Versione " + attuale; } catch {}
    if (!T.updater) { registra("non disponibile"); return; }
    stato("Controllo aggiornamenti…");
    let agg;
    try { agg = await Promise.race([T.updater.check({ timeout: 20000 }), attesa(25000)]); }
    catch (e) { registra("controllo non riuscito", { errore: String(e?.message || e) }); return; }
    if (!agg) { registra("aggiornata", { versione: attuale }); return; }
    const fuori = await posizioneApp();
    if (fuori) {
      registra("app fuori da Applicazioni", { nuova: agg.version, percorso: fuori });
      stato(`C'è la versione ${agg.version}, ma l'app non è nella cartella Applicazioni e non può aggiornarsi. Trascinala in Applicazioni e riaprila.`);
      await new Promise(r => setTimeout(r, 6000));
      return;
    }
    stato(`Scarico la versione ${agg.version}…`, 0);
    let totale = 0, scaricati = 0;
    try {
      await agg.downloadAndInstall(ev => {
        if (ev.event === "Started") totale = ev.data.contentLength || 0;
        else if (ev.event === "Progress") { scaricati += ev.data.chunkLength; stato(`Scarico la versione ${agg.version}…`, totale ? scaricati / totale : null); }
        else if (ev.event === "Finished") stato("Installo l'aggiornamento…", 1);
      });
      registra("installata", { nuova: agg.version, da: attuale });
      stato("Riavvio con la nuova versione…", 1);
      await T.process.relaunch();
      await new Promise(() => {}); // l'app si sta riavviando
    } catch (e) {
      const msg = String(e?.message || e);
      console.error("Aggiornamento non riuscito", e);
      registra("installazione non riuscita", { nuova: agg.version, errore: msg });
      stato(`Aggiornamento alla ${agg.version} non riuscito (${msg.slice(0, 120)}). Avvio la versione attuale.`);
      await new Promise(r => setTimeout(r, 5000));
    }
  }


  const FILE = ["./", "index.html", "config.js", "js/avvio.js", "js/monitor.js", "js/backend.js", "js/rileva.js", "sw.js", "manifest.webmanifest"];
  async function aggiornaWeb() {
    if (!/^https?:$/.test(location.protocol)) return;
    stato("Controllo aggiornamenti…");
    let v;
    try { v = (await Promise.race([fetch("version.json", { cache: "no-store" }).then(r => r.json()), attesa(5000)])).version; } catch { return; }
    if (!v) return;
    const usata = localStorage.getItem("ril-versione");
    ver.textContent = "Versione " + v;
    localStorage.setItem("ril-versione", v);
    if (!usata || usata === v) return; // primo avvio o gia' aggiornata
    stato(`Aggiorno alla versione ${v}…`);
    try {
      await Promise.all(FILE.map(f => fetch(f, { cache: "reload" }).catch(() => {})));
      if ("caches" in window) await Promise.all((await caches.keys()).map(k => caches.delete(k)));
      const regs = await navigator.serviceWorker?.getRegistrations?.() || [];
      await Promise.all(regs.map(r => r.update().catch(() => {})));
    } catch {}
    location.reload();
    await new Promise(() => {});
  }

  window.Avvio = (async () => {
    const minimo = new Promise(r => setTimeout(r, 500)); // evita un lampo a schermo
    try { await (T ? aggiornaDesktop() : aggiornaWeb()); } catch (e) { console.error(e); }
    stato("Avvio…");
    await minimo;
    root.classList.add("via"); setTimeout(() => root.remove(), 300);
  })();
})();
