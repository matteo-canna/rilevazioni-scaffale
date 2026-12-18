import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { pathToFileURL } from "node:url";

export function verifica(version, repo, assets, read) {
  function presente(name) {
    const matches = assets.filter(a => a.name === name && a.size > 0 && a.state === "uploaded");
    assert.equal(matches.length, 1, "Allegato mancante o incompleto: " + name);
  }
  presente("latest.json");
  presente(`Rilevazioni.Scaffale_${version}_universal.dmg`);
  const manifest = JSON.parse(read("latest.json"));
  assert.equal(manifest.version, version);
  const mac = "Rilevazioni.Scaffale_universal.app.tar.gz";
  const win = `Rilevazioni.Scaffale_${version}_x64-setup.exe`;
  for (const [platform, file] of Object.entries({
    "darwin-aarch64": mac, "darwin-x86_64": mac, "windows-x86_64": win,
    "darwin-aarch64-app": mac, "darwin-x86_64-app": mac, "windows-x86_64-nsis": win
  })) {
    presente(file);
    presente(file + ".sig");
    const entry = manifest.platforms[platform];
    assert.equal(entry.url, `https://github.com/${repo}/releases/download/v${version}/${file}`);
    const sig = read(file + ".sig").trim();
    assert.ok(sig && sig === entry.signature?.trim(), "Firma assente o incoerente: " + platform);
  }
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  const [dir, version, repo] = process.argv.slice(2);
  const read = name => readFileSync(join(dir, name), "utf8");
  verifica(version, repo, JSON.parse(read("assets.json")), read);
}
