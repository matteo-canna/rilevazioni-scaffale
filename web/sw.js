/* Service worker: tiene in memoria i file dell'app per aprirla anche senza rete.
   I dati non passano da qui: li gestisce backend.js (cache locale + sincronizzazione). */
const PREFIX = "scaffale:" + self.registration.scope + ":";
const VERSION = PREFIX + "1.13.4";
const FILES = ["./", "index.html", "config.js", "js/avvio.js", "js/export.js",
  "js/stato.js", "js/calcoli.js", "js/analizza.js", "js/archivio.js", "js/viste.js", "js/anagrafica.js", "js/analisi.js", "js/negozi.js", "js/app.js",
  "js/rileva.js", "js/backend.js", "js/monitor.js", "js/giri.js", "js/notifiche.js", "js/registro.js", "manifest.webmanifest",
  "vendor/supabase.js", "vendor/xlsx.full.min.js", "vendor/jspdf.umd.min.js", "vendor/jspdf.plugin.autotable.min.js", "vendor/chart.umd.js",
  "icons/icon-192.png", "icons/apple-touch-icon.png",
  "js/codici.js", "js/listino.js", "vendor/barcode-detector.js", "vendor/zxing_reader.wasm", "js/utenti.js"];
self.addEventListener("install", e => { e.waitUntil(caches.open(VERSION).then(c => c.addAll(FILES)).then(() => self.skipWaiting())); });
self.addEventListener("activate", e => {
  e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k.startsWith(PREFIX) && k !== VERSION).map(k => caches.delete(k)))).then(() => self.clients.claim()));
});
self.addEventListener("fetch", e => {
  const url = new URL(e.request.url);
  if (e.request.method !== "GET" || !url.href.startsWith(self.registration.scope)) return; // server dati e API: sempre in rete
  // prima la rete (cosi' gli aggiornamenti arrivano subito), poi la copia salvata
  e.respondWith(fetch(e.request, { cache: "no-cache" }).then(r => {
    if (r.ok) { const copy = r.clone(); caches.open(VERSION).then(c => c.put(e.request, copy)).catch(() => {}); }
    return r;
  }).catch(() => caches.open(VERSION).then(async c => (await c.match(e.request, {ignoreSearch:true})) || (e.request.mode === "navigate" && await c.match("index.html")) || Response.error())));
});
