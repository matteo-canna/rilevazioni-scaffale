// Uso: npm run versione -- 1.2.0
// Aggiorna il numero di versione in tutti i file che lo contengono.
import { readFileSync, writeFileSync } from "node:fs";
const v = process.argv[2];
if (!/^\d+\.\d+\.\d+$/.test(v || "")) { console.error("Scrivi la versione, es.: npm run versione -- 1.2.0"); process.exit(1); }
const json = (p, f) => { const o = JSON.parse(readFileSync(p, "utf8")); f(o); writeFileSync(p, JSON.stringify(o, null, 2) + "\n"); };
json("package.json", o => { o.version = v; });
json("package-lock.json", o => { o.version = o.packages[""].version = v; });
const lock = "src-tauri/Cargo.lock";
writeFileSync(lock, readFileSync(lock, "utf8").replace(/(name = "rilevazioni-scaffale"\nversion = ")[^"]+/, (_, prefix) => prefix + v));
const worker = "web/sw.js";
writeFileSync(worker, readFileSync(worker, "utf8").replace(/const VERSION = PREFIX \+ "[^"]+";/, `const VERSION = PREFIX + "${v}";`));
json("src-tauri/tauri.conf.json", o => { o.version = v; });
json("web/version.json", o => { o.version = v; o.data = new Date().toISOString(); });
const cargo = "src-tauri/Cargo.toml";
writeFileSync(cargo, readFileSync(cargo, "utf8").replace(/^version = ".*"$/m, `version = "${v}"`));
console.log("Versione impostata a " + v + ". Pubblica le modifiche: GitHub crea la nuova versione e le app si aggiornano da sole.");
