import {test} from "node:test";
import assert from "node:assert/strict";
import {verifica} from "../tools/verifica-release.mjs";
const mac = "Rilevazioni.Scaffale_universal.app.tar.gz";
const win = "Rilevazioni.Scaffale_1.13.4_x64-setup.exe";
const names = ["latest.json","Rilevazioni.Scaffale_1.13.4_universal.dmg", mac, win, mac+".sig", win+".sig"];
const platforms = Object.fromEntries(["darwin-aarch64","darwin-x86_64","darwin-aarch64-app","darwin-x86_64-app","windows-x86_64","windows-x86_64-nsis"].map(p=>[p,{
  url:"https://github.com/a/b/releases/download/v1.13.4/"+(p.startsWith("darwin")?mac:win),signature:"firma"
}]));
function check(omit, edit=()=>{}) {
  const manifest = structuredClone({version:"1.13.4",platforms});
  edit(manifest);
  verifica("1.13.4","a/b",names.filter(n=>n!==omit).map(name=>({name,size:1,state:"uploaded"})),
    name=>name==="latest.json"?JSON.stringify(manifest):"firma");
}
test("release completa",()=>check());
for(const name of names) test("blocca senza "+name,()=>assert.throws(()=>check(name)));
for(const [key,edit] of Object.entries({
  versione:m=>m.version="1.13.3", piattaforma:m=>delete m.platforms["darwin-aarch64"],
  firma:m=>m.platforms["windows-x86_64"].signature="diversa", url:m=>m.platforms["darwin-x86_64"].url="errato"
})) test("blocca anomalia "+key,()=>assert.throws(()=>check(null,edit)));
