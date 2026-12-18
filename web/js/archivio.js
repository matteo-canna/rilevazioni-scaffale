"use strict";
/* ---------- archivio (db) ---------- */
/* aggiornamenti dall'archivio mentre si scrive in un campo: la pagina si ridisegna solo quando si esce dal campo,
   così non si perde il cursore né la tastiera */
const inCampo = () => { const a = document.activeElement; return !!(a && a.matches?.("input,select,textarea") && a.closest("#main")); };
let renderInAttesa = false;
function renderSafe() { if (inCampo()) { renderInAttesa = true; return; } render(); }
document.addEventListener("focusout", () => setTimeout(() => { if (renderInAttesa && !inCampo() && !document.querySelector("#main button:active")) { renderInAttesa = false; render(); } }, 400));
let unsub = null;
async function subscribeArchive() {
  await ready;
  if (!caps.db) { archiveState = "nodb"; render(); return; }
  const timer = setTimeout(() => { if (archiveState === "loading") { archiveState = "slow"; render(); } }, 10000);
  unsub = caps.db.collection("rilevazioni").onSnapshot(snap => {
    archive = snap.docs.map(d => ({ id: d.id, ...d.data() })).sort((a, b) => (b.data || "").localeCompare(a.data || "") || (b.creata || "").localeCompare(a.creata || ""));
    if (!snap.metadata.fromCache) { clearTimeout(timer); archiveState = "ok"; } else if (archiveState === "loading") archiveState = "cache";
    renderSafe();
  }, () => { clearTimeout(timer); archiveState = "err"; render(); });
}
async function saveRil(event) {
  const saveButton = event?.currentTarget;
  await ready;
  if (!draft.righe.length) return toast("Nessuna referenza da salvare");
  if (!draft.catena || !draft.luogo) { missing = true; render(); scrollTo(0, 0); $(draft.catena ? "#h-luogo" : "#h-catena")?.focus(); return toast("Inserisci catena e luogo per salvare"); }
  missing = false;
  if (!caps.db) return toast("Archivio non disponibile in questa vista");
  if (saving) return;
  saving = true;
  $("#main").inert = true;
  const button = saveButton;
  if (button) button.disabled = true;
  const id = draft.id || (draft.localId ||= uid());
  saveDraft();
  const body = JSON.parse(JSON.stringify({ ...draft, id: undefined, creata: draft.creata || new Date().toISOString(), aggiornata: new Date().toISOString() }));
  for (const r of body.righe) { delete r.match; delete r.forse; }
  delete body.geo; delete body.localId;
  try {
    const result = await caps.db.collection("rilevazioni").doc(id).set(body);
    toast(result?.local ? "Salvata sul dispositivo. In attesa di invio" : "Rilevazione salvata e sincronizzata");
    learnFrom(body);
    if (draft.geo) ricordaPosizione(draft.catena, draft.luogo, draft.geo);
    geo.stato = "idle"; geo.info = null; geo.provato = false;
    draft = newDraft(); photos.forEach(p => URL.revokeObjectURL(p.url)); photos = []; statusMsg = null; saveDraft();
    openId = id; location.hash = "archivio"; render();
  } catch (e) {
    if (e.code === "storage") recovery("Spazio insufficiente. Tieni aperta la bozza.");
    else if (e.code === "conflict") recovery("Dati cambiati sul server. Controlla l’archivio.");
    else toast(e?.code === "invalid_argument" ? "Non hai i permessi per salvare in questo archivio" : "Salvataggio non riuscito, riprova");
  } finally { $("#main").inert = false; saving = false; if (button) button.disabled = false; }
}
async function deleteRil(id) {
  try { const result = await caps.db.collection("rilevazioni").doc(id).delete(det?.base); openId = null; det = null; toast(result?.local ? "Eliminazione in attesa di invio" : "Rilevazione eliminata"); render(); }
  catch { toast("Eliminazione non riuscita"); }
}
