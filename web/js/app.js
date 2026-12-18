"use strict";
/* ---------- avvio ---------- */
if ("serviceWorker" in navigator && location.protocol === "https:") navigator.serviceWorker.register("sw.js").catch(() => {});
Backend.ready.then(async ok => {
  if (!ok) return;
  draft = lsGet(Backend.scope() + ":draft") || newDraft();
  q = lsGet(Backend.scope() + ":q") || "";
  await restorePhotos();
  initialized = true;
  render();
  subscribeArchive();
  subscribeConfig();
});
