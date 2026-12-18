// Controlli veloci sul codice, senza browser: npm run controlli
// - sintassi di tutti i JavaScript (anche quelli dentro index.html)
// - file JSON validi e numero di versione uguale ovunque
// - i file elencati per l'uso offline esistono davvero
// - nessuna chiave segreta finita nei file pubblici della web app
// - migrazioni del database con nomi ordinati e senza doppioni
import { readFileSync, readdirSync, existsSync, statSync } from "node:fs";
import { join } from "node:path";
import vm from "node:vm";

const errori = [];
const ok = (cond, msg) => { if (!cond) errori.push(msg); };
const leggi = p => readFileSync(p, "utf8");
const json = p => { try { return JSON.parse(leggi(p)); } catch (e) { errori.push(`${p}: JSON non valido (${e.message})`); return {}; } };
const tutti = dir => readdirSync(dir).flatMap(f => { const p = join(dir, f); return statSync(p).isDirectory() ? tutti(p) : [p]; });
const sintassi = (codice, nome) => { try { new vm.Script(codice, { filename: nome }); } catch (e) { errori.push(`${nome}: errore di sintassi: ${e.message}`); } };

// 1. sintassi
for (const f of tutti("web/js").filter(f => f.endsWith(".js"))) sintassi(leggi(f), f);
for (const f of ["web/sw.js", "web/config.js"]) sintassi(leggi(f), f);
const html = leggi("web/index.html");
[...html.matchAll(/<script(?![^>]*\bsrc=)[^>]*>([\s\S]*?)<\/script>/g)].forEach((m, i) => sintassi(m[1], `web/index.html (script ${i + 1})`));

// 2. file citati da index.html esistono
for (const [, src] of html.matchAll(/<script[^>]*\bsrc="([^"]+)"/g)) ok(existsSync(join("web", src)), `index.html carica ${src}, che non esiste`);
for (const [, href] of html.matchAll(/<link[^>]*\bhref="([^"]+)"/g)) if (!/^https?:/.test(href)) ok(existsSync(join("web", href)), `index.html collega ${href}, che non esiste`);

// 3. JSON e versioni
const versioni = {
  "package.json": json("package.json").version,
  "package-lock.json": json("package-lock.json").version,
  "web/sw.js": leggi("web/sw.js").match(/const VERSION = PREFIX \+ "([^"]+)"/)?.[1],
  "src-tauri/Cargo.lock": leggi("src-tauri/Cargo.lock").match(/name = "rilevazioni-scaffale"\nversion = "([^"]+)"/)?.[1],
  "src-tauri/tauri.conf.json": json("src-tauri/tauri.conf.json").version,
  "web/version.json": json("web/version.json").version,
  "src-tauri/Cargo.toml": (leggi("src-tauri/Cargo.toml").match(/^version = "(.*)"$/m) || [])[1],
};
json("web/manifest.webmanifest");
ok(new Set(Object.values(versioni)).size === 1, `numero di versione diverso tra i file: ${JSON.stringify(versioni)} (usa: npm run versione -- x.y.z)`);

// 4. file per l'uso offline (service worker) e per l'aggiornamento (avvio.js)
const lista = (file, nome) => { const m = leggi(file).match(new RegExp(`const ${nome} = \\[([\\s\\S]*?)\\];`)); return m ? [...m[1].matchAll(/"([^"]+)"/g)].map(x => x[1]) : []; };
for (const f of lista("web/sw.js", "FILES")) ok(f === "./" || existsSync(join("web", f)), `sw.js mette offline ${f}, che non esiste`);
for (const f of lista("web/js/avvio.js", "FILE")) ok(f === "./" || existsSync(join("web", f)), `avvio.js aggiorna ${f}, che non esiste`);
for (const f of tutti("web/js")) {
  const rel = f.slice(4);
  ok(lista("web/sw.js", "FILES").includes(rel), `sw.js non mette offline ${rel}: senza rete l'app non partirebbe`);
  ok(html.includes(`src="${rel}"`), `${rel} non è caricato da index.html`);
}

// 5. niente segreti nei file pubblici
for (const f of tutti("web").filter(f => !f.includes("/vendor/") && /\.(js|html|json|webmanifest)$/.test(f))) {
  const t = leggi(f);
  ok(!/sk-ant-[A-Za-z0-9_-]{10,}/.test(t), `${f}: contiene quella che sembra una chiave Claude API`);
  ok(!/sb_secret_[A-Za-z0-9_-]{10,}/.test(t), `${f}: contiene una chiave segreta Supabase`);
  for (const [, jwt] of t.matchAll(/eyJ[A-Za-z0-9_-]+\.(eyJ[A-Za-z0-9_-]+)\.[A-Za-z0-9_-]+/g)) {
    try { ok(JSON.parse(Buffer.from(jwt, "base64url").toString()).role !== "service_role", `${f}: contiene la chiave service_role`); } catch {}
  }
}

// 6. migrazioni
const mig = readdirSync("supabase/migrations").filter(f => f.endsWith(".sql"));
for (const f of mig) ok(/^\d{14}_[a-z0-9_]+\.sql$/.test(f), `migrazione con nome non valido: ${f} (formato AAAAMMGGhhmmss_nome.sql)`);
const ts = mig.map(f => f.slice(0, 14));
ok(new Set(ts).size === ts.length, "due migrazioni con lo stesso orario: l'ordine di esecuzione non sarebbe sicuro");

if (errori.length) { console.error("Controlli NON superati:\n- " + errori.join("\n- ")); process.exit(1); }
console.log(`Controlli superati (${mig.length} migrazioni, versione ${versioni["package.json"]}).`);
