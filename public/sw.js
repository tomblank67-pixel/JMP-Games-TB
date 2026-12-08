/**
 * Service Worker – NUR für die Offline-Seite.
 *
 * Bewusst kein Zwischenspeichern der App selbst (sonst gäbe es nach Updates alte Dateien):
 * Seitenaufrufe gehen immer ins Netz. Klappt das nicht (kein Netz), zeigen wir
 * /offline.html statt einer weißen Fehlerseite. Alles andere läuft am SW vorbei.
 *
 * Nach Änderungen an offline.html die Versionsnummer in CACHE erhöhen.
 */
const CACHE = "mt-offline-v1";
// Ohne „.html“: Cloudflare leitet /offline.html auf /offline um – eine Umleitung dürfte
// der SW nicht als Seite ausliefern.
const OFFLINE_URL = "/offline";

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches
      .open(CACHE)
      .then((cache) => cache.add(new Request(OFFLINE_URL, { cache: "reload" })))
      .then(() => self.skipWaiting()),
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    (async () => {
      for (const key of await caches.keys()) if (key !== CACHE) await caches.delete(key);
      // Seitenaufruf parallel zum SW-Start laden (schneller)
      if (self.registration.navigationPreload) await self.registration.navigationPreload.enable();
      await self.clients.claim();
    })(),
  );
});

self.addEventListener("fetch", (event) => {
  if (event.request.mode !== "navigate") return; // Bilder, Skripte, API, WebSockets: normal
  event.respondWith(
    (async () => {
      try {
        const preloaded = await event.preloadResponse;
        return preloaded || (await fetch(event.request));
      } catch {
        return (await caches.match(OFFLINE_URL)) || Response.error();
      }
    })(),
  );
});
